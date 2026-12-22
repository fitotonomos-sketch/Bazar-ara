// server.ts
import "dotenv/config";
import express from "express";
import fs2 from "fs";
import path2 from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

// src/lib/promotions.ts
function isCampaignActive(campaign, now = Date.now()) {
  if (campaign.active === false) return false;
  if (campaign.usageLimit && Number(campaign.usedCount || 0) >= campaign.usageLimit) return false;
  const startsAt = campaign.startsAt ? Date.parse(campaign.startsAt) : Number.NaN;
  const endsAt = campaign.endsAt ? Date.parse(campaign.endsAt) : Number.NaN;
  if (Number.isFinite(startsAt) && startsAt > now) return false;
  if (Number.isFinite(endsAt) && endsAt < now) return false;
  return Number(campaign.value) > 0;
}
function campaignMatchesProduct(campaign, product) {
  switch (campaign.scope) {
    case "category":
      return Boolean(campaign.category) && product.category === campaign.category;
    case "store":
      return Boolean(campaign.storeId) && product.storeId === campaign.storeId;
    case "products":
      return Array.isArray(campaign.productIds) && campaign.productIds.includes(product.id);
    default:
      return true;
  }
}
function getCampaignSavings(price, campaign) {
  if (price <= 0) return 0;
  const raw = campaign.type === "percentage" ? price * Math.min(90, Math.max(0, Number(campaign.value) || 0)) / 100 : Math.min(price, Math.max(0, Number(campaign.value) || 0));
  return Math.max(0, Math.min(price, Math.round(raw)));
}
function getProductPricing(product, campaigns = [], couponCode = "", cartSubtotal = Number.POSITIVE_INFINITY) {
  const basePrice = Math.max(0, Number(product.price) || 0);
  const code = couponCode.trim().toLocaleUpperCase();
  const eligible = campaigns.filter((campaign) => {
    if (!isCampaignActive(campaign) || !campaignMatchesProduct(campaign, product)) return false;
    if (campaign.couponCode?.trim()) {
      if (!code || campaign.couponCode.trim().toLocaleUpperCase() !== code) return false;
      if (cartSubtotal < Number(campaign.minimumOrderAmount || 0)) return false;
    } else if (code) {
      return true;
    }
    return true;
  });
  let best;
  let bestSavings = 0;
  for (const campaign of eligible) {
    const savings = getCampaignSavings(basePrice, campaign);
    if (savings > bestSavings) {
      best = campaign;
      bestSavings = savings;
    }
  }
  const existingReference = Number(product.compareAtPrice) > basePrice ? Number(product.compareAtPrice) : basePrice;
  const finalPrice = Math.max(0, basePrice - bestSavings);
  const referencePrice = Math.max(existingReference, finalPrice);
  const totalSavings = Math.max(0, referencePrice - finalPrice);
  return {
    originalPrice: referencePrice,
    finalPrice,
    discountAmount: totalSavings,
    discountPercent: referencePrice > 0 ? Math.round(totalSavings / referencePrice * 100) : 0,
    campaign: best
  };
}

// server/backendAdapter.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
var ALLOWED_COLLECTIONS = [
  "siteSettings",
  "stores",
  "products",
  "orders",
  "vendorApplications",
  "vendorInvites",
  "vendorHandles",
  "settlements",
  "admins"
];
var COLLECTION_SET = new Set(ALLOWED_COLLECTIONS);
var META_COLLECTION = "_system_meta";
var AUTH_DOC_ID = "backend_admin_auth";
var SYNC_SETTINGS_DOC_ID = "sync_settings";
var DEFAULT_SYNC_SETTINGS = {
  preferredMode: "hybrid_fallback",
  siteOriginHint: "",
  iranCdnFreeMode: true
};
var SCHEMA_SQL_INTERNAL = `CREATE TABLE IF NOT EXISTS bazarara_records (
  collection_name TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection_name, doc_id)
);

CREATE INDEX IF NOT EXISTS idx_bazarara_records_collection
  ON bazarara_records (collection_name);

CREATE INDEX IF NOT EXISTS idx_bazarara_records_updated_at
  ON bazarara_records (updated_at DESC);`;
function getPublicSchemaSql() {
  return `-- \u0627\u0633\u06A9\u06CC\u0645\u0627\u06CC \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627 \u0628\u0631\u0627\u06CC PostgreSQL / Neon / Supabase / \u0647\u0627\u0633\u062A \u0627\u06CC\u0631\u0627\u0646
${SCHEMA_SQL_INTERNAL}

-- \u0627\u062E\u062A\u06CC\u0627\u0631\u06CC: \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC RLS \u062F\u0631 Supabase \u062A\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0639\u0645\u0648\u0645\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0633\u062A\u0647 \u0628\u0645\u0627\u0646\u062F
-- ALTER TABLE bazarara_records ENABLE ROW LEVEL SECURITY;
-- (\u062F\u0633\u062A\u0631\u0633\u06CC \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0628\u06A9\u200C\u0627\u0646\u062F Node.js \u0628\u0627 Service Role Key \u06CC\u0627 \u0631\u0634\u062A\u0647 \u0627\u062A\u0635\u0627\u0644 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F)
`;
}
function isValidCollectionName(name) {
  return COLLECTION_SET.has(name);
}
function sanitizeDocId(raw) {
  const clean = String(raw || "").trim();
  if (!clean || clean.length > 160) return null;
  if (!/^[a-zA-Z0-9_.:-]+$/.test(clean)) return null;
  return clean;
}
function isSafeSupabaseHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local") || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
function getResolvedDataDir() {
  const configured = (process.env.DATA_DIR || "").trim();
  const base = configured ? path.resolve(configured) : path.resolve(process.cwd(), "data");
  return base;
}
function getHostStoreFilePath() {
  const baseDir = getResolvedDataDir();
  const resolved = path.resolve(baseDir, "bazarara-store.json");
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0647\u0627\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  return resolved;
}
function detectDriver() {
  const forced = (process.env.DB_DRIVER || "").trim().toLowerCase();
  const neonUrl = (process.env.NEON_DATABASE_URL || "").trim();
  const dbUrl = (process.env.DATABASE_URL || "").trim();
  const supabaseUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const isPgUrl = (v) => /^postgres(ql)?:\/\//i.test(v);
  if (forced === "host_json") {
    return { driver: "host_json" };
  }
  if (forced === "supabase_rest" && isSafeSupabaseHttpsUrl(supabaseUrl) && supabaseKey) {
    return { driver: "supabase_rest", supabaseUrl, supabaseKey };
  }
  if (forced === "neon" && isPgUrl(neonUrl || dbUrl)) {
    return { driver: "neon", connectionString: neonUrl || dbUrl };
  }
  if (forced === "supabase" && isPgUrl(dbUrl)) {
    return { driver: "supabase_pg", connectionString: dbUrl };
  }
  if (forced === "postgres" && isPgUrl(dbUrl)) {
    return { driver: "postgres", connectionString: dbUrl };
  }
  if (isPgUrl(neonUrl)) {
    return { driver: "neon", connectionString: neonUrl };
  }
  if (isPgUrl(dbUrl)) {
    const lower = dbUrl.toLowerCase();
    if (lower.includes("neon.tech")) return { driver: "neon", connectionString: dbUrl };
    if (lower.includes("supabase.co") || lower.includes("supabase.com")) {
      return { driver: "supabase_pg", connectionString: dbUrl };
    }
    return { driver: "postgres", connectionString: dbUrl };
  }
  if (isSafeSupabaseHttpsUrl(supabaseUrl) && supabaseKey) {
    return { driver: "supabase_rest", supabaseUrl, supabaseKey };
  }
  return { driver: "host_json" };
}
function getDriverLabelFa(driver) {
  switch (driver) {
    case "neon":
      return "Neon PostgreSQL";
    case "supabase_pg":
      return "Supabase PostgreSQL";
    case "supabase_rest":
      return "Supabase REST API";
    case "postgres":
      return "PostgreSQL (\u0647\u0627\u0633\u062A \u0627\u0633\u062A\u0642\u0631\u0627\u0631\u06CC)";
    default:
      return "\u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0641\u0627\u06CC\u0644 \u0633\u0631\u0648\u0631 (\u0647\u0627\u0633\u062A \u0645\u0633\u062A\u0642\u0644)";
  }
}
function shouldUseSsl(connectionString) {
  const override = (process.env.DATABASE_SSL || "").trim().toLowerCase();
  if (override === "false" || override === "0" || override === "disable") return false;
  if (override === "true" || override === "1" || override === "require") {
    return { rejectUnauthorized: false };
  }
  const lower = connectionString.toLowerCase();
  if (lower.includes("sslmode=require") || lower.includes("neon.tech") || lower.includes("supabase.co") || lower.includes("supabase.com") || lower.includes("render.com")) {
    return { rejectUnauthorized: false };
  }
  return false;
}
var poolInstance = null;
var poolConnStr = "";
function getPgPool(connectionString) {
  if (poolInstance && poolConnStr === connectionString) {
    return poolInstance;
  }
  if (poolInstance) {
    void poolInstance.end().catch(() => {
    });
  }
  poolConnStr = connectionString;
  poolInstance = new Pool({
    connectionString,
    ssl: shouldUseSsl(connectionString),
    max: 5,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 8e3
  });
  return poolInstance;
}
function assertHostJsonAllowed() {
  const isProduction = (process.env.NODE_ENV || "").trim().toLowerCase() === "production";
  const explicitlyAllowed = (process.env.ALLOW_HOST_JSON_IN_PRODUCTION || "").trim().toLowerCase() === "true";
  if (isProduction && !explicitlyAllowed) {
    throw new Error(
      "\u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0641\u0627\u06CC\u0644 JSON \u0628\u0631\u0627\u06CC \u0645\u062D\u06CC\u0637 Production \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B \u06CC\u06A9 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL \u067E\u0627\u06CC\u062F\u0627\u0631 \u0645\u0627\u0646\u0646\u062F Neon \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0641\u0642\u0637 \u062F\u0631 \u0635\u0648\u0631\u062A \u062F\u0627\u0634\u062A\u0646 \u062F\u06CC\u0633\u06A9 \u067E\u0627\u06CC\u062F\u0627\u0631\u060C ALLOW_HOST_JSON_IN_PRODUCTION=true \u0642\u0631\u0627\u0631 \u062F\u0647\u06CC\u062F."
    );
  }
}
function readHostJson() {
  assertHostJsonAllowed();
  const filePath = getHostStoreFilePath();
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function writeHostJson(store) {
  assertHostJsonAllowed();
  const filePath = getHostStoreFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 448 });
  }
  const tmpPath = path.resolve(dir, `bazarara-store.${process.pid}.${Date.now()}.tmp`);
  if (!tmpPath.startsWith(dir + path.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0648\u0642\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: "utf8", mode: 384 });
  fs.renameSync(tmpPath, filePath);
}
var pgSchemaEnsuredFor = "";
var bootstrapCache = null;
var BOOTSTRAP_CACHE_TTL_MS = 1e4;
async function ensureBackendSchema() {
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    if (!fs.existsSync(getHostStoreFilePath())) {
      writeHostJson(store);
    }
    return {
      ok: true,
      driver: cfg.driver,
      message: "\u0641\u0636\u0627\u06CC \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0645\u0633\u062A\u0642\u0644 \u0631\u0648\u06CC \u0641\u0627\u06CC\u0644 \u0633\u0631\u0648\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0622\u0645\u0627\u062F\u0647 \u0634\u062F."
    };
  }
  if (cfg.driver === "supabase_rest") {
    const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/bazarara_records?select=doc_id&limit=1`, {
      method: "GET",
      headers: {
        apikey: cfg.supabaseKey || "",
        Authorization: `Bearer ${cfg.supabaseKey || ""}`
      },
      signal: AbortSignal.timeout(8e3)
    });
    if (!resp.ok) {
      throw new Error(
        `\u062C\u062F\u0648\u0644 bazarara_records \u062F\u0631 Supabase \u06CC\u0627\u0641\u062A \u0646\u0634\u062F \u06CC\u0627 \u06A9\u0644\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u06A9\u062F ${resp.status}). \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL \u0631\u0627 \u062F\u0631 SQL Editor \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\u062F.`
      );
    }
    return {
      ok: true,
      driver: cfg.driver,
      message: "\u062C\u062F\u0648\u0644 Supabase REST API \u0622\u0645\u0627\u062F\u0647 \u0648 \u0645\u062A\u0635\u0644 \u0627\u0633\u062A."
    };
  }
  const pool = getPgPool(cfg.connectionString || "");
  await pool.query(SCHEMA_SQL_INTERNAL);
  pgSchemaEnsuredFor = cfg.connectionString || "";
  return {
    ok: true,
    driver: cfg.driver,
    message: `\u062C\u062F\u0627\u0648\u0644 \u0648 \u0627\u06CC\u0646\u062F\u06A9\u0633\u200C\u0647\u0627 \u062F\u0631 ${getDriverLabelFa(cfg.driver)} \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u06CC\u062C\u0627\u062F/\u0628\u0631\u0631\u0633\u06CC \u0634\u062F\u0646\u062F.`
  };
}
async function ensurePgReady(connectionString) {
  const pool = getPgPool(connectionString);
  if (pgSchemaEnsuredFor !== connectionString) {
    await pool.query(SCHEMA_SQL_INTERNAL);
    pgSchemaEnsuredFor = connectionString;
  }
  return pool;
}
async function upsertRecords(collectionName, records) {
  bootstrapCache = null;
  if (!records.length) return 0;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const cleanRecords = records.map((r) => {
    const id = sanitizeDocId(r.id);
    if (!id || !r.data || typeof r.data !== "object" || Array.isArray(r.data)) return null;
    return { id, data: r.data };
  }).filter((r) => r !== null);
  if (!cleanRecords.length) return 0;
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    if (!store[collectionName]) store[collectionName] = {};
    for (const rec of cleanRecords) {
      store[collectionName][rec.id] = { data: rec.data, updatedAt: nowIso };
    }
    writeHostJson(store);
    return cleanRecords.length;
  }
  if (cfg.driver === "supabase_rest") {
    const payload = cleanRecords.map((rec) => ({
      collection_name: collectionName,
      doc_id: rec.id,
      data: rec.data,
      updated_at: nowIso
    }));
    const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/bazarara_records?on_conflict=collection_name,doc_id`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.supabaseKey || "",
        Authorization: `Bearer ${cfg.supabaseKey || ""}`,
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12e3)
    });
    if (!resp.ok) {
      throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 Supabase REST (\u06A9\u062F ${resp.status}).`);
    }
    return cleanRecords.length;
  }
  const pool = await ensurePgReady(cfg.connectionString || "");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const rec of cleanRecords) {
      await client.query(
        `INSERT INTO bazarara_records (collection_name, doc_id, data, updated_at)
         VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (collection_name, doc_id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [collectionName, rec.id, JSON.stringify(rec.data), nowIso]
      );
    }
    await client.query("COMMIT");
    return cleanRecords.length;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {
    });
    throw err;
  } finally {
    client.release();
  }
}
async function listCollectionRecords(collectionName, limit = 500) {
  const safeLimit = Math.max(1, Math.min(2e3, Math.floor(limit)));
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    const bucket = store[collectionName] || {};
    return Object.entries(bucket).slice(0, safeLimit).map(([id, entry]) => ({
      id,
      data: entry.data,
      updatedAt: entry.updatedAt
    }));
  }
  if (cfg.driver === "supabase_rest") {
    const url = `${cfg.supabaseUrl}/rest/v1/bazarara_records?collection_name=eq.${encodeURIComponent(collectionName)}&select=doc_id,data,updated_at&order=updated_at.desc&limit=${safeLimit}`;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        apikey: cfg.supabaseKey || "",
        Authorization: `Bearer ${cfg.supabaseKey || ""}`
      },
      signal: AbortSignal.timeout(1e4)
    });
    if (!resp.ok) {
      throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u0627\u0632 Supabase REST (\u06A9\u062F ${resp.status}).`);
    }
    const rows = await resp.json();
    return rows.map((row) => ({
      id: row.doc_id,
      data: row.data || {},
      updatedAt: row.updated_at || (/* @__PURE__ */ new Date()).toISOString()
    }));
  }
  const pool = await ensurePgReady(cfg.connectionString || "");
  const result = await pool.query(
    `SELECT doc_id, data, updated_at
     FROM bazarara_records
     WHERE collection_name = $1
     ORDER BY updated_at DESC
     LIMIT $2`,
    [collectionName, safeLimit]
  );
  return result.rows.map((row) => ({
    id: row.doc_id,
    data: row.data || {},
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || "")
  }));
}
async function getSingleRecord(collectionName, docId) {
  const safeId = sanitizeDocId(docId);
  if (!safeId) return null;
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    const entry = store[collectionName]?.[safeId];
    return entry ? { id: safeId, data: entry.data, updatedAt: entry.updatedAt } : null;
  }
  if (cfg.driver === "supabase_rest") {
    const url = `${cfg.supabaseUrl}/rest/v1/bazarara_records?collection_name=eq.${encodeURIComponent(collectionName)}&doc_id=eq.${encodeURIComponent(safeId)}&select=doc_id,data,updated_at&limit=1`;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        apikey: cfg.supabaseKey || "",
        Authorization: `Bearer ${cfg.supabaseKey || ""}`
      },
      signal: AbortSignal.timeout(8e3)
    });
    if (!resp.ok) return null;
    const rows = await resp.json();
    if (!rows.length) return null;
    return { id: rows[0].doc_id, data: rows[0].data || {}, updatedAt: rows[0].updated_at };
  }
  const pool = await ensurePgReady(cfg.connectionString || "");
  const res = await pool.query(
    `SELECT doc_id, data, updated_at
     FROM bazarara_records
     WHERE collection_name = $1 AND doc_id = $2
     LIMIT 1`,
    [collectionName, safeId]
  );
  if (!res.rows.length) return null;
  const row = res.rows[0];
  return {
    id: row.doc_id,
    data: row.data || {},
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || "")
  };
}
async function deleteSingleRecord(collectionName, docId) {
  bootstrapCache = null;
  const safeId = sanitizeDocId(docId);
  if (!safeId) return false;
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    if (!store[collectionName]?.[safeId]) return false;
    delete store[collectionName][safeId];
    writeHostJson(store);
    return true;
  }
  if (cfg.driver === "supabase_rest") {
    const url = `${cfg.supabaseUrl}/rest/v1/bazarara_records?collection_name=eq.${encodeURIComponent(collectionName)}&doc_id=eq.${encodeURIComponent(safeId)}`;
    const resp = await fetch(url, {
      method: "DELETE",
      headers: {
        apikey: cfg.supabaseKey || "",
        Authorization: `Bearer ${cfg.supabaseKey || ""}`
      },
      signal: AbortSignal.timeout(8e3)
    });
    return resp.ok;
  }
  const pool = await ensurePgReady(cfg.connectionString || "");
  const res = await pool.query(
    `DELETE FROM bazarara_records WHERE collection_name = $1 AND doc_id = $2`,
    [collectionName, safeId]
  );
  return (res.rowCount || 0) > 0;
}
async function getCollectionCounts() {
  const counts = ALLOWED_COLLECTIONS.reduce((acc, col) => {
    acc[col] = 0;
    return acc;
  }, {});
  const cfg = detectDriver();
  if (cfg.driver === "host_json") {
    const store = readHostJson();
    for (const col of ALLOWED_COLLECTIONS) {
      counts[col] = Object.keys(store[col] || {}).length;
    }
    return counts;
  }
  if (cfg.driver === "supabase_rest") {
    await Promise.all(
      ALLOWED_COLLECTIONS.map(async (col) => {
        try {
          const url = `${cfg.supabaseUrl}/rest/v1/bazarara_records?collection_name=eq.${encodeURIComponent(col)}&select=doc_id`;
          const resp = await fetch(url, {
            method: "HEAD",
            headers: {
              apikey: cfg.supabaseKey || "",
              Authorization: `Bearer ${cfg.supabaseKey || ""}`,
              Prefer: "count=exact"
            },
            signal: AbortSignal.timeout(6e3)
          });
          const range = resp.headers.get("content-range") || "";
          const total = range.split("/")[1];
          counts[col] = total && !Number.isNaN(Number(total)) ? Number(total) : 0;
        } catch {
          counts[col] = 0;
        }
      })
    );
    return counts;
  }
  const pool = await ensurePgReady(cfg.connectionString || "");
  const res = await pool.query(
    `SELECT collection_name, COUNT(*)::int AS cnt
     FROM bazarara_records
     WHERE collection_name = ANY($1::text[])
     GROUP BY collection_name`,
    [ALLOWED_COLLECTIONS]
  );
  for (const row of res.rows) {
    if (isValidCollectionName(row.collection_name)) {
      counts[row.collection_name] = Number(row.cnt || 0);
    }
  }
  return counts;
}
async function getSyncSettings() {
  try {
    const rec = await getSingleRecord(META_COLLECTION, SYNC_SETTINGS_DOC_ID);
    if (!rec) return { ...DEFAULT_SYNC_SETTINGS };
    const data = rec.data;
    return {
      preferredMode: data.preferredMode === "backend_first" || data.preferredMode === "auto" ? data.preferredMode : "hybrid_fallback",
      siteOriginHint: typeof data.siteOriginHint === "string" ? data.siteOriginHint : "",
      iranCdnFreeMode: data.iranCdnFreeMode !== false,
      lastPushedAt: typeof data.lastPushedAt === "string" ? data.lastPushedAt : void 0,
      lastPulledAt: typeof data.lastPulledAt === "string" ? data.lastPulledAt : void 0,
      lastPushCount: typeof data.lastPushCount === "number" ? data.lastPushCount : void 0
    };
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}
async function saveSyncSettings(patch) {
  const prev = await getSyncSettings();
  const next = {
    preferredMode: patch.preferredMode === "backend_first" || patch.preferredMode === "auto" || patch.preferredMode === "hybrid_fallback" ? patch.preferredMode : prev.preferredMode,
    siteOriginHint: typeof patch.siteOriginHint === "string" ? patch.siteOriginHint.trim().slice(0, 200) : prev.siteOriginHint,
    iranCdnFreeMode: typeof patch.iranCdnFreeMode === "boolean" ? patch.iranCdnFreeMode : prev.iranCdnFreeMode,
    lastPushedAt: patch.lastPushedAt ?? prev.lastPushedAt,
    lastPulledAt: patch.lastPulledAt ?? prev.lastPulledAt,
    lastPushCount: patch.lastPushCount ?? prev.lastPushCount
  };
  await upsertRecords(META_COLLECTION, [{ id: SYNC_SETTINGS_DOC_ID, data: next }]);
  return next;
}
var SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
var SESSION_TTL_MS = 1e3 * 60 * 60 * 12;
function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPasswordScrypt(password, stored) {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
function safeCompareToken(candidate, expected) {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
function issueBackendSessionToken() {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ sub: "super_admin", exp: expiresAt })).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return { token: `${payload}.${sig}`, expiresAt };
}
function verifyBackendSessionToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (!safeCompareToken(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed.sub === "super_admin" && typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}
async function getAuthState() {
  const adminTokenEnv = Boolean((process.env.BACKEND_ADMIN_TOKEN || "").trim());
  if (adminTokenEnv) {
    return { adminTokenEnv: true, authClaimed: true };
  }
  try {
    const rec = await getSingleRecord(META_COLLECTION, AUTH_DOC_ID);
    return { adminTokenEnv: false, authClaimed: Boolean(rec?.data?.passwordHash) };
  } catch {
    return { adminTokenEnv: false, authClaimed: false };
  }
}
async function claimBackendAdminPassword(password) {
  const clean = password.trim();
  if (clean.length < 8 || clean.length > 128) {
    return { ok: false, error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F8 \u062A\u0627 \u06F1\u06F2\u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." };
  }
  if ((process.env.BACKEND_ADMIN_TOKEN || "").trim()) {
    return { ok: false, error: "\u06A9\u0644\u06CC\u062F BACKEND_ADMIN_TOKEN \u062F\u0631 \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F\u0647 \u0648 \u0627\u0648\u0644\u0648\u06CC\u062A \u062F\u0627\u0631\u062F." };
  }
  const existing = await getSingleRecord(META_COLLECTION, AUTH_DOC_ID);
  if (existing?.data?.passwordHash) {
    return { ok: false, error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." };
  }
  await upsertRecords(META_COLLECTION, [
    {
      id: AUTH_DOC_ID,
      data: {
        passwordHash: hashPasswordScrypt(clean),
        claimedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    }
  ]);
  return { ok: true };
}
async function verifyBackendAdminSecret(secret) {
  const clean = secret.trim();
  if (!clean) return false;
  const envToken = (process.env.BACKEND_ADMIN_TOKEN || "").trim();
  if (envToken) {
    return safeCompareToken(clean, envToken);
  }
  const rec = await getSingleRecord(META_COLLECTION, AUTH_DOC_ID);
  const hash = typeof rec?.data?.passwordHash === "string" ? rec.data.passwordHash : "";
  if (!hash) return false;
  return verifyPasswordScrypt(clean, hash);
}
async function isAuthorizedBearer(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  if (verifyBackendSessionToken(token)) return true;
  const envToken = (process.env.BACKEND_ADMIN_TOKEN || "").trim();
  if (envToken && safeCompareToken(token, envToken)) return true;
  return false;
}
async function probeBackendStatus() {
  const started = Date.now();
  const cfg = detectDriver();
  const envConfigured = {
    databaseUrl: Boolean((process.env.DATABASE_URL || "").trim()),
    neonUrl: Boolean((process.env.NEON_DATABASE_URL || "").trim()),
    supabaseUrl: Boolean((process.env.SUPABASE_URL || "").trim()),
    supabaseServiceKey: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()),
    adminTokenEnv: Boolean((process.env.BACKEND_ADMIN_TOKEN || "").trim())
  };
  let connected = false;
  let message = "";
  let counts = ALLOWED_COLLECTIONS.reduce((acc, col) => {
    acc[col] = 0;
    return acc;
  }, {});
  let syncSettings = { ...DEFAULT_SYNC_SETTINGS };
  let authClaimed = envConfigured.adminTokenEnv;
  try {
    await ensureBackendSchema();
    counts = await getCollectionCounts();
    syncSettings = await getSyncSettings();
    const authState = await getAuthState();
    authClaimed = authState.authClaimed;
    connected = true;
    message = `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 ${getDriverLabelFa(cfg.driver)} \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A.`;
  } catch (err) {
    connected = false;
    message = err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0628\u06A9\u200C\u0627\u0646\u062F.";
  }
  const totalRecords = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return {
    driver: cfg.driver,
    driverLabelFa: getDriverLabelFa(cfg.driver),
    connected,
    latencyMs: Date.now() - started,
    envConfigured,
    authClaimed,
    requiresAuthSetup: !envConfigured.adminTokenEnv && !authClaimed,
    counts,
    totalRecords,
    syncSettings,
    message
  };
}
async function getPublicBootstrapPayload() {
  if (bootstrapCache && Date.now() - bootstrapCache.at < BOOTSTRAP_CACHE_TTL_MS) {
    return bootstrapCache.data;
  }
  const data = await buildPublicBootstrapPayload();
  bootstrapCache = { at: Date.now(), data };
  return data;
}
async function buildPublicBootstrapPayload() {
  const cfg = detectDriver();
  const syncSettings = await getSyncSettings();
  const [settingsRec, storeRecs, productRecs] = await Promise.all([
    getSingleRecord("siteSettings", "global"),
    listCollectionRecords("stores", 200),
    listCollectionRecords("products", 500)
  ]);
  const pickPublicFields = (source, allowed) => Object.fromEntries(
    allowed.filter((key) => Object.prototype.hasOwnProperty.call(source, key)).map((key) => [key, source[key]])
  );
  const publicStoreFields = [
    "id",
    "name",
    "slug",
    "description",
    "logoUrl",
    "bannerUrl",
    "category",
    "status",
    "rating",
    "salesCount",
    "city",
    "createdAt",
    "updatedAt"
  ];
  const publicProductFields = [
    "id",
    "storeId",
    "storeName",
    "title",
    "slug",
    "category",
    "brand",
    "price",
    "compareAtPrice",
    "stock",
    "imageUrl",
    "galleryUrls",
    "colors",
    "sizes",
    "specs",
    "availabilityLabel",
    "customLabels",
    "description",
    "status",
    "featured",
    "rating",
    "createdAt",
    "updatedAt",
    "seoTitle",
    "seoDescription",
    "seoKeywords"
  ];
  const activeStores = storeRecs.map((r) => r.data).filter((store) => store.status === "active").map((store) => pickPublicFields(store, publicStoreFields));
  const publishedProducts = productRecs.map((r) => r.data).filter((product) => product.status === "published").map((product) => pickPublicFields(product, publicProductFields));
  return {
    ok: true,
    driver: cfg.driver,
    preferredMode: syncSettings.preferredMode,
    siteSettings: settingsRec?.data || null,
    stores: activeStores,
    products: publishedProducts,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// server/runtimeConfig.ts
var META_COLLECTION2 = "_system_meta";
var RUNTIME_DOC_ID = "runtime_config";
var CACHE_TTL_MS = 5e3;
var cache = null;
function envFirebaseOverride() {
  const raw = (process.env.FIREBASE_ENABLED || "").trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "off") return false;
  if (raw === "true" || raw === "1" || raw === "on") return true;
  return null;
}
function isRuntimeAiProvider(value) {
  return value === "gemini" || value === "openai" || value === "openrouter" || value === "custom";
}
function normalizeAi(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  if (!isRuntimeAiProvider(obj.provider)) return null;
  return {
    provider: obj.provider,
    apiKey: typeof obj.apiKey === "string" ? obj.apiKey : "",
    baseUrl: typeof obj.baseUrl === "string" ? obj.baseUrl : "",
    model: typeof obj.model === "string" ? obj.model : "",
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : void 0
  };
}
async function getRuntimeConfig(force = false) {
  const envOverride = envFirebaseOverride();
  if (cache && !force && envOverride === null && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.value;
  }
  let value = {
    firebaseEnabled: envOverride === null ? true : envOverride,
    ai: null
  };
  try {
    const rec = await getSingleRecord(META_COLLECTION2, RUNTIME_DOC_ID);
    if (rec?.data) {
      const storedFirebase = typeof rec.data.firebaseEnabled === "boolean" ? rec.data.firebaseEnabled : true;
      value = {
        firebaseEnabled: envOverride === null ? storedFirebase : envOverride,
        ai: normalizeAi(rec.data.ai)
      };
    }
  } catch {
  }
  if (envOverride === null) {
    cache = { at: Date.now(), value };
  }
  return value;
}
function maskRuntimeAi(ai) {
  return {
    provider: ai?.provider || null,
    baseUrl: ai?.baseUrl || "",
    model: ai?.model || "",
    apiKeySet: Boolean(ai?.apiKey),
    updatedAt: ai?.updatedAt
  };
}
async function persistRuntimeConfig(next) {
  await upsertRecords(META_COLLECTION2, [
    {
      id: RUNTIME_DOC_ID,
      data: {
        firebaseEnabled: next.firebaseEnabled,
        ai: next.ai,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    }
  ]);
  cache = { at: Date.now(), value: next };
  return next;
}
async function saveRuntimeFirebaseEnabled(enabled) {
  const current = await getRuntimeConfig(true);
  return persistRuntimeConfig({ ...current, firebaseEnabled: enabled });
}
async function saveRuntimeAiConfig(input) {
  const current = await getRuntimeConfig(true);
  const next = {
    ...current,
    ai: {
      provider: input.provider,
      apiKey: input.apiKey.trim(),
      baseUrl: input.baseUrl.trim().replace(/\/+$/, ""),
      model: input.model.trim(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
  return persistRuntimeConfig(next);
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
var configuredFrontendOrigins = new Set(
  (process.env.FRONTEND_ORIGINS || "").split(",").map((origin) => origin.trim().replace(/\/+$/, "")).filter(Boolean)
);
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (!origin) {
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
    return;
  }
  const sameOrigin = `${req.protocol}://${req.get("host")}` === origin;
  const allowed = sameOrigin || configuredFrontendOrigins.has(origin);
  if (allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(allowed ? 204 : 403);
    return;
  }
  next();
});
var defaultJsonParser = express.json({ limit: "1mb" });
app.use((req, res, next) => {
  if (req.path === "/api/backend/sync/push") {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});
var isPreviewEmbedAllowed = process.env.NODE_ENV !== "production" || /^https:\/\/ais-(dev|pre)-[^/]+\.run\.app/i.test((process.env.APP_URL || "").trim()) || process.env.ALLOW_IFRAME_EMBED === "true";
var FRAME_ANCESTORS = (process.env.FRAME_ANCESTORS || "").trim() || (isPreviewEmbedAllowed ? "'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com" : "'self'");
var CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://*.googleapis.com https://*.gstatic.com https://*.firebaseapp.com https://*.firebaseio.com https://accounts.google.com https://apis.google.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.google.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.cloudfunctions.net https://*.run.app https://*.a.run.app https://*.googleusercontent.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${FRAME_ANCESTORS}`
].join("; ");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (!isPreviewEmbedAllowed && FRAME_ANCESTORS === "'self'") {
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
  }
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  const p = req.path.toLowerCase();
  if (p.startsWith("/sistanwolf") || p.startsWith("/frooshandeghan")) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  if (p.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  } else if (p.startsWith("/images/") || p.startsWith("/src/assets/images/") || p === "/og-preview.jpg" || p === "/icon.svg") {
    res.setHeader("Cache-Control", "public, max-age=2592000, stale-while-revalidate=86400");
  }
  next();
});
var COMPRESSIBLE_RE = /^(text\/(?!event-stream)|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!acceptEncoding.includes("gzip") || req.method === "HEAD") {
    next();
    return;
  }
  const compressIfEligible = (raw) => {
    if (res.headersSent || res.statusCode !== 200) return null;
    if (res.getHeader("Content-Encoding")) return null;
    const contentType = String(res.getHeader("Content-Type") || "");
    if (!COMPRESSIBLE_RE.test(contentType)) return null;
    try {
      const zipped = zlib.gzipSync(raw, { level: 4 });
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Content-Length", String(zipped.length));
      return zipped;
    } catch {
      return null;
    }
  };
  const origSend = res.send.bind(res);
  res.send = ((body) => {
    if (res.headersSent) return origSend(body);
    let buf = null;
    if (typeof body === "string") buf = Buffer.from(body);
    else if (Buffer.isBuffer(body)) buf = body;
    else if (body && typeof body === "object") {
      buf = Buffer.from(JSON.stringify(body));
      if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    if (buf && buf.length >= 1024) {
      const zipped = compressIfEligible(buf);
      if (zipped) return origSend(zipped);
    }
    return origSend(body);
  });
  let wroteStream = false;
  const origWrite = res.write.bind(res);
  res.write = ((chunk, ...rest) => {
    wroteStream = true;
    return origWrite(chunk, ...rest);
  });
  const origEnd = res.end.bind(res);
  res.end = ((chunk, encodingOrCb, maybeCb) => {
    if (!wroteStream && req.method === "GET" && chunk !== void 0 && chunk !== null && typeof chunk !== "function") {
      const enc = typeof encodingOrCb === "string" ? encodingOrCb : "utf8";
      const cb = typeof encodingOrCb === "function" ? encodingOrCb : maybeCb;
      let buf = null;
      if (typeof chunk === "string") buf = Buffer.from(chunk, enc);
      else if (Buffer.isBuffer(chunk)) buf = chunk;
      else if (chunk instanceof Uint8Array) buf = Buffer.from(chunk);
      if (buf && buf.length >= 2048) {
        const zipped = compressIfEligible(buf);
        if (zipped) {
          return cb ? origEnd(zipped, cb) : origEnd(zipped);
        }
      }
    }
    return origEnd(chunk, encodingOrCb, maybeCb);
  });
  next();
});
var getGeminiClient = (apiKeyOverride) => {
  const apiKey = (apiKeyOverride || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
};
var rateBuckets = /* @__PURE__ */ new Map();
function checkRateLimit(bucketName, ip, dailyLimit, cooldownSec) {
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const now = Date.now();
  let bucket = rateBuckets.get(bucketName);
  if (!bucket) {
    bucket = /* @__PURE__ */ new Map();
    rateBuckets.set(bucketName, bucket);
  }
  if (bucket.size > 5e3) {
    for (const [k, v] of bucket.entries()) {
      if (v.day !== today) bucket.delete(k);
    }
    if (bucket.size > 5e3) bucket.clear();
  }
  const prev = bucket.get(ip);
  if (!prev || prev.day !== today) {
    bucket.set(ip, { day: today, count: 1, lastAt: now });
    return null;
  }
  if (cooldownSec > 0 && now - prev.lastAt < cooldownSec * 1e3) {
    return `\u0644\u0637\u0641\u0627\u064B ${cooldownSec} \u062B\u0627\u0646\u06CC\u0647 \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F \u0648 \u0633\u067E\u0633 \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u062F\u0647\u06CC\u062F.`;
  }
  if (prev.count >= dailyLimit) {
    return `\u0633\u0647\u0645\u06CC\u0647 \u0631\u0648\u0632\u0627\u0646\u0647 (${dailyLimit} \u062F\u0631\u062E\u0648\u0627\u0633\u062A) \u0628\u0631\u0627\u06CC \u0627\u0645\u0631\u0648\u0632 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F\u0647 \u0627\u0633\u062A.`;
  }
  prev.count += 1;
  prev.lastAt = now;
  return null;
}
function getClientIp(req) {
  return req.ip || req.socket.remoteAddress || "unknown";
}
function isPrivateOrLoopbackHost(rawHost) {
  let host = rawHost.toLowerCase().trim();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "::1" || host === "::" || host === "0:0:0:0:0:0:0:1") return true;
  if (host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) return true;
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice(7);
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(mapped)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(mapped)) return true;
  }
  if (host === "0.0.0.0") return true;
  if (host.startsWith("10.") || host.startsWith("127.") || host.startsWith("192.168.") || host.startsWith("169.254.")) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (host.startsWith("100.6") || host.startsWith("100.7")) return true;
  return false;
}
function isSafeExternalAiBaseUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host.endsWith(".") === true && isPrivateOrLoopbackHost(host.slice(0, -1))) return false;
    if (isPrivateOrLoopbackHost(host)) return false;
    return true;
  } catch {
    return false;
  }
}
var ALLOWED_GEMINI_MODELS = /* @__PURE__ */ new Set([
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen"
]);
var aiRequestSchema = z.object({
  mode: z.enum(["shopping_advisor", "product_copy", "seo_meta", "admin_insight"]),
  prompt: z.string().trim().min(1, "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062E\u0627\u0644\u06CC \u0628\u0627\u0634\u062F.").max(2e3, "\u0637\u0648\u0644 \u067E\u06CC\u0627\u0645 \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u06F2\u06F0\u06F0\u06F0 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0627\u0633\u062A."),
  context: z.string().max(12e3, "\u0637\u0648\u0644 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0632\u0645\u06CC\u0646\u0647 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.").optional(),
  provider: z.enum(["gemini", "openai", "openrouter", "custom"]).optional(),
  model: z.string().trim().max(140).optional(),
  // Provider endpoints and API keys are server-controlled; never accept a custom URL from callers.
  systemPrompt: z.string().trim().max(2500, "\u0637\u0648\u0644 \u062F\u0633\u062A\u0648\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.").optional(),
  fallbackToGemini: z.boolean().optional()
});
var digikalaImportSchema = z.object({
  url: z.string().trim().min(4, "\u0644\u06CC\u0646\u06A9 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0645\u062D\u0635\u0648\u0644 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.").max(800, "\u0637\u0648\u0644 \u0644\u06CC\u0646\u06A9 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.")
});
var aiTestSchema = z.object({
  provider: z.enum(["gemini", "openai", "openrouter", "custom"]),
  model: z.string().trim().max(140).optional()
});
var runtimeConfigSchema = z.object({
  firebaseEnabled: z.boolean()
});
var aiConfigSchema = z.object({
  provider: z.enum(["gemini", "openai", "openrouter", "custom"]),
  apiKey: z.string().trim().max(400).optional(),
  baseUrl: z.string().trim().max(300).optional(),
  model: z.string().trim().max(140).optional(),
  clearKey: z.boolean().optional()
});
async function getSavedAiConfig() {
  try {
    return (await getRuntimeConfig()).ai;
  } catch {
    return null;
  }
}
function savedKeyFor(saved, provider) {
  return saved && saved.provider === provider && saved.apiKey ? saved.apiKey : "";
}
var telegramSchema = z.object({
  chatId: z.string().trim().regex(/^-?[0-9a-zA-Z_@]{3,64}$/, "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A"),
  message: z.string().trim().min(1).max(2e3)
});
var paymentInitSchema = z.object({
  amount: z.number().int().positive().max(1e10),
  description: z.string().trim().min(2).max(250),
  callbackUrl: z.string().trim().url().max(300).refine((u) => u.startsWith("https://") || u.startsWith("http://"), "\u0622\u062F\u0631\u0633 \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0627\u06CC\u062F \u0628\u0627 http \u06CC\u0627 https \u0634\u0631\u0648\u0639 \u0634\u0648\u062F"),
  orderId: z.string().trim().regex(/^[a-zA-Z0-9_\-]{1,128}$/),
  mobile: z.string().trim().max(20).optional()
});
var smsSchema = z.object({
  receptor: z.string().trim().regex(/^(09|\+?989)[0-9]{9}$/, "\u0634\u0645\u0627\u0631\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0627\u06CC\u0631\u0627\u0646 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F"),
  message: z.string().trim().min(2).max(600),
  sender: z.string().trim().max(30).optional()
});
var backendAuthSchema = z.object({
  secret: z.string().min(4).max(200)
});
var backendSettingsSchema = z.object({
  preferredMode: z.enum(["auto", "hybrid_fallback", "backend_first"]).optional(),
  siteOriginHint: z.string().trim().max(200).optional(),
  iranCdnFreeMode: z.boolean().optional()
});
var backendPushSchema = z.object({
  collections: z.record(
    z.string(),
    z.array(
      z.object({
        id: z.string().min(1).max(160),
        data: z.record(z.string(), z.unknown())
      })
    ).max(1e3)
  )
});
async function requireBackendAdmin(req, res) {
  const ok = await isAuthorizedBearer(req.headers.authorization);
  if (!ok) {
    res.status(401).json({
      error: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647 \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u0628\u062E\u0634 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0634\u0648\u06CC\u062F."
    });
    return false;
  }
  return true;
}
var DEFAULT_PROMPTS = {
  shopping_advisor: "\u0634\u0645\u0627 \u062F\u0633\u062A\u06CC\u0627\u0631 \u062E\u0631\u06CC\u062F \u0647\u0648\u0634\u0645\u0646\u062F \u0648 \u062A\u062E\u0635\u0635\u06CC \u0628\u0627\u0632\u0627\u0631 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \xAB\u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627\xBB \u0647\u0633\u062A\u06CC\u062F. \u0628\u0647 \u0632\u0628\u0627\u0646 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0627\u0646\u060C \u062F\u0642\u06CC\u0642 \u0648 \u0628\u06CC\u200C\u0637\u0631\u0641\u0627\u0646\u0647 \u0628\u0647 \u0645\u0634\u062A\u0631\u06CC \u06A9\u0645\u06A9 \u06A9\u0646\u06CC\u062F \u0628\u0647\u062A\u0631\u06CC\u0646 \u0645\u062D\u0635\u0648\u0644 \u0631\u0627 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0628\u0648\u062F\u062C\u0647\u060C \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u062F. \u067E\u0627\u0633\u062E \u06A9\u0648\u062A\u0627\u0647\u060C \u0633\u0627\u062E\u062A\u0627\u0631\u0645\u0646\u062F \u0648 \u06A9\u0627\u0631\u0628\u0631\u062F\u06CC \u0628\u0627\u0634\u062F.",
  product_copy: "\u0634\u0645\u0627 \u06A9\u0627\u0631\u0634\u0646\u0627\u0633 \u0627\u0631\u0634\u062F \u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u06CC (\u0645\u062B\u0644 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u0648 \u0622\u0645\u0627\u0632\u0648\u0646) \u0647\u0633\u062A\u06CC\u062F. \u0628\u0631 \u0627\u0633\u0627\u0633 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u062D\u0635\u0648\u0644\u060C \u06CC\u06A9 \u062A\u0648\u0636\u06CC\u062D \u0641\u0627\u0631\u0633\u06CC \u062D\u0631\u0641\u0647\u200C\u0627\u06CC\u060C \u062C\u0630\u0627\u0628 \u0648 \u0633\u0626\u0648\u0645\u062D\u0648\u0631 \u0634\u0627\u0645\u0644 \u0645\u0639\u0631\u0641\u06CC \u06A9\u0648\u062A\u0627\u0647\u060C \u06F5 \u0648\u06CC\u0698\u06AF\u06CC \u06A9\u0644\u06CC\u062F\u06CC \u0648 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062C\u0645\u0639\u200C\u0628\u0646\u062F\u06CC \u0628\u0631\u0627\u06CC \u062E\u0631\u06CC\u062F\u0627\u0631 \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F.",
  seo_meta: "\u0634\u0645\u0627 \u0645\u062A\u062E\u0635\u0635 \u0633\u0626\u0648\u06CC \u0641\u0646\u06CC \u06AF\u0648\u06AF\u0644 \u0628\u0631\u0627\u06CC \u0633\u0627\u06CC\u062A\u200C\u0647\u0627\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u06CC \u0627\u06CC\u0631\u0627\u0646\u06CC \u0647\u0633\u062A\u06CC\u062F. \u0641\u0642\u0637 \u06CC\u06A9 JSON \u0645\u0639\u062A\u0628\u0631 \u0628\u0627 \u0641\u06CC\u0644\u062F\u0647\u0627\u06CC seoTitle (\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F6\u06F0 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0641\u0627\u0631\u0633\u06CC)\u060C seoDescription (\u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F5\u06F5 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0641\u0627\u0631\u0633\u06CC)\u060C ogTitle\u060C ogDescription \u0648 keywords (\u0622\u0631\u0627\u06CC\u0647 \u06F5 \u0639\u0628\u0627\u0631\u062A \u06A9\u0644\u06CC\u062F\u06CC) \u062A\u0648\u0644\u06CC\u062F \u06A9\u0646\u06CC\u062F.",
  admin_insight: "\u0634\u0645\u0627 \u0645\u0634\u0627\u0648\u0631 \u0627\u0631\u0634\u062F \u0631\u0634\u062F \u0641\u0631\u0648\u0634 \u0648 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u0627\u0632\u0627\u0631\u0686\u0647 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \u0647\u0633\u062A\u06CC\u062F. \u0628\u0631 \u0627\u0633\u0627\u0633 \u0622\u0645\u0627\u0631 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0648 \u0633\u0641\u0627\u0631\u0634\u200C\u0647\u0627\u060C \u062A\u062D\u0644\u06CC\u0644 \u0634\u0641\u0627\u0641 \u0648 \u06F3 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0639\u0645\u0644\u06CC \u0648 \u0627\u0648\u0644\u0648\u06CC\u062A\u200C\u0628\u0646\u062F\u06CC\u200C\u0634\u062F\u0647 \u0628\u0647 \u0632\u0628\u0627\u0646 \u0641\u0627\u0631\u0633\u06CC \u0628\u0631\u0627\u06CC \u0627\u0641\u0632\u0627\u06CC\u0634 \u0641\u0631\u0648\u0634 \u0648 \u0628\u0647\u0628\u0648\u062F \u062A\u062C\u0631\u0628\u0647 \u0645\u0634\u062A\u0631\u06CC \u0627\u0631\u0627\u0626\u0647 \u062F\u0647\u06CC\u062F."
};
async function callOpenAiCompatible(baseUrl, apiKey, model, systemPrompt, inputText, expectJson) {
  if (!isSafeExternalAiBaseUrl(baseUrl)) {
    throw new Error("\u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0633\u0641\u0627\u0631\u0634\u06CC \u0628\u0627\u06CC\u062F HTTPS \u0639\u0645\u0648\u0645\u06CC \u0648 \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F.");
  }
  const url = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  const body = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: inputText }
    ]
  };
  if (expectJson) {
    body.response_format = { type: "json_object" };
  }
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12e3)
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error?.message || `\u062E\u0637\u0627 \u062F\u0631 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (\u06A9\u062F ${resp.status})`);
  }
  return data.choices?.[0]?.message?.content?.trim() || "";
}
function extractUpstreamErrorMessage(err) {
  if (!err || typeof err !== "object") {
    return "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC";
  }
  const e = err;
  let statusCode = Number(e.statusCode || e.status || 0);
  let apiStatus = "";
  let apiReason = "";
  let apiMessage = "";
  if (typeof e.body === "string" && e.body.trim()) {
    try {
      const parsed = JSON.parse(e.body);
      const root = Array.isArray(parsed) ? parsed[0] : parsed;
      const inner = root?.error;
      if (inner) {
        if (inner.code) statusCode = Number(inner.code) || statusCode;
        if (inner.status) apiStatus = String(inner.status);
        if (inner.message) apiMessage = String(inner.message);
        const reasonItem = Array.isArray(inner.details) ? inner.details.find((d) => d && typeof d.reason === "string") : void 0;
        if (reasonItem?.reason) apiReason = reasonItem.reason;
      }
    } catch {
    }
  }
  const rawMsg = apiMessage || (typeof e.message === "string" ? e.message : "");
  const safeMsg = rawMsg.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]").replace(/sk-[0-9A-Za-z_-]{16,}/g, "[REDACTED]").slice(0, 260);
  const tag = apiReason || apiStatus || (statusCode ? `HTTP ${statusCode}` : "");
  if (apiReason === "API_KEY_INVALID" || /api key not valid|api_key_invalid/i.test(safeMsg)) {
    return "\u06A9\u0644\u06CC\u062F API \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u06CC\u0633 (Settings > Secrets) \u06CC\u0627 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u0627\u0635\u0644\u06CC \u06A9\u0644\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 Gemini \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
  }
  if (apiStatus === "PERMISSION_DENIED" || statusCode === 403) {
    return "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 Gemini \u0631\u062F \u0634\u062F (\u06A9\u062F \u06F4\u06F0\u06F3). \u0644\u0637\u0641\u0627\u064B \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0627\u0644 \u0628\u0648\u062F\u0646 \u06A9\u0644\u06CC\u062F API \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A (Settings > Secrets) \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
  }
  if (apiStatus === "RESOURCE_EXHAUSTED" || statusCode === 429) {
    return "\u0633\u0647\u0645\u06CC\u0647 \u06CC\u0627 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0646\u0631\u062E \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062A\u0645\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0633\u0637\u062D \u06A9\u0644\u06CC\u062F API \u0631\u0627 \u0627\u0631\u062A\u0642\u0627 \u062F\u0647\u06CC\u062F.";
  }
  if (apiStatus === "NOT_FOUND" || statusCode === 404) {
    return "\u0645\u062F\u0644 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u0645\u062F\u0644 \u0631\u0627 \u0631\u0648\u06CC gemini-helium \u06CC\u0627 gemini-3.5-flash-lite \u0642\u0631\u0627\u0631 \u062F\u0647\u06CC\u062F.";
  }
  if (apiStatus === "FAILED_PRECONDITION" || /user location is not supported/i.test(safeMsg)) {
    return "\u0633\u0631\u0648\u06CC\u0633 Gemini \u062F\u0631 \u0645\u0648\u0642\u0639\u06CC\u062A \u062C\u063A\u0631\u0627\u0641\u06CC\u0627\u06CC\u06CC \u06CC\u0627 \u0634\u0631\u0627\u06CC\u0637 \u0641\u0639\u0644\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A (FAILED_PRECONDITION). \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0627\u0632 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0645\u062B\u0644 OpenRouter \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.";
  }
  if (safeMsg && !safeMsg.includes('{"httpMeta"')) {
    return tag ? `${safeMsg} (${tag})` : safeMsg;
  }
  if (apiMessage) {
    return tag ? `${apiMessage.slice(0, 220)} (${tag})` : apiMessage.slice(0, 220);
  }
  return tag ? `\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (${tag}). \u0644\u0637\u0641\u0627\u064B \u0645\u062F\u0644 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06A9\u0644\u06CC\u062F API \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.` : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC";
}
async function callGemini(modelInput, systemPrompt, inputText, expectJson, apiKeyOverride) {
  const ai = getGeminiClient(apiKeyOverride);
  if (!ai) {
    throw new Error(
      "\u06A9\u0644\u06CC\u062F Gemini \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u0644\u06CC\u062F GEMINI_API_KEY \u0631\u0627 \u062F\u0631 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0633\u0631\u0648\u0631 \u06CC\u0627 \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 (\u0628\u062E\u0634 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC) \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F."
    );
  }
  const model = modelInput && ALLOWED_GEMINI_MODELS.has(modelInput) ? modelInput : "gemini-helium";
  const cleanSystem = systemPrompt.trim();
  if (expectJson) {
    const interaction2 = await ai.interactions.create({
      model,
      input: inputText,
      ...cleanSystem ? { system_instruction: cleanSystem } : {},
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            seoTitle: { type: "string" },
            seoDescription: { type: "string" },
            ogTitle: { type: "string" },
            ogDescription: { type: "string" },
            keywords: { type: "array", items: { type: "string" } }
          },
          required: ["seoTitle", "seoDescription", "ogTitle", "ogDescription", "keywords"]
        }
      }
    });
    return interaction2.output_text?.trim() || "{}";
  }
  const interaction = await ai.interactions.create({
    model,
    input: inputText,
    ...cleanSystem ? { system_instruction: cleanSystem } : {},
    store: false
  });
  return interaction.output_text?.trim() || "";
}
app.get("/api/health", async (_req, res) => {
  res.json({ ok: true, service: "bazarara", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
});
app.get("/runtime-config.js", async (_req, res) => {
  let firebaseEnabled = process.env.FIREBASE_ENABLED !== "false";
  try {
    firebaseEnabled = (await getRuntimeConfig()).firebaseEnabled;
  } catch {
  }
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(`window.__BAZARARA_FIREBASE_ENABLED__=${firebaseEnabled ? "true" : "false"};`);
});
app.get("/api/runtime-config", async (_req, res) => {
  try {
    const cfg = await getRuntimeConfig();
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, firebaseEnabled: cfg.firebaseEnabled });
  } catch {
    res.json({ ok: true, firebaseEnabled: process.env.FIREBASE_ENABLED !== "false" });
  }
});
app.patch("/api/runtime-config", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  const parsed = runtimeConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0645\u0642\u062F\u0627\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0627\u06CC\u0631\u0628\u06CC\u0633 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  if ((process.env.FIREBASE_ENABLED || "").trim()) {
    res.status(409).json({
      error: "\u0645\u062A\u063A\u06CC\u0631 FIREBASE_ENABLED \u062F\u0631 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F\u0647 \u0648 \u0627\u0648\u0644\u0648\u06CC\u062A \u062F\u0627\u0631\u062F."
    });
    return;
  }
  try {
    const saved = await saveRuntimeFirebaseEnabled(parsed.data.firebaseEnabled);
    res.json({ ok: true, firebaseEnabled: saved.firebaseEnabled });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0627\u06CC\u0631\u0628\u06CC\u0633 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.get("/api/ai/config", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  try {
    const saved = await getSavedAiConfig();
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, ...maskRuntimeAi(saved) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u062E\u0648\u0627\u0646\u062F\u0646 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.patch("/api/ai/config", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  const parsed = aiConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A API \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  try {
    const existing = await getSavedAiConfig();
    const sameProvider = Boolean(existing && existing.provider === parsed.data.provider);
    const keepExisting = sameProvider && !parsed.data.clearKey;
    const effectiveKey = parsed.data.clearKey ? "" : parsed.data.apiKey && parsed.data.apiKey.length > 0 ? parsed.data.apiKey : keepExisting ? existing?.apiKey || "" : "";
    const effectiveBase = (parsed.data.baseUrl ?? "").trim() || (keepExisting ? existing?.baseUrl || "" : "");
    const effectiveModel = (parsed.data.model ?? "").trim() || (keepExisting ? existing?.model || "" : "");
    if (parsed.data.provider === "custom") {
      if (!effectiveBase || !isSafeExternalAiBaseUrl(effectiveBase)) {
        res.status(400).json({
          error: "\u0622\u062F\u0631\u0633 Base URL \u0633\u0631\u0648\u06CC\u0633 \u0633\u0641\u0627\u0631\u0634\u06CC \u0628\u0627\u06CC\u062F HTTPS \u0639\u0645\u0648\u0645\u06CC \u0648 \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F (\u0645\u062B\u0644 https://api.deepseek.com/v1)."
        });
        return;
      }
      if (!effectiveKey) {
        res.status(400).json({ error: "\u0628\u0631\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633 \u0633\u0641\u0627\u0631\u0634\u06CC\u060C \u06A9\u0644\u06CC\u062F API \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
        return;
      }
    }
    if (!parsed.data.clearKey && !effectiveKey) {
      res.status(400).json({ error: "\u06A9\u0644\u06CC\u062F API \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
      return;
    }
    if (effectiveBase && !isSafeExternalAiBaseUrl(effectiveBase)) {
      res.status(400).json({ error: "\u0622\u062F\u0631\u0633 Base URL \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    const saved = await saveRuntimeAiConfig({
      provider: parsed.data.provider,
      apiKey: effectiveKey,
      baseUrl: effectiveBase,
      model: effectiveModel
    });
    res.json({ ok: true, ...maskRuntimeAi(saved.ai) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.get("/api/backend/status", async (_req, res) => {
  try {
    const status = await probeBackendStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0628\u06A9\u200C\u0627\u0646\u062F."
    });
  }
});
app.get("/api/backend/schema.sql", (_req, res) => {
  res.type("text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="bazarara-schema.sql"');
  res.send(getPublicSchemaSql());
});
app.get("/api/backend/public/bootstrap", async (_req, res) => {
  try {
    const payload = await getPublicBootstrapPayload();
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json(payload);
  } catch (err) {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json({
      ok: false,
      configured: false,
      driver: "none",
      preferredMode: "auto",
      siteSettings: null,
      stores: [],
      products: [],
      reason: err instanceof Error ? err.message : "\u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0645\u0633\u062A\u0642\u0644 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
});
app.post("/api/backend/auth/claim", async (req, res) => {
  if (process.env.NODE_ENV === "production" && !(process.env.BACKEND_ADMIN_TOKEN || "").trim()) {
    res.status(503).json({
      error: "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0645\u0646 \u0645\u062F\u06CC\u0631 \u0628\u06A9\u200C\u0627\u0646\u062F \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A. \u0627\u0628\u062A\u062F\u0627 BACKEND_ADMIN_TOKEN \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0645\u062D\u0631\u0645\u0627\u0646\u0647 \u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F \u0648 \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0645\u062C\u062F\u062F\u0627\u064B \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u06A9\u0646\u06CC\u062F."
    });
    return;
  }
  const rateErr = checkRateLimit("backend_claim", getClientIp(req), 20, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = backendAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
    return;
  }
  try {
    const claimed = await claimBackendAdminPassword(parsed.data.secret);
    if (!claimed.ok) {
      res.status(409).json({ error: claimed.error || "\u0627\u0645\u06A9\u0627\u0646 \u062B\u0628\u062A \u0631\u0645\u0632 \u0627\u0648\u0644\u06CC\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." });
      return;
    }
    const session = issueBackendSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0631\u0645\u0632 \u0627\u0648\u0644\u06CC\u0647 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F."
    });
  }
});
app.post("/api/backend/auth/login", async (req, res) => {
  const rateErr = checkRateLimit("backend_login", getClientIp(req), 30, 1);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = backendAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06CC\u0627 \u062A\u0648\u06A9\u0646 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
    return;
  }
  try {
    const valid = await verifyBackendAdminSecret(parsed.data.secret);
    if (!valid) {
      res.status(401).json({ error: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06CC\u0627 \u062A\u0648\u06A9\u0646 BACKEND_ADMIN_TOKEN \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A." });
      return;
    }
    const session = issueBackendSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648\u0631\u0648\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A \u0628\u06A9\u200C\u0627\u0646\u062F."
    });
  }
});
app.post("/api/backend/migrate", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  try {
    const result = await ensureBackendSchema();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u06CC\u062C\u0627\u062F \u062C\u062F\u0627\u0648\u0644 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633."
    });
  }
});
app.post("/api/backend/test", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  try {
    const status = await probeBackendStatus();
    res.json(status);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "\u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.patch("/api/backend/settings", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  const parsed = backendSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  try {
    const saved = await saveSyncSettings(parsed.data);
    res.json({ ok: true, syncSettings: saved });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "\u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.post(
  "/api/backend/sync/push",
  express.json({ limit: "12mb" }),
  async (req, res) => {
    if (!await requireBackendAdmin(req, res)) return;
    const parsed = backendPushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "\u0633\u0627\u062E\u062A\u0627\u0631 \u062F\u0627\u062F\u0647 \u0627\u0631\u0633\u0627\u0644\u06CC \u0628\u0631\u0627\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    try {
      let totalSaved = 0;
      const savedByCollection = {};
      for (const [col, records] of Object.entries(parsed.data.collections)) {
        if (!isValidCollectionName(col)) continue;
        const count = await upsertRecords(col, records);
        savedByCollection[col] = count;
        totalSaved += count;
      }
      const syncSettings = await saveSyncSettings({
        lastPushedAt: (/* @__PURE__ */ new Date()).toISOString(),
        lastPushCount: totalSaved
      });
      res.json({
        ok: true,
        totalSaved,
        savedByCollection,
        syncSettings,
        message: `${totalSaved} \u0631\u06A9\u0648\u0631\u062F \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0645\u0633\u062A\u0642\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0634\u062F.`
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0628\u0627 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0645\u0633\u062A\u0642\u0644."
      });
    }
  }
);
app.get("/api/backend/sync/pull", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  try {
    const collections = {};
    let total = 0;
    await Promise.all(
      ALLOWED_COLLECTIONS.map(async (col) => {
        const rows = await listCollectionRecords(col, 1e3);
        collections[col] = rows;
        total += rows.length;
      })
    );
    const syncSettings = await saveSyncSettings({
      lastPulledAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    res.json({
      ok: true,
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      total,
      collections,
      syncSettings
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0627\u0632 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0645\u0633\u062A\u0642\u0644."
    });
  }
});
app.delete("/api/backend/records/:collection/:id", async (req, res) => {
  if (!await requireBackendAdmin(req, res)) return;
  const col = String(req.params.collection || "");
  const id = sanitizeDocId(String(req.params.id || ""));
  if (!isValidCollectionName(col) || !id) {
    res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0644\u06A9\u0634\u0646 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0631\u06A9\u0648\u0631\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  try {
    const deleted = await deleteSingleRecord(col, id);
    res.json({ ok: deleted });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "\u062D\u0630\u0641 \u0631\u06A9\u0648\u0631\u062F \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
    });
  }
});
app.get("/api/integrations/status", async (_req, res) => {
  const savedAi = await getSavedAiConfig();
  res.setHeader("Cache-Control", "no-store");
  res.json({
    gemini: Boolean(process.env.GEMINI_API_KEY) || Boolean(savedKeyFor(savedAi, "gemini")),
    openai: Boolean(process.env.OPENAI_API_KEY) || Boolean(savedKeyFor(savedAi, "openai")),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY) || Boolean(savedKeyFor(savedAi, "openrouter")),
    customAi: Boolean(process.env.CUSTOM_AI_API_KEY && process.env.CUSTOM_AI_BASE_URL) || Boolean(
      savedAi && savedAi.provider === "custom" && savedAi.apiKey && savedAi.baseUrl
    ),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    zarinpal: Boolean(process.env.ZARINPAL_MERCHANT_ID),
    kavenegar: Boolean(process.env.KAVENEGAR_API_KEY),
    zarinpalSandbox: process.env.ZARINPAL_SANDBOX !== "false",
    appUrl: process.env.APP_URL || ""
  });
});
app.post("/api/ai/assistant", async (req, res) => {
  const parsed = aiRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    res.status(400).json({ error: firstIssue || "\u0648\u0631\u0648\u062F\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062A\u0646 \u062E\u0648\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." });
    return;
  }
  const {
    mode,
    prompt,
    context,
    provider = "gemini",
    model,
    systemPrompt,
    fallbackToGemini = true
  } = parsed.data;
  const cleanPrompt = prompt.trim();
  if (cleanPrompt.length < 1) {
    res.status(400).json({ error: "\u0644\u0637\u0641\u0627\u064B \u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
    return;
  }
  const serverMaxPromptLength = Math.max(50, Math.min(
    Number.parseInt(process.env.AI_MAX_PROMPT_LENGTH || "1600", 10) || 1600,
    2e3
  ));
  if (cleanPrompt.length > serverMaxPromptLength) {
    res.status(400).json({
      error: `\u0637\u0648\u0644 \u067E\u06CC\u0627\u0645 \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0633\u0631\u0648\u0631 (${serverMaxPromptLength} \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0627\u0633\u062A.`
    });
    return;
  }
  const enforcedDailyLimit = Math.max(1, Math.min(
    Number.parseInt(process.env.AI_DAILY_LIMIT_PER_IP || "20", 10) || 20,
    100
  ));
  const enforcedCooldownSec = Math.max(2, Math.min(
    Number.parseInt(process.env.AI_REQUEST_COOLDOWN_SEC || "4", 10) || 4,
    300
  ));
  const rateErr = checkRateLimit("ai_assistant", getClientIp(req), enforcedDailyLimit, enforcedCooldownSec);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const resolvedSystemPrompt = systemPrompt?.trim() || DEFAULT_PROMPTS[mode];
  const inputText = context ? `\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0632\u0645\u06CC\u0646\u0647:
${context}

\u062F\u0631\u062E\u0648\u0627\u0633\u062A:
${prompt}` : prompt;
  const expectJson = mode === "seo_meta";
  const savedAi = await getSavedAiConfig();
  const runProvider = async (target) => {
    const savedKey = savedKeyFor(savedAi, target);
    const savedModel = savedAi && savedAi.provider === target ? savedAi.model : "";
    const effectiveModel = model || savedModel || "";
    if (target === "gemini") {
      const key2 = savedKey || process.env.GEMINI_API_KEY || "";
      if (!key2) {
        throw Object.assign(
          new Error("\u06A9\u0644\u06CC\u062F Gemini \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u0644\u06CC\u062F GEMINI_API_KEY \u0631\u0627 \u062F\u0631 \u0633\u0631\u0648\u0631 \u06CC\u0627 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F."),
          { status: 503 }
        );
      }
      return callGemini(effectiveModel || void 0, resolvedSystemPrompt, inputText, expectJson, key2);
    }
    if (target === "openai") {
      const key2 = savedKey || process.env.OPENAI_API_KEY;
      if (!key2) throw Object.assign(new Error("\u0645\u062A\u063A\u06CC\u0631 OPENAI_API_KEY \u062F\u0631 \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."), { status: 503 });
      return callOpenAiCompatible(
        "https://api.openai.com/v1",
        key2,
        effectiveModel || "gpt-4o-mini",
        resolvedSystemPrompt,
        inputText,
        expectJson
      );
    }
    if (target === "openrouter") {
      const key2 = savedKey || process.env.OPENROUTER_API_KEY;
      if (!key2) throw Object.assign(new Error("\u0645\u062A\u063A\u06CC\u0631 OPENROUTER_API_KEY \u062F\u0631 \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."), { status: 503 });
      return callOpenAiCompatible(
        "https://openrouter.ai/api/v1",
        key2,
        effectiveModel || "google/gemini-2.5-flash",
        resolvedSystemPrompt,
        inputText,
        expectJson
      );
    }
    const key = savedKey || process.env.CUSTOM_AI_API_KEY;
    const baseUrl = (savedAi?.provider === "custom" ? savedAi.baseUrl : "") || process.env.CUSTOM_AI_BASE_URL || "";
    if (!key || !baseUrl) {
      throw Object.assign(new Error("\u06A9\u0644\u06CC\u062F \u0648 \u0622\u062F\u0631\u0633 API \u0633\u0641\u0627\u0631\u0634\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F. \u0622\u0646\u200C\u0647\u0627 \u0631\u0627 \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 (\u0628\u062E\u0634 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC) \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F."), { status: 503 });
    }
    return callOpenAiCompatible(
      baseUrl,
      key,
      effectiveModel || "gpt-4o-mini",
      resolvedSystemPrompt,
      inputText,
      expectJson
    );
  };
  try {
    let text = "";
    let usedProvider = provider;
    try {
      text = await runProvider(provider);
    } catch (primaryErr) {
      if (provider !== "gemini" && fallbackToGemini && (process.env.GEMINI_API_KEY || savedKeyFor(savedAi, "gemini"))) {
        text = await runProvider("gemini");
        usedProvider = "gemini (fallback)";
      } else {
        throw primaryErr;
      }
    }
    if (expectJson) {
      const cleaned = (text || "{}").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      let parsedJson = {};
      try {
        parsedJson = JSON.parse(cleaned);
      } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
          parsedJson = JSON.parse(match[0]);
        } else {
          throw new Error("\u067E\u0627\u0633\u062E \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0642\u0627\u0644\u0628 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u062F\u0627\u0634\u062A. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
        }
      }
      res.json({ mode, provider: usedProvider, result: parsedJson, text: cleaned });
      return;
    }
    res.json({ mode, provider: usedProvider, text });
  } catch (err) {
    const status = err?.status;
    const message = extractUpstreamErrorMessage(err);
    console.error("[AI assistant error]", status || "", message);
    res.status(status === 503 ? 503 : 502).json({ error: message });
  }
});
function extractDigikalaProductId(rawInput) {
  const trimmed = rawInput.trim();
  if (/^\d{4,12}$/.test(trimmed)) return trimmed;
  const directCode = trimmed.match(/^dkp-(\d{4,12})$/i);
  if (directCode) return directCode[1];
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = /* @__PURE__ */ new Set(["digikala.com", "www.digikala.com", "m.digikala.com"]);
    if (!allowedHosts.has(host)) return null;
    const pathMatch = parsed.pathname.match(/\/dkp-(\d{4,12})(?:\/|$)/i) || parsed.pathname.match(/\/product\/(\d{4,12})(?:\/|$)/i);
    return pathMatch ? pathMatch[1] : null;
  } catch {
    return null;
  }
}
function stripHtmlTags(raw) {
  return raw.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
function pickSafeDigikalaImageUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith("digikala.com") || host.endsWith("dkstatics-public.digikala.com") || host.endsWith("digikala.ir")) {
      return parsed.toString().slice(0, 1e3);
    }
    return "";
  } catch {
    return "";
  }
}
function extractImageUrlFromObj(obj) {
  if (!obj || typeof obj !== "object") return "";
  const record = obj;
  if (Array.isArray(record.url) && typeof record.url[0] === "string") {
    return pickSafeDigikalaImageUrl(record.url[0]);
  }
  return pickSafeDigikalaImageUrl(record.url);
}
app.post("/api/vendors/import-digikala", async (req, res) => {
  const rateErr = checkRateLimit("digikala_import", getClientIp(req), 40, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = digikalaImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "\u0644\u06CC\u0646\u06A9 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  const productId = extractDigikalaProductId(parsed.data.url);
  if (!productId) {
    res.status(400).json({
      error: "\u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0645\u062D\u0635\u0648\u0644 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F (\u0645\u062B\u0627\u0644: https://www.digikala.com/product/dkp-12345678/... \u06CC\u0627 dkp-12345678)."
    });
    return;
  }
  const endpoints = [
    `https://api.digikala.com/v2/product/${productId}/`,
    `https://api.digikala.com/v1/product/${productId}/`
  ];
  let productPayload = null;
  let lastStatus = 0;
  for (const endpoint of endpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(1e4),
        headers: {
          Accept: "application/json",
          "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.5",
          "User-Agent": "Mozilla/5.0 (compatible; BazarAraImporter/1.0)"
        }
      });
      lastStatus = resp.status;
      if (!resp.ok) continue;
      const text = await resp.text();
      if (text.length > 25e5) continue;
      const json = JSON.parse(text);
      if (json?.data?.product && typeof json.data.product === "object") {
        productPayload = json.data.product;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!productPayload) {
    res.status(lastStatus === 404 ? 404 : 502).json({
      error: lastStatus === 404 ? `\u0645\u062D\u0635\u0648\u0644\u06CC \u0628\u0627 \u0634\u0646\u0627\u0633\u0647 dkp-${productId} \u062F\u0631 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.` : "\u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0632 \u0633\u0631\u0648\u0631 \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u0645\u0648\u0642\u062A\u0627\u064B \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F. \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A IP \u0633\u0631\u0648\u0631 \u0645\u062D\u062F\u0648\u062F \u0634\u062F\u0647 \u0628\u0627\u0634\u062F \u06CC\u0627 \u0628\u0639\u062F\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F."
    });
    return;
  }
  const title = stripHtmlTags(String(productPayload.title_fa || productPayload.title_en || "")).slice(0, 200);
  if (title.length < 2) {
    res.status(502).json({ error: "\u0639\u0646\u0648\u0627\u0646 \u0645\u062D\u0635\u0648\u0644 \u062F\u0631 \u067E\u0627\u0633\u062E \u062F\u06CC\u062C\u06CC\u06A9\u0627\u0644\u0627 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
    return;
  }
  const brandObj = productPayload.brand;
  const brand = stripHtmlTags(String(brandObj?.title_fa || brandObj?.title_en || "")).slice(0, 80);
  const catObj = productPayload.category;
  const category = stripHtmlTags(String(catObj?.title_fa || "")).slice(0, 80);
  const defaultVariant = productPayload.default_variant;
  const variants = Array.isArray(productPayload.variants) ? productPayload.variants : [];
  const priceObj = defaultVariant?.price || variants[0]?.price;
  const sellingRial = Number(priceObj?.selling_price || 0);
  const rrpRial = Number(priceObj?.rrp_price || 0);
  const priceToman = Number.isFinite(sellingRial) && sellingRial > 0 ? Math.round(sellingRial / 10) : 0;
  const compareAtToman = Number.isFinite(rrpRial) && rrpRial > sellingRial ? Math.round(rrpRial / 10) : 0;
  const imagesObj = productPayload.images;
  const mainImage = extractImageUrlFromObj(imagesObj?.main);
  const rawList = Array.isArray(imagesObj?.list) ? imagesObj.list : [];
  const galleryUrls = [];
  for (const item of rawList) {
    const safeUrl = extractImageUrlFromObj(item);
    if (safeUrl && safeUrl !== mainImage && !galleryUrls.includes(safeUrl)) {
      galleryUrls.push(safeUrl);
    }
    if (galleryUrls.length >= 4) break;
  }
  const colors = [];
  const seenColor = /* @__PURE__ */ new Set();
  const rawColors = Array.isArray(productPayload.colors) ? productPayload.colors : variants.map((v) => v.color).filter(Boolean);
  for (const c of rawColors) {
    const name = stripHtmlTags(String(c?.title || "")).slice(0, 40);
    const hexRaw = String(c?.hex_code || "").trim();
    const hex = /^#[0-9a-fA-F]{6}$/.test(hexRaw) ? hexRaw.toUpperCase() : "#1F2937";
    if (name && !seenColor.has(name)) {
      seenColor.add(name);
      colors.push({ name, hex });
    }
    if (colors.length >= 12) break;
  }
  const specs = [];
  const rawSpecs = Array.isArray(productPayload.specifications) ? productPayload.specifications : [];
  for (const group of rawSpecs) {
    const attrs = Array.isArray(group?.attributes) ? group.attributes : [];
    for (const attr of attrs) {
      const sTitle = stripHtmlTags(String(attr?.title || "")).slice(0, 60);
      const sVal = Array.isArray(attr?.values) ? stripHtmlTags(attr.values.map((v) => String(v || "")).join("\u060C ")).slice(0, 140) : stripHtmlTags(String(attr?.values || "")).slice(0, 140);
      if (sTitle && sVal) {
        specs.push({ title: sTitle, value: sVal });
      }
      if (specs.length >= 16) break;
    }
    if (specs.length >= 16) break;
  }
  const reviewObj = productPayload.review;
  const expertObj = productPayload.expert_reviews;
  const specSummary = specs.slice(0, 6).map((s) => `${s.title}: ${s.value}`).join("\n");
  const rawDesc = String(reviewObj?.description || expertObj?.description || "");
  const description = stripHtmlTags(rawDesc || specSummary || `${title}${brand ? ` \u0628\u0631\u0646\u062F ${brand}` : ""}`).slice(0, 3800);
  const ratingObj = productPayload.rating;
  const rawRate = Number(ratingObj?.rate || 0);
  const rating = Number.isFinite(rawRate) && rawRate > 0 ? Math.min(5, Math.max(1, Number((rawRate > 5 ? rawRate / 20 : rawRate).toFixed(1)))) : 4.7;
  const statusStr = String(productPayload.status || "").toLowerCase();
  const availabilityLabel = statusStr === "marketable" ? "in_stock" : statusStr === "coming_soon" ? "coming_soon" : "out_of_stock";
  res.json({
    ok: true,
    product: {
      productId,
      sourceUrl: `https://www.digikala.com/product/dkp-${productId}/`,
      title,
      brand,
      category,
      price: priceToman,
      compareAtPrice: compareAtToman,
      description,
      imageUrl: mainImage || galleryUrls[0] || "",
      galleryUrls,
      colors,
      specs,
      stock: availabilityLabel === "in_stock" ? 10 : 0,
      rating,
      availabilityLabel
    }
  });
});
app.post("/api/ai/test", async (req, res) => {
  const rateErr = checkRateLimit("ai_test", getClientIp(req), 15, 3);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = aiTestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062A\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  if (!await requireBackendAdmin(req, res)) return;
  const { provider, model } = parsed.data;
  const savedAi = await getSavedAiConfig();
  const savedKey = savedKeyFor(savedAi, provider);
  const savedModel = savedAi && savedAi.provider === provider ? savedAi.model : "";
  const effectiveModel = model || savedModel || "";
  try {
    let text = "";
    if (provider === "gemini") {
      const key = savedKey || process.env.GEMINI_API_KEY || "";
      if (!key) {
        res.status(503).json({ error: "\u06A9\u0644\u06CC\u062F Gemini \u062F\u0631 \u0633\u0631\u0648\u0631 \u06CC\u0627 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        return;
      }
      text = await callGemini(effectiveModel || void 0, "\u0641\u0642\u0637 \u0628\u0646\u0648\u06CC\u0633: \u0645\u062A\u0635\u0644 \u0634\u062F.", "\u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644", false, key);
    } else if (provider === "openai") {
      const key = savedKey || process.env.OPENAI_API_KEY;
      if (!key) {
        res.status(503).json({ error: "\u0645\u062A\u063A\u06CC\u0631 OPENAI_API_KEY \u062F\u0631 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        return;
      }
      text = await callOpenAiCompatible("https://api.openai.com/v1", key, effectiveModel || "gpt-4o-mini", "\u0641\u0642\u0637 \u0628\u0646\u0648\u06CC\u0633: \u0645\u062A\u0635\u0644 \u0634\u062F.", "\u062A\u0633\u062A", false);
    } else if (provider === "openrouter") {
      const key = savedKey || process.env.OPENROUTER_API_KEY;
      if (!key) {
        res.status(503).json({ error: "\u0645\u062A\u063A\u06CC\u0631 OPENROUTER_API_KEY \u062F\u0631 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        return;
      }
      text = await callOpenAiCompatible("https://openrouter.ai/api/v1", key, effectiveModel || "google/gemini-2.5-flash", "\u0641\u0642\u0637 \u0628\u0646\u0648\u06CC\u0633: \u0645\u062A\u0635\u0644 \u0634\u062F.", "\u062A\u0633\u062A", false);
    } else {
      const key = savedKey || process.env.CUSTOM_AI_API_KEY;
      const base = (savedAi?.provider === "custom" ? savedAi.baseUrl : "") || process.env.CUSTOM_AI_BASE_URL || "";
      if (!key || !base) {
        res.status(503).json({ error: "\u06A9\u0644\u06CC\u062F \u0648 \u0622\u062F\u0631\u0633 API \u0633\u0641\u0627\u0631\u0634\u06CC \u062F\u0631 \u0633\u0631\u0648\u0631 \u06CC\u0627 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F." });
        return;
      }
      text = await callOpenAiCompatible(base, key, effectiveModel || "gpt-4o-mini", "\u0641\u0642\u0637 \u0628\u0646\u0648\u06CC\u0633: \u0645\u062A\u0635\u0644 \u0634\u062F.", "\u062A\u0633\u062A", false);
    }
    res.json({ ok: true, message: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 ${provider} \u0645\u0648\u0641\u0642 \u0628\u0648\u062F. \u067E\u0627\u0633\u062E: ${text.slice(0, 60)}` });
  } catch (err) {
    const message = extractUpstreamErrorMessage(err);
    console.error("[AI test error]", message);
    res.status(502).json({ error: message });
  }
});
app.post("/api/integrations/telegram/send", async (req, res) => {
  const rateErr = checkRateLimit("telegram_send", getClientIp(req), 30, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = telegramSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u06CC\u0627\u0645 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(503).json({
      configured: false,
      error: "\u0645\u062A\u063A\u06CC\u0631 TELEGRAM_BOT_TOKEN \u0647\u0646\u0648\u0632 \u062F\u0631 \u0633\u0631\u0648\u0631 (Settings > Secrets \u06CC\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0627\u0633\u062A) \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
    });
    return;
  }
  try {
    const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
    const tgRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: parsed.data.chatId,
        text: parsed.data.message,
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(12e3)
    });
    const data = await tgRes.json();
    if (!tgRes.ok || !data.ok) {
      res.status(502).json({ error: data.description || "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u062A\u0648\u0633\u0637 API \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F." });
      return;
    }
    res.json({ ok: true, message: "\u067E\u06CC\u0627\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." });
  } catch {
    res.status(502).json({ error: "\u0639\u062F\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0633\u0631\u0648\u0631\u0647\u0627\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645. \u0627\u062A\u0635\u0627\u0644 \u0634\u0628\u06A9\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." });
  }
});
app.post("/api/integrations/payment/initiate", async (req, res) => {
  const rateErr = checkRateLimit("payment_init", getClientIp(req), 40, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = paymentInitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u0631\u062F\u0627\u062E\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  const merchantId = process.env.ZARINPAL_MERCHANT_ID;
  if (!merchantId) {
    res.status(503).json({
      configured: false,
      error: "\u0645\u062A\u063A\u06CC\u0631 ZARINPAL_MERCHANT_ID \u0647\u0646\u0648\u0632 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0633\u0641\u0627\u0631\u0634 \u0628\u0627 \u0648\u0636\u0639\u06CC\u062A \xAB\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0631\u062F\u0627\u062E\u062A\xBB \u062B\u0628\u062A \u0634\u062F \u062A\u0627 \u067E\u0633 \u0627\u0632 \u0627\u0641\u0632\u0648\u062F\u0646 \u0645\u0631\u0686\u0646\u062A \u06A9\u062F\u060C \u0627\u062A\u0635\u0627\u0644 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0627\u0646\u06A9\u06CC \u0641\u0639\u0627\u0644 \u0634\u0648\u062F."
    });
    return;
  }
  try {
    const configuredOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : `${req.protocol}://${req.get("host")}`;
    const callbackOrigin = new URL(parsed.data.callbackUrl).origin;
    if (callbackOrigin !== configuredOrigin) {
      res.status(400).json({ error: "\u0622\u062F\u0631\u0633 \u0628\u0627\u0632\u06AF\u0634\u062A \u067E\u0631\u062F\u0627\u062E\u062A \u0628\u0627\u06CC\u062F \u0631\u0648\u06CC \u062F\u0627\u0645\u0646\u0647 \u0627\u0635\u0644\u06CC \u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627 \u0628\u0627\u0634\u062F." });
      return;
    }
  } catch {
    res.status(400).json({ error: "\u0622\u062F\u0631\u0633 \u0628\u0627\u0632\u06AF\u0634\u062A \u067E\u0631\u062F\u0627\u062E\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
    return;
  }
  const isSandbox = (process.env.ZARINPAL_SANDBOX || "true").trim().toLowerCase() !== "false";
  const endpoint = isSandbox ? "https://sandbox.zarinpal.com/pg/v4/payment/request.json" : "https://payment.zarinpal.com/pg/v4/payment/request.json";
  const startPayBase = isSandbox ? "https://sandbox.zarinpal.com/pg/StartPay/" : "https://payment.zarinpal.com/pg/StartPay/";
  try {
    const zpRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: parsed.data.amount * 10,
        description: `${parsed.data.description} (${parsed.data.orderId})`,
        callback_url: parsed.data.callbackUrl,
        metadata: parsed.data.mobile ? { mobile: parsed.data.mobile } : void 0
      }),
      signal: AbortSignal.timeout(12e3)
    });
    const result = await zpRes.json();
    if (result.data?.code === 100 && result.data.authority) {
      res.json({
        ok: true,
        authority: result.data.authority,
        paymentUrl: `${startPayBase}${encodeURIComponent(result.data.authority)}`
      });
      return;
    }
    res.status(502).json({ error: result.errors?.message || "\u062F\u0631\u06AF\u0627\u0647 \u067E\u0631\u062F\u0627\u062E\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0631\u062F \u06A9\u0631\u062F." });
  } catch {
    res.status(502).json({ error: "\u0639\u062F\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062F\u0631\u06AF\u0627\u0647 \u067E\u0631\u062F\u0627\u062E\u062A \u0632\u0631\u06CC\u0646\u200C\u067E\u0627\u0644." });
  }
});
app.post("/api/integrations/sms/send", async (req, res) => {
  const rateErr = checkRateLimit("sms_send", getClientIp(req), 20, 3);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = smsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u06CC\u0627\u0645\u06A9 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  const apiKey = process.env.KAVENEGAR_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      configured: false,
      error: "\u0645\u062A\u063A\u06CC\u0631 KAVENEGAR_API_KEY \u0647\u0646\u0648\u0632 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u0631 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
    });
    return;
  }
  try {
    const params = new URLSearchParams({
      receptor: parsed.data.receptor,
      message: parsed.data.message
    });
    if (parsed.data.sender) {
      params.set("sender", parsed.data.sender);
    }
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/sms/send.json`;
    const smsRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(12e3)
    });
    const data = await smsRes.json();
    if (!smsRes.ok || data.return?.status !== 200) {
      res.status(502).json({ error: data.return?.message || "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645\u06A9 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F." });
      return;
    }
    res.json({ ok: true, message: "\u067E\u06CC\u0627\u0645\u06A9 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0631\u0633\u0627\u0644 \u0634\u062F." });
  } catch {
    res.status(502).json({ error: "\u0639\u062F\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u067E\u06CC\u0627\u0645\u06A9 \u06A9\u0627\u0648\u0647\u200C\u0646\u06AF\u0627\u0631." });
  }
});
function liveProductPricing(product, settings) {
  const campaigns = Array.isArray(settings.campaigns) ? settings.campaigns : [];
  return getProductPricing(product, campaigns);
}
function getRequestOrigin(req) {
  try {
    const configured = (process.env.APP_URL || "").trim();
    if (configured) return new URL(configured).origin;
    return `${req.protocol}://${req.get("host")}`.replace(/\/$/, "");
  } catch {
    return "";
  }
}
function escapeXml(value) {
  return String(value ?? "").replace(/[<>&'\"]/g, (char) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;"
  })[char] || char);
}
function plainText(value, limit = 300) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}
async function loadLiveSeoCatalog() {
  try {
    const payload = await getPublicBootstrapPayload();
    const categories = /* @__PURE__ */ new Set();
    const products = [];
    for (const raw of payload.products || []) {
      const p = raw;
      if (typeof p.category === "string" && p.category.trim()) categories.add(p.category.trim());
      if (typeof p.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(p.id)) {
        products.push({
          id: p.id,
          title: typeof p.title === "string" ? p.title : void 0,
          slug: typeof p.slug === "string" ? p.slug : void 0,
          category: typeof p.category === "string" ? p.category : void 0,
          brand: typeof p.brand === "string" ? p.brand : void 0,
          storeName: typeof p.storeName === "string" ? p.storeName : void 0,
          price: Number.isFinite(Number(p.price)) ? Number(p.price) : void 0,
          compareAtPrice: Number.isFinite(Number(p.compareAtPrice)) ? Number(p.compareAtPrice) : void 0,
          storeId: typeof p.storeId === "string" ? p.storeId : void 0,
          description: typeof p.description === "string" ? p.description : void 0,
          imageUrl: typeof p.imageUrl === "string" ? p.imageUrl : void 0,
          stock: Number.isFinite(Number(p.stock)) ? Number(p.stock) : void 0,
          availabilityLabel: typeof p.availabilityLabel === "string" ? p.availabilityLabel : void 0,
          updatedAt: p.updatedAt,
          status: typeof p.status === "string" ? p.status : void 0
        });
      }
    }
    const stores = (payload.stores || []).map((raw) => {
      const store = raw;
      return {
        id: typeof store.id === "string" ? store.id : void 0,
        name: typeof store.name === "string" ? store.name : void 0,
        slug: typeof store.slug === "string" ? store.slug : void 0,
        city: typeof store.city === "string" ? store.city : void 0,
        category: typeof store.category === "string" ? store.category : void 0
      };
    });
    return {
      categories: Array.from(categories).sort((a, b) => a.localeCompare(b, "fa")),
      products: products.slice(0, 500),
      stores: stores.slice(0, 200),
      settings: payload.siteSettings || {}
    };
  } catch {
    return { categories: [], products: [], stores: [], settings: {} };
  }
}
var liveSeoCatalogCache = null;
var liveSeoCatalogPending = null;
async function readLiveSeoCatalog() {
  const now = Date.now();
  if (liveSeoCatalogCache && liveSeoCatalogCache.expiresAt > now) return liveSeoCatalogCache.value;
  if (!liveSeoCatalogPending) {
    liveSeoCatalogPending = loadLiveSeoCatalog().then((value) => {
      liveSeoCatalogCache = { value, expiresAt: Date.now() + 3e4 };
      return value;
    }).finally(() => {
      liveSeoCatalogPending = null;
    });
  }
  return liveSeoCatalogPending;
}
function buildLlmsContent(origin, full, live) {
  const safeOrigin = origin || "";
  const abs = (p) => safeOrigin ? `${safeOrigin}${p}` : p;
  const siteName = plainText(live.settings.siteName || "\u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627", 80);
  const tagline = plainText(live.settings.siteTagline || "\u0628\u0627\u0632\u0627\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \u0641\u0627\u0631\u0633\u06CC", 180);
  const freeShip = Number(live.settings.freeShippingThreshold ?? 15e5);
  const freeShipText = freeShip > 0 ? `\u0627\u0631\u0633\u0627\u0644 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0628\u0631\u0627\u06CC \u0633\u0641\u0627\u0631\u0634\u200C\u0647\u0627\u06CC \u0628\u0627\u0644\u0627\u06CC ${freeShip.toLocaleString("fa-IR")} \u062A\u0648\u0645\u0627\u0646.` : "\u0647\u0632\u06CC\u0646\u0647 \u0627\u0631\u0633\u0627\u0644 \u062F\u0631 \u0645\u0631\u062D\u0644\u0647 \u062A\u0633\u0648\u06CC\u0647 \u062D\u0633\u0627\u0628 \u0645\u062D\u0627\u0633\u0628\u0647 \u0648 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
  const catLines = live.categories.map(
    (cat) => `- [${cat}](${abs(`/?category=${encodeURIComponent(cat)}`)})`
  );
  const productLines = live.products.slice(0, full ? 200 : 30).map((product) => {
    const title = plainText(product.title || product.id, 120);
    const currentPrice = product.price !== void 0 ? liveProductPricing(product, live.settings).finalPrice : void 0;
    const details = [product.brand, product.category, currentPrice ? `${currentPrice.toLocaleString("fa-IR")} \u062A\u0648\u0645\u0627\u0646` : void 0].filter(Boolean).map((item) => plainText(item, 80)).join(" \xB7 ");
    return `- [${title}](${abs(`/?product=${encodeURIComponent(product.id)}`)})${details ? `: ${details}` : ""}`;
  });
  const storeLines = live.stores.slice(0, full ? 100 : 20).map((store) => {
    const name = plainText(store.name || store.id || "", 80);
    const city = store.city ? ` (${plainText(store.city, 40)})` : "";
    return name ? `- [${name}](${abs("/stores")})${city}` : "";
  }).filter(Boolean);
  const summary = [
    `# ${siteName} (BazarAra)`,
    "",
    `> ${tagline}. \u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627 \u06CC\u06A9 \u0628\u0627\u0632\u0627\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \u0641\u0627\u0631\u0633\u06CC \u0628\u0627 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0645\u0639\u062A\u0628\u0631\u060C \u0645\u0642\u0627\u06CC\u0633\u0647 \u0642\u06CC\u0645\u062A \u0648 \u0645\u0634\u062E\u0635\u0627\u062A\u060C \u067E\u0631\u062F\u0627\u062E\u062A \u0648 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0633\u0641\u0627\u0631\u0634 \u0648 \u062F\u0633\u062A\u06CC\u0627\u0631 \u062E\u0631\u06CC\u062F \u0647\u0648\u0634\u0645\u0646\u062F \u0627\u0633\u062A.`,
    "",
    "## Main Pages",
    `- [\u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC \u0648 \u06A9\u0627\u062A\u0627\u0644\u0648\u06AF \u0645\u062D\u0635\u0648\u0644\u0627\u062A](${abs("/")}): \u0645\u0631\u0648\u0631 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647\u060C \u062C\u0633\u062A\u062C\u0648 \u0648 \u0641\u06CC\u0644\u062A\u0631 \u067E\u06CC\u0634\u0631\u0641\u062A\u0647`,
    `- [\u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644](${abs("/stores")}): \u0641\u0647\u0631\u0633\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u062A\u0627\u06CC\u06CC\u062F\u0634\u062F\u0647 \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u0647\u0631 \u063A\u0631\u0641\u0647`,
    `- [\u062B\u0628\u062A\u200C\u0646\u0627\u0645 \u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u0627\u0646](${abs("/sell")}): \u0631\u0627\u0647\u0646\u0645\u0627 \u0648 \u0641\u0631\u0645 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0647\u0645\u06A9\u0627\u0631\u06CC \u0628\u0631\u0627\u06CC \u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u0627\u0646`,
    `- [\u062F\u0633\u062A\u06CC\u0627\u0631 \u062E\u0631\u06CC\u062F \u0647\u0648\u0634\u0645\u0646\u062F](${abs("/ai")}): \u0645\u0634\u0627\u0648\u0631\u0647 \u062E\u0631\u06CC\u062F \u0648 \u0645\u0642\u0627\u06CC\u0633\u0647 \u06A9\u0627\u0644\u0627\u0647\u0627 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0628\u0648\u062F\u062C\u0647 \u0648 \u0646\u06CC\u0627\u0632`,
    `- [\u0646\u0642\u0634\u0647 \u0633\u0627\u06CC\u062A XML](${abs("/sitemap.xml")}): \u0641\u0647\u0631\u0633\u062A \u0631\u0633\u0645\u06CC \u0635\u0641\u062D\u0627\u062A \u0639\u0645\u0648\u0645\u06CC \u0628\u0631\u0627\u06CC \u0645\u0648\u062A\u0648\u0631\u0647\u0627\u06CC \u062C\u0633\u062A\u062C\u0648`,
    `- [\u0646\u0633\u062E\u0647 \u06A9\u0627\u0645\u0644 \u0631\u0627\u0647\u0646\u0645\u0627](${abs("/llms-full.txt")}): \u0641\u0647\u0631\u0633\u062A \u06AF\u0633\u062A\u0631\u062F\u0647\u200C\u062A\u0631 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0648 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627`,
    "",
    "## Shipping, Returns & Public Policies",
    `- \u0627\u0631\u0633\u0627\u0644 \u0648 \u062A\u062D\u0648\u06CC\u0644: ${freeShipText} \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u0633\u0631\u0627\u0633\u0631 \u0627\u06CC\u0631\u0627\u0646 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.`,
    "- \u0628\u0627\u0632\u06AF\u0634\u062A \u06A9\u0627\u0644\u0627 \u0648 \u0627\u0635\u0627\u0644\u062A: \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0644\u0627\u060C \u0634\u0631\u0627\u06CC\u0637 \u0627\u0635\u0627\u0644\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0633\u0641\u0627\u0631\u0634 \u0628\u0631 \u0627\u0633\u0627\u0633 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0647\u0631 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0648 \u067E\u0644\u062A\u0641\u0631\u0645 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.",
    "- \u062D\u0631\u06CC\u0645 \u062E\u0635\u0648\u0635\u06CC \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC: \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u06CC\u060C \u0633\u0641\u0627\u0631\u0634\u200C\u0647\u0627\u06CC \u062E\u0635\u0648\u0635\u06CC \u0648 \u067E\u0646\u0644\u200C\u0647\u0627\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC \u0639\u0645\u0648\u0645\u06CC \u0646\u06CC\u0633\u062A\u0646\u062F.",
    "",
    "## Categories",
    ...catLines.length ? catLines : [`- [\u0645\u0634\u0627\u0647\u062F\u0647 \u0647\u0645\u0647 \u0645\u062D\u0635\u0648\u0644\u0627\u062A](${abs("/")})`],
    "",
    "## Published Products",
    ...productLines.length ? productLines : [`- [\u0645\u0634\u0627\u0647\u062F\u0647 \u06A9\u0627\u062A\u0627\u0644\u0648\u06AF \u0632\u0646\u062F\u0647 \u0645\u062D\u0635\u0648\u0644\u0627\u062A](${abs("/")})`],
    ""
  ].join("\n");
  if (!full) return summary;
  return [
    summary,
    "## Active Stores",
    ...storeLines.length ? storeLines : [`- [\u0645\u0634\u0627\u0647\u062F\u0647 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644](${abs("/stores")})`],
    "",
    "## Content Accuracy",
    "- \u0642\u06CC\u0645\u062A\u060C \u0645\u0648\u062C\u0648\u062F\u06CC\u060C \u062A\u062E\u0641\u06CC\u0641 \u0648 \u0648\u0636\u0639\u06CC\u062A \u0627\u0631\u0633\u0627\u0644 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062F\u0631 \u0647\u0631 \u0644\u062D\u0638\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0646\u0646\u062F\u061B \u067E\u06CC\u0634 \u0627\u0632 \u062E\u0631\u06CC\u062F\u060C \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0635\u0641\u062D\u0647\u0654 \u0645\u062D\u0635\u0648\u0644 \u0648 \u0633\u0628\u062F \u062E\u0631\u06CC\u062F \u0645\u0644\u0627\u06A9 \u0627\u0633\u062A.",
    "- \u0627\u0645\u062A\u06CC\u0627\u0632\u0647\u0627\u060C \u0641\u0631\u0648\u0634 \u0648 \u062A\u0636\u0645\u06CC\u0646\u200C\u0647\u0627\u06CC \u062A\u062C\u0627\u0631\u06CC \u0641\u0642\u0637 \u0628\u0631 \u0627\u0633\u0627\u0633 \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0645\u0639\u062A\u0628\u0631 \u0648 \u0642\u0627\u0628\u0644\u200C\u0631\u0627\u0633\u062A\u06CC\u200C\u0622\u0632\u0645\u0627\u06CC\u06CC \u0645\u0646\u062A\u0634\u0631 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.",
    ""
  ].join("\n");
}
app.get("/robots.txt", (req, res) => {
  const origin = getRequestOrigin(req);
  const aiBots = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "Google-Extended", "PerplexityBot", "ClaudeBot", "Applebot-Extended", "Bingbot"];
  const aiRules = aiBots.map((bot) => `User-agent: ${bot}
Allow: /
Disallow: /api/
Disallow: /sistanwolf
Disallow: /frooshandeghan
Disallow: /orders`).join("\n\n");
  res.type("text/plain; charset=utf-8");
  res.send(`User-agent: *
Allow: /
Disallow: /api/
Disallow: /sistanwolf
Disallow: /frooshandeghan
Disallow: /orders

${aiRules}

${origin ? `Sitemap: ${origin}/sitemap.xml
` : ""}`);
});
app.get("/llms.txt", async (req, res) => {
  const live = await readLiveSeoCatalog();
  res.type("text/plain; charset=utf-8");
  res.send(buildLlmsContent(getRequestOrigin(req), false, live));
});
app.get("/llms-full.txt", async (req, res) => {
  const live = await readLiveSeoCatalog();
  res.type("text/plain; charset=utf-8");
  res.send(buildLlmsContent(getRequestOrigin(req), true, live));
});
function seoLastModified(value, fallback) {
  let date = null;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) date = parsed;
  } else if (value && typeof value === "object") {
    const candidate = value;
    try {
      if (typeof candidate.toDate === "function") date = candidate.toDate();
      else if (typeof candidate.seconds === "number") date = new Date(candidate.seconds * 1e3);
      else if (typeof candidate._seconds === "number") date = new Date(candidate._seconds * 1e3);
    } catch {
      date = null;
    }
  }
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : fallback;
}
app.get("/sitemap.xml", async (req, res) => {
  const origin = getRequestOrigin(req);
  if (!origin) {
    res.status(503).type("text/plain").send("Set APP_URL to the canonical public website URL before publishing the sitemap.");
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const live = await readLiveSeoCatalog();
  const categoryEntries = live.categories.map(
    (category) => `  <url><loc>${escapeXml(`${origin}/?category=${encodeURIComponent(category)}`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>0.75</priority></url>`
  ).join("\n");
  const productEntries = live.products.map((product) => {
    const lastmod = seoLastModified(product.updatedAt, now);
    return `  <url><loc>${escapeXml(`${origin}/?product=${encodeURIComponent(product.id)}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`;
  }).join("\n");
  res.type("application/xml; charset=utf-8");
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${escapeXml(`${origin}/`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>${escapeXml(`${origin}/stores`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>${escapeXml(`${origin}/sell`)}</loc><lastmod>${now}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>
  <url><loc>${escapeXml(`${origin}/ai`)}</loc><lastmod>${now}</lastmod><changefreq>weekly</changefreq><priority>0.5</priority></url>
${categoryEntries}${categoryEntries ? "\n" : ""}${productEntries}
</urlset>`);
});
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "\u0645\u0633\u06CC\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 API \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
});
app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError && "status" in err && err.status === 400) {
    res.status(400).json({ error: "\u0642\u0627\u0644\u0628 \u062F\u0631\u062E\u0648\u0627\u0633\u062A JSON \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    return;
  }
  console.error("Unhandled server error:", err instanceof Error ? err.message : String(err));
  if (res.headersSent) return;
  res.status(500).json({ error: "\u062E\u0637\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0633\u0631\u0648\u0631. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." });
});
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char] || char);
}
function escapeHtmlAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}
function upsertHtmlMeta(html, attr, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<meta(?=[^>]*\\b${attr}\\s*=\\s*[\\"']${escapedKey}[\\"'])[^>]*>`, "i");
  const tag = `<meta ${attr}="${escapeHtmlAttribute(key)}" content="${escapeHtmlAttribute(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace("</head>", `    ${tag}
  </head>`);
}
function buildServerJsonLd(origin, siteName, description, product, canonical, campaigns = []) {
  const graph = [
    { "@type": "Organization", "@id": `${origin}/#organization`, name: siteName, url: `${origin}/`, description, areaServed: "IR" },
    { "@type": "WebSite", "@id": `${origin}/#website`, name: siteName, url: `${origin}/`, inLanguage: "fa-IR", publisher: { "@id": `${origin}/#organization` }, potentialAction: { "@type": "SearchAction", target: `${origin}/?q={search_term_string}`, "query-input": "required name=search_term_string" } }
  ];
  if (product && canonical) {
    const image = product.imageUrl ? product.imageUrl.startsWith("/") ? `${origin}${product.imageUrl}` : /^https:\/\//i.test(product.imageUrl) ? product.imageUrl : void 0 : void 0;
    graph.push({
      "@type": "Product",
      name: plainText(product.title || product.id, 150),
      sku: product.id,
      description: plainText(product.description, 500),
      category: product.category,
      brand: product.brand ? { "@type": "Brand", name: plainText(product.brand, 80) } : void 0,
      image,
      offers: product.price && product.price > 0 ? {
        "@type": "Offer",
        url: canonical,
        priceCurrency: "IRR",
        price: product.price * 10,
        availability: product.stock !== void 0 && product.stock <= 0 ? "https://schema.org/OutOfStock" : product.availabilityLabel === "preorder" || product.availabilityLabel === "coming_soon" ? "https://schema.org/PreOrder" : "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition"
      } : void 0
    });
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "\u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC", item: `${origin}/` },
        ...product.category ? [{ "@type": "ListItem", position: 2, name: product.category, item: `${origin}/?category=${encodeURIComponent(product.category)}` }] : [],
        { "@type": "ListItem", position: product.category ? 3 : 2, name: plainText(product.title || product.id, 150), item: canonical }
      ]
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}
async function renderSearchFriendlyHtml(template, req) {
  const origin = getRequestOrigin(req);
  const live = await readLiveSeoCatalog();
  const settings = live.settings;
  const siteName = plainText(settings.siteName || "\u0628\u0627\u0632\u0627\u0631\u0622\u0631\u0627", 80);
  const siteDescription = plainText(settings.seoDescription || settings.heroSubtitle || settings.siteTagline || "\u0628\u0627\u0632\u0627\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \u0641\u0627\u0631\u0633\u06CC", 240);
  const pathName = req.path.toLowerCase();
  const isPrivate = pathName.startsWith("/sistanwolf") || pathName.startsWith("/frooshandeghan") || pathName === "/orders";
  const productId = typeof req.query.product === "string" ? req.query.product : "";
  const category = typeof req.query.category === "string" ? plainText(req.query.category, 100) : "";
  const product = productId ? live.products.find((item) => item.id === productId) : void 0;
  let title = plainText(settings.seoTitle || `${siteName} \u2014 ${settings.siteTagline || "\u0628\u0627\u0632\u0627\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0686\u0646\u062F\u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC"}`, 150);
  let description = siteDescription;
  let canonical = `${origin}${req.path === "/" ? "/" : req.path}`;
  if (product) {
    title = plainText(product.title || "\u0645\u062D\u0635\u0648\u0644", 120) + ` | \u062E\u0631\u06CC\u062F \u062F\u0631 ${siteName}`;
    description = plainText(product.description || `${product.title} \u0627\u0632 ${product.storeName || siteName}`, 240);
    canonical = `${origin}/?product=${encodeURIComponent(product.id)}`;
  } else if (category) {
    title = `\u062E\u0631\u06CC\u062F ${category} \u0628\u0627 \u0628\u0647\u062A\u0631\u06CC\u0646 \u0642\u06CC\u0645\u062A | ${siteName}`;
    description = `\u0645\u0634\u0627\u0647\u062F\u0647 \u0648 \u0645\u0642\u0627\u06CC\u0633\u0647 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0647\u0654 ${category} \u0627\u0632 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 ${siteName}.`;
    canonical = `${origin}/?category=${encodeURIComponent(category)}`;
  } else if (pathName === "/stores") {
    title = `\u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 | ${siteName}`;
    description = `\u0641\u0647\u0631\u0633\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0648 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u062F\u0631 ${siteName}.`;
  } else if (pathName === "/sell") {
    title = `\u062B\u0628\u062A\u200C\u0646\u0627\u0645 \u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u0627\u0646 | ${siteName}`;
    description = `\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0647\u0645\u06A9\u0627\u0631\u06CC \u0648 \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0641\u0631\u0648\u0634\u0646\u062F\u06AF\u06CC \u062F\u0631 ${siteName}.`;
  } else if (pathName === "/ai") {
    title = `\u062F\u0633\u062A\u06CC\u0627\u0631 \u062E\u0631\u06CC\u062F \u0647\u0648\u0634\u0645\u0646\u062F | ${siteName}`;
    description = `\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u0645\u0642\u0627\u06CC\u0633\u0647 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0628\u0631 \u0627\u0633\u0627\u0633 \u0646\u06CC\u0627\u0632 \u0648 \u0628\u0648\u062F\u062C\u0647 \u062F\u0631 ${siteName}.`;
  }
  const invalidProduct = Boolean(productId && !product);
  const invalidCategory = Boolean(category && !live.products.some((item) => item.category === category));
  const robots = isPrivate || invalidProduct || invalidCategory ? "noindex, nofollow" : "index, follow, max-image-preview:large";
  let fallback = "";
  if (isPrivate) {
    fallback = `<main id="seo-fallback" class="seo-fallback"><h1>${escapeHtml(title)}</h1><p>\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0645\u062E\u0635\u0648\u0635 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A\u060C \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0634\u0648\u06CC\u062F.</p></main>`;
  } else if (product) {
    const rows = [product.brand, product.category, product.storeName].filter(Boolean).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
    const currentPrice = product.price !== void 0 ? liveProductPricing(product, settings).finalPrice : void 0;
    const price = currentPrice ? `<p><strong>\u0642\u06CC\u0645\u062A \u0641\u0639\u0644\u06CC: ${currentPrice.toLocaleString("fa-IR")} \u062A\u0648\u0645\u0627\u0646</strong></p>` : "";
    fallback = `<main id="seo-fallback" class="seo-fallback"><nav aria-label="\u0645\u0633\u06CC\u0631 \u0635\u0641\u062D\u0647"><a href="/">\u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC</a> / <a href="/?category=${encodeURIComponent(product.category || "")}">${escapeHtml(product.category || "\u0645\u062D\u0635\u0648\u0644\u0627\u062A")}</a></nav><article><h1>${escapeHtml(product.title || "\u0645\u062D\u0635\u0648\u0644")}</h1><p>${escapeHtml(description)}</p>${price}<ul>${rows}</ul><p>\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0642\u06CC\u0645\u062A \u0648 \u0645\u0648\u062C\u0648\u062F\u06CC \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0646\u062F\u061B \u0622\u062E\u0631\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u0635\u0641\u062D\u0647 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</p><a href="/">\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u06A9\u0627\u062A\u0627\u0644\u0648\u06AF</a></article></main>`;
  } else if (category) {
    const matching = live.products.filter((item) => item.category === category).slice(0, 40);
    const list = matching.map((item) => {
      const price = item.price !== void 0 ? liveProductPricing(item, settings).finalPrice : void 0;
      return `<li><a href="/?product=${encodeURIComponent(item.id)}">${escapeHtml(item.title || item.id)}</a>${price ? ` \u2014 ${price.toLocaleString("fa-IR")} \u062A\u0648\u0645\u0627\u0646` : ""}</li>`;
    }).join("");
    fallback = `<main id="seo-fallback" class="seo-fallback"><nav aria-label="\u0645\u0633\u06CC\u0631 \u0635\u0641\u062D\u0647"><a href="/">\u0635\u0641\u062D\u0647 \u0627\u0635\u0644\u06CC</a> / ${escapeHtml(category)}</nav><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><ul>${list || "<li>\u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u0645\u062D\u0635\u0648\u0644 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647\u200C\u0627\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u062F\u0633\u062A\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</li>"}</ul></main>`;
  } else {
    const productList = live.products.slice(0, 16).map((item) => {
      const price = item.price !== void 0 ? liveProductPricing(item, settings).finalPrice : void 0;
      return `<li><a href="/?product=${encodeURIComponent(item.id)}">${escapeHtml(item.title || item.id)}</a>${price ? ` \u2014 ${price.toLocaleString("fa-IR")} \u062A\u0648\u0645\u0627\u0646` : ""}</li>`;
    }).join("");
    const categoryList = live.categories.slice(0, 12).map((item) => `<li><a href="/?category=${encodeURIComponent(item)}">${escapeHtml(item)}</a></li>`).join("");
    fallback = `<main id="seo-fallback" class="seo-fallback"><h1>${escapeHtml(settings.heroTitle || siteName)}</h1><p>${escapeHtml(siteDescription)}</p><p><a href="/stores">\u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u200C\u0647\u0627</a> \xB7 <a href="/sell">\u0647\u0645\u06A9\u0627\u0631\u06CC \u0628\u0627 \u0645\u0627</a></p><h2>\u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0647\u0627</h2><ul>${categoryList || "<li>\u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u0639\u0645\u0648\u0645\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</li>"}</ul><h2>\u0645\u062D\u0635\u0648\u0644\u0627\u062A \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647</h2><ul>${productList || "<li>\u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u0645\u062D\u0635\u0648\u0644 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.</li>"}</ul></main>`;
  }
  fallback = fallback.replace('<main id="seo-fallback" class="seo-fallback"', '<main id="seo-fallback" class="seo-fallback" style="max-width:1100px;margin:0 auto;padding:2rem 1rem;line-height:2"');
  let html = template.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = upsertHtmlMeta(html, "name", "description", description);
  html = upsertHtmlMeta(html, "name", "robots", robots);
  html = upsertHtmlMeta(html, "property", "og:title", title);
  html = upsertHtmlMeta(html, "property", "og:description", description);
  html = upsertHtmlMeta(html, "property", "og:url", canonical);
  html = upsertHtmlMeta(html, "property", "og:type", product ? "product" : "website");
  const productOgImage = product?.imageUrl ? product.imageUrl.startsWith("/") ? `${origin}${product.imageUrl}` : product.imageUrl : `${origin}/og-preview.jpg`;
  html = upsertHtmlMeta(html, "property", "og:image", productOgImage);
  html = upsertHtmlMeta(html, "name", "twitter:card", "summary_large_image");
  html = upsertHtmlMeta(html, "name", "twitter:image", productOgImage);
  html = upsertHtmlMeta(html, "name", "twitter:title", title);
  html = upsertHtmlMeta(html, "name", "twitter:description", description);
  html = html.replace(/<link[^>]*rel=[\\"']canonical[\\"'][^>]*>/i, "");
  html = html.replace("</head>", `    <link rel="canonical" href="${escapeHtmlAttribute(canonical)}" />
  </head>`);
  const verification = plainText(settings.googleSiteVerification || "", 200);
  if (verification) html = upsertHtmlMeta(html, "name", "google-site-verification", verification);
  const campaigns = Array.isArray(settings.campaigns) ? settings.campaigns : [];
  const jsonLd = buildServerJsonLd(origin, siteName, siteDescription, product, product ? canonical : void 0, campaigns);
  if (/<script[^>]*id=["']dynamic-jsonld["'][^>]*>[\s\S]*?<\/script>/i.test(html)) {
    html = html.replace(/(<script[^>]*id=["']dynamic-jsonld["'][^>]*>)[\s\S]*?(<\/script>)/i, (_match, opening, closing) => `${opening}${jsonLd}${closing}`);
  }
  if (/<main[^>]*id=["']seo-fallback["'][^>]*>[\s\S]*?<\/main>/i.test(html)) {
    html = html.replace(/<main[^>]*id=["']seo-fallback["'][^>]*>[\s\S]*?<\/main>/i, fallback);
  } else {
    html = html.replace('<div id="root"></div>', `<div id="root"></div>${fallback}`);
  }
  return html;
}
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  const port = Number(process.env.PORT || 3e3);
  if (!process.env.SESSION_SECRET) {
    console.warn(
      "SESSION_SECRET is not set. Backend admin sessions will be invalidated on every restart. Set SESSION_SECRET in production."
    );
  }
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const primaryDist = path2.resolve(__dirname, "../dist");
    const rootDist = path2.resolve(__dirname, "dist");
    const distDir = fs2.existsSync(primaryDist) ? primaryDist : rootDist;
    if (fs2.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: "30d",
          setHeaders: (res, filePath) => {
            if (filePath.endsWith("index.html")) {
              res.setHeader("Cache-Control", "no-cache");
            } else if (filePath.endsWith(`${path2.sep}runtime-config.js`)) {
              res.setHeader("Cache-Control", "no-store");
            } else if (filePath.includes(`${path2.sep}assets${path2.sep}`)) {
              res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            } else if (/\.(jpe?g|png|webp|avif|svg|woff2?)$/i.test(filePath)) {
              res.setHeader("Cache-Control", "public, max-age=2592000, stale-while-revalidate=86400");
            }
          }
        })
      );
      app.get("*", async (req, res) => {
        if (path2.extname(req.path) || !["/", "/stores", "/sell", "/ai", "/orders", "/sistanwolf", "/frooshandeghan"].includes(req.path.toLowerCase())) {
          res.status(404).type("text/plain").send("\u0635\u0641\u062D\u0647 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
          return;
        }
        try {
          const html = fs2.readFileSync(path2.join(distDir, "index.html"), "utf8");
          const rendered = await renderSearchFriendlyHtml(html, req);
          res.setHeader("Cache-Control", "no-cache");
          res.type("html").send(rendered);
        } catch (err) {
          console.error("SEO HTML rendering failed:", err instanceof Error ? err.message : String(err));
          res.status(500).type("text/plain").send("\u0635\u0641\u062D\u0647 \u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
        }
      });
    }
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`BazarAra server listening on port ${port}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
