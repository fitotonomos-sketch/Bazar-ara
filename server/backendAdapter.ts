import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';

export type BackendDriver = 'neon' | 'supabase_pg' | 'supabase_rest' | 'postgres' | 'host_json';

export const ALLOWED_COLLECTIONS = [
  'siteSettings',
  'stores',
  'products',
  'orders',
  'vendorApplications',
  'vendorInvites',
  'vendorHandles',
  'settlements',
  'admins',
] as const;

export type SyncCollection = (typeof ALLOWED_COLLECTIONS)[number];

export const PUBLIC_COLLECTIONS: readonly SyncCollection[] = ['siteSettings', 'stores', 'products'];

const COLLECTION_SET = new Set<string>(ALLOWED_COLLECTIONS);
const META_COLLECTION = '_system_meta';
const AUTH_DOC_ID = 'backend_admin_auth';
const SYNC_SETTINGS_DOC_ID = 'sync_settings';

export interface SyncSettings {
  preferredMode: 'auto' | 'hybrid_fallback' | 'backend_first';
  siteOriginHint: string;
  iranCdnFreeMode: boolean;
  lastPushedAt?: string;
  lastPulledAt?: string;
  lastPushCount?: number;
}

export interface StoredRecord {
  id: string;
  data: Record<string, unknown>;
  updatedAt: string;
}

export interface BackendStatusSummary {
  driver: BackendDriver;
  driverLabelFa: string;
  connected: boolean;
  latencyMs: number;
  envConfigured: {
    databaseUrl: boolean;
    neonUrl: boolean;
    supabaseUrl: boolean;
    supabaseServiceKey: boolean;
    adminTokenEnv: boolean;
  };
  authClaimed: boolean;
  requiresAuthSetup: boolean;
  counts: Record<SyncCollection, number>;
  totalRecords: number;
  syncSettings: SyncSettings;
  message?: string;
}

const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  preferredMode: 'hybrid_fallback',
  siteOriginHint: '',
  iranCdnFreeMode: true,
};

const SCHEMA_SQL_INTERNAL = `CREATE TABLE IF NOT EXISTS bazarara_records (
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

export function getPublicSchemaSql(): string {
  return `-- اسکیمای استاندارد بازارآرا برای PostgreSQL / Neon / Supabase / هاست ایران
${SCHEMA_SQL_INTERNAL}

-- اختیاری: فعال‌سازی RLS در Supabase تا دسترسی عمومی مستقیم بسته بماند
-- ALTER TABLE bazarara_records ENABLE ROW LEVEL SECURITY;
-- (دسترسی از طریق بک‌اند Node.js با Service Role Key یا رشته اتصال مستقیم انجام می‌شود)
`;
}

export function isValidCollectionName(name: string): name is SyncCollection {
  return COLLECTION_SET.has(name);
}

export function sanitizeDocId(raw: string): string | null {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 160) return null;
  if (!/^[a-zA-Z0-9_.:-]+$/.test(clean)) return null;
  return clean;
}

export function isSafeSupabaseHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getResolvedDataDir(): string {
  const configured = (process.env.DATA_DIR || '').trim();
  const base = configured ? path.resolve(configured) : path.resolve(process.cwd(), 'data');
  return base;
}

function getHostStoreFilePath(): string {
  const baseDir = getResolvedDataDir();
  const resolved = path.resolve(baseDir, 'bazarara-store.json');
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('مسیر فایل ذخیره‌سازی هاست نامعتبر است.');
  }
  return resolved;
}

function detectDriver(): {
  driver: BackendDriver;
  connectionString?: string;
  supabaseUrl?: string;
  supabaseKey?: string;
} {
  const forced = (process.env.DB_DRIVER || '').trim().toLowerCase();
  const neonUrl = (process.env.NEON_DATABASE_URL || '').trim();
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const isPgUrl = (v: string) => /^postgres(ql)?:\/\//i.test(v);

  if (forced === 'host_json') {
    return { driver: 'host_json' };
  }

  if (forced === 'supabase_rest' && isSafeSupabaseHttpsUrl(supabaseUrl) && supabaseKey) {
    return { driver: 'supabase_rest', supabaseUrl, supabaseKey };
  }

  if (forced === 'neon' && isPgUrl(neonUrl || dbUrl)) {
    return { driver: 'neon', connectionString: neonUrl || dbUrl };
  }

  if (forced === 'supabase' && isPgUrl(dbUrl)) {
    return { driver: 'supabase_pg', connectionString: dbUrl };
  }

  if (forced === 'postgres' && isPgUrl(dbUrl)) {
    return { driver: 'postgres', connectionString: dbUrl };
  }

  // Auto-detection order: Neon -> Supabase PG / Postgres -> Supabase REST -> local host JSON
  if (isPgUrl(neonUrl)) {
    return { driver: 'neon', connectionString: neonUrl };
  }
  if (isPgUrl(dbUrl)) {
    const lower = dbUrl.toLowerCase();
    if (lower.includes('neon.tech')) return { driver: 'neon', connectionString: dbUrl };
    if (lower.includes('supabase.co') || lower.includes('supabase.com')) {
      return { driver: 'supabase_pg', connectionString: dbUrl };
    }
    return { driver: 'postgres', connectionString: dbUrl };
  }
  if (isSafeSupabaseHttpsUrl(supabaseUrl) && supabaseKey) {
    return { driver: 'supabase_rest', supabaseUrl, supabaseKey };
  }
  return { driver: 'host_json' };
}

export function getDriverLabelFa(driver: BackendDriver): string {
  switch (driver) {
    case 'neon':
      return 'Neon PostgreSQL';
    case 'supabase_pg':
      return 'Supabase PostgreSQL';
    case 'supabase_rest':
      return 'Supabase REST API';
    case 'postgres':
      return 'PostgreSQL (هاست استقراری)';
    default:
      return 'ذخیره‌سازی فایل سرور (هاست مستقل)';
  }
}

function shouldUseSsl(connectionString: string): false | { rejectUnauthorized: boolean } {
  const override = (process.env.DATABASE_SSL || '').trim().toLowerCase();
  if (override === 'false' || override === '0' || override === 'disable') return false;
  if (override === 'true' || override === '1' || override === 'require') {
    return { rejectUnauthorized: false };
  }
  const lower = connectionString.toLowerCase();
  if (
    lower.includes('sslmode=require') ||
    lower.includes('neon.tech') ||
    lower.includes('supabase.co') ||
    lower.includes('supabase.com') ||
    lower.includes('render.com')
  ) {
    return { rejectUnauthorized: false };
  }
  return false;
}

let poolInstance: Pool | null = null;
let poolConnStr = '';

function getPgPool(connectionString: string): Pool {
  if (poolInstance && poolConnStr === connectionString) {
    return poolInstance;
  }
  if (poolInstance) {
    void poolInstance.end().catch(() => {});
  }
  poolConnStr = connectionString;
  poolInstance = new Pool({
    connectionString,
    ssl: shouldUseSsl(connectionString),
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
  });
  return poolInstance;
}

type HostJsonShape = Record<string, Record<string, { data: Record<string, unknown>; updatedAt: string }>>;

function assertHostJsonAllowed(): void {
  const isProduction = (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
  const explicitlyAllowed = (process.env.ALLOW_HOST_JSON_IN_PRODUCTION || '').trim().toLowerCase() === 'true';
  if (isProduction && !explicitlyAllowed) {
    throw new Error(
      'ذخیره‌سازی فایل JSON برای محیط Production غیرفعال است؛ یک دیتابیس PostgreSQL پایدار مانند Neon تنظیم کنید یا فقط در صورت داشتن دیسک پایدار، ALLOW_HOST_JSON_IN_PRODUCTION=true قرار دهید.'
    );
  }
}

function readHostJson(): HostJsonShape {
  assertHostJsonAllowed();
  const filePath = getHostStoreFilePath();
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as HostJsonShape)
      : {};
  } catch {
    return {};
  }
}

function writeHostJson(store: HostJsonShape): void {
  assertHostJsonAllowed();
  const filePath = getHostStoreFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = path.resolve(dir, `bazarara-store.${process.pid}.${Date.now()}.tmp`);
  if (!tmpPath.startsWith(dir + path.sep)) {
    throw new Error('مسیر فایل موقت نامعتبر است.');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

let pgSchemaEnsuredFor = '';
let bootstrapCache: {
  at: number;
  data: Awaited<ReturnType<typeof buildPublicBootstrapPayload>>;
} | null = null;
const BOOTSTRAP_CACHE_TTL_MS = 10000;

export async function ensureBackendSchema(): Promise<{ ok: boolean; driver: BackendDriver; message: string }> {
  const cfg = detectDriver();
  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    if (!fs.existsSync(getHostStoreFilePath())) {
      writeHostJson(store);
    }
    return {
      ok: true,
      driver: cfg.driver,
      message: 'فضای ذخیره‌سازی مستقل روی فایل سرور با موفقیت آماده شد.',
    };
  }

  if (cfg.driver === 'supabase_rest') {
    const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/bazarara_records?select=doc_id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: cfg.supabaseKey || '',
        Authorization: `Bearer ${cfg.supabaseKey || ''}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      throw new Error(
        `جدول bazarara_records در Supabase یافت نشد یا کلید معتبر نیست (کد ${resp.status}). اسکریپت SQL را در SQL Editor اجرا کنید.`
      );
    }
    return {
      ok: true,
      driver: cfg.driver,
      message: 'جدول Supabase REST API آماده و متصل است.',
    };
  }

  const pool = getPgPool(cfg.connectionString || '');
  await pool.query(SCHEMA_SQL_INTERNAL);
  pgSchemaEnsuredFor = cfg.connectionString || '';
  return {
    ok: true,
    driver: cfg.driver,
    message: `جداول و ایندکس‌ها در ${getDriverLabelFa(cfg.driver)} با موفقیت ایجاد/بررسی شدند.`,
  };
}

async function ensurePgReady(connectionString: string): Promise<Pool> {
  const pool = getPgPool(connectionString);
  if (pgSchemaEnsuredFor !== connectionString) {
    await pool.query(SCHEMA_SQL_INTERNAL);
    pgSchemaEnsuredFor = connectionString;
  }
  return pool;
}

export async function upsertRecords(
  collectionName: string,
  records: Array<{ id: string; data: Record<string, unknown> }>
): Promise<number> {
  bootstrapCache = null;
  if (!records.length) return 0;
  const nowIso = new Date().toISOString();
  const cleanRecords = records
    .map((r) => {
      const id = sanitizeDocId(r.id);
      if (!id || !r.data || typeof r.data !== 'object' || Array.isArray(r.data)) return null;
      return { id, data: r.data };
    })
    .filter((r): r is { id: string; data: Record<string, unknown> } => r !== null);

  if (!cleanRecords.length) return 0;

  const cfg = detectDriver();
  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    if (!store[collectionName]) store[collectionName] = {};
    for (const rec of cleanRecords) {
      store[collectionName][rec.id] = { data: rec.data, updatedAt: nowIso };
    }
    writeHostJson(store);
    return cleanRecords.length;
  }

  if (cfg.driver === 'supabase_rest') {
    const payload = cleanRecords.map((rec) => ({
      collection_name: collectionName,
      doc_id: rec.id,
      data: rec.data,
      updated_at: nowIso,
    }));
    const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/bazarara_records?on_conflict=collection_name,doc_id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.supabaseKey || '',
        Authorization: `Bearer ${cfg.supabaseKey || ''}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      throw new Error(`خطا در همگام‌سازی با Supabase REST (کد ${resp.status}).`);
    }
    return cleanRecords.length;
  }

  const pool = await ensurePgReady(cfg.connectionString || '');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const rec of cleanRecords) {
      await client.query(
        `INSERT INTO bazarara_records (collection_name, doc_id, data, updated_at)
         VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (collection_name, doc_id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [collectionName, rec.id, JSON.stringify(rec.data), nowIso]
      );
    }
    await client.query('COMMIT');
    return cleanRecords.length;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listCollectionRecords(collectionName: string, limit = 500): Promise<StoredRecord[]> {
  const safeLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
  const cfg = detectDriver();

  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    const bucket = store[collectionName] || {};
    return Object.entries(bucket)
      .slice(0, safeLimit)
      .map(([id, entry]) => ({
        id,
        data: entry.data,
        updatedAt: entry.updatedAt,
      }));
  }

  if (cfg.driver === 'supabase_rest') {
    const url =
      `${cfg.supabaseUrl}/rest/v1/bazarara_records` +
      `?collection_name=eq.${encodeURIComponent(collectionName)}` +
      `&select=doc_id,data,updated_at&order=updated_at.desc&limit=${safeLimit}`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        apikey: cfg.supabaseKey || '',
        Authorization: `Bearer ${cfg.supabaseKey || ''}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new Error(`خطا در خواندن از Supabase REST (کد ${resp.status}).`);
    }
    const rows = (await resp.json()) as Array<{
      doc_id: string;
      data: Record<string, unknown>;
      updated_at: string;
    }>;
    return rows.map((row) => ({
      id: row.doc_id,
      data: row.data || {},
      updatedAt: row.updated_at || new Date().toISOString(),
    }));
  }

  const pool = await ensurePgReady(cfg.connectionString || '');
  const result = await pool.query(
    `SELECT doc_id, data, updated_at
     FROM bazarara_records
     WHERE collection_name = $1
     ORDER BY updated_at DESC
     LIMIT $2`,
    [collectionName, safeLimit]
  );
  return result.rows.map((row: { doc_id: string; data: Record<string, unknown>; updated_at: Date | string }) => ({
    id: row.doc_id,
    data: row.data || {},
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || ''),
  }));
}

export async function getSingleRecord(collectionName: string, docId: string): Promise<StoredRecord | null> {
  const safeId = sanitizeDocId(docId);
  if (!safeId) return null;
  const cfg = detectDriver();

  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    const entry = store[collectionName]?.[safeId];
    return entry ? { id: safeId, data: entry.data, updatedAt: entry.updatedAt } : null;
  }

  if (cfg.driver === 'supabase_rest') {
    const url =
      `${cfg.supabaseUrl}/rest/v1/bazarara_records` +
      `?collection_name=eq.${encodeURIComponent(collectionName)}` +
      `&doc_id=eq.${encodeURIComponent(safeId)}` +
      `&select=doc_id,data,updated_at&limit=1`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        apikey: cfg.supabaseKey || '',
        Authorization: `Bearer ${cfg.supabaseKey || ''}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{
      doc_id: string;
      data: Record<string, unknown>;
      updated_at: string;
    }>;
    if (!rows.length) return null;
    return { id: rows[0].doc_id, data: rows[0].data || {}, updatedAt: rows[0].updated_at };
  }

  const pool = await ensurePgReady(cfg.connectionString || '');
  const res = await pool.query(
    `SELECT doc_id, data, updated_at
     FROM bazarara_records
     WHERE collection_name = $1 AND doc_id = $2
     LIMIT 1`,
    [collectionName, safeId]
  );
  if (!res.rows.length) return null;
  const row = res.rows[0] as { doc_id: string; data: Record<string, unknown>; updated_at: Date | string };
  return {
    id: row.doc_id,
    data: row.data || {},
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || ''),
  };
}

export async function deleteSingleRecord(collectionName: string, docId: string): Promise<boolean> {
  bootstrapCache = null;
  const safeId = sanitizeDocId(docId);
  if (!safeId) return false;
  const cfg = detectDriver();

  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    if (!store[collectionName]?.[safeId]) return false;
    delete store[collectionName][safeId];
    writeHostJson(store);
    return true;
  }

  if (cfg.driver === 'supabase_rest') {
    const url =
      `${cfg.supabaseUrl}/rest/v1/bazarara_records` +
      `?collection_name=eq.${encodeURIComponent(collectionName)}` +
      `&doc_id=eq.${encodeURIComponent(safeId)}`;
    const resp = await fetch(url, {
      method: 'DELETE',
      headers: {
        apikey: cfg.supabaseKey || '',
        Authorization: `Bearer ${cfg.supabaseKey || ''}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    return resp.ok;
  }

  const pool = await ensurePgReady(cfg.connectionString || '');
  const res = await pool.query(
    `DELETE FROM bazarara_records WHERE collection_name = $1 AND doc_id = $2`,
    [collectionName, safeId]
  );
  return (res.rowCount || 0) > 0;
}

export async function getCollectionCounts(): Promise<Record<SyncCollection, number>> {
  const counts = ALLOWED_COLLECTIONS.reduce((acc, col) => {
    acc[col] = 0;
    return acc;
  }, {} as Record<SyncCollection, number>);

  const cfg = detectDriver();
  if (cfg.driver === 'host_json') {
    const store = readHostJson();
    for (const col of ALLOWED_COLLECTIONS) {
      counts[col] = Object.keys(store[col] || {}).length;
    }
    return counts;
  }

  if (cfg.driver === 'supabase_rest') {
    await Promise.all(
      ALLOWED_COLLECTIONS.map(async (col) => {
        try {
          const url =
            `${cfg.supabaseUrl}/rest/v1/bazarara_records` +
            `?collection_name=eq.${encodeURIComponent(col)}&select=doc_id`;
          const resp = await fetch(url, {
            method: 'HEAD',
            headers: {
              apikey: cfg.supabaseKey || '',
              Authorization: `Bearer ${cfg.supabaseKey || ''}`,
              Prefer: 'count=exact',
            },
            signal: AbortSignal.timeout(6000),
          });
          const range = resp.headers.get('content-range') || '';
          const total = range.split('/')[1];
          counts[col] = total && !Number.isNaN(Number(total)) ? Number(total) : 0;
        } catch {
          counts[col] = 0;
        }
      })
    );
    return counts;
  }

  const pool = await ensurePgReady(cfg.connectionString || '');
  const res = await pool.query(
    `SELECT collection_name, COUNT(*)::int AS cnt
     FROM bazarara_records
     WHERE collection_name = ANY($1::text[])
     GROUP BY collection_name`,
    [ALLOWED_COLLECTIONS]
  );
  for (const row of res.rows as Array<{ collection_name: string; cnt: number }>) {
    if (isValidCollectionName(row.collection_name)) {
      counts[row.collection_name] = Number(row.cnt || 0);
    }
  }
  return counts;
}

export async function getSyncSettings(): Promise<SyncSettings> {
  try {
    const rec = await getSingleRecord(META_COLLECTION, SYNC_SETTINGS_DOC_ID);
    if (!rec) return { ...DEFAULT_SYNC_SETTINGS };
    const data = rec.data as Partial<SyncSettings>;
    return {
      preferredMode:
        data.preferredMode === 'backend_first' || data.preferredMode === 'auto'
          ? data.preferredMode
          : 'hybrid_fallback',
      siteOriginHint: typeof data.siteOriginHint === 'string' ? data.siteOriginHint : '',
      iranCdnFreeMode: data.iranCdnFreeMode !== false,
      lastPushedAt: typeof data.lastPushedAt === 'string' ? data.lastPushedAt : undefined,
      lastPulledAt: typeof data.lastPulledAt === 'string' ? data.lastPulledAt : undefined,
      lastPushCount: typeof data.lastPushCount === 'number' ? data.lastPushCount : undefined,
    };
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}

export async function saveSyncSettings(patch: Partial<SyncSettings>): Promise<SyncSettings> {
  const prev = await getSyncSettings();
  const next: SyncSettings = {
    preferredMode:
      patch.preferredMode === 'backend_first' ||
      patch.preferredMode === 'auto' ||
      patch.preferredMode === 'hybrid_fallback'
        ? patch.preferredMode
        : prev.preferredMode,
    siteOriginHint:
      typeof patch.siteOriginHint === 'string' ? patch.siteOriginHint.trim().slice(0, 200) : prev.siteOriginHint,
    iranCdnFreeMode:
      typeof patch.iranCdnFreeMode === 'boolean' ? patch.iranCdnFreeMode : prev.iranCdnFreeMode,
    lastPushedAt: patch.lastPushedAt ?? prev.lastPushedAt,
    lastPulledAt: patch.lastPulledAt ?? prev.lastPulledAt,
    lastPushCount: patch.lastPushCount ?? prev.lastPushCount,
  };
  await upsertRecords(META_COLLECTION, [{ id: SYNC_SETTINGS_DOC_ID, data: next as unknown as Record<string, unknown> }]);
  return next;
}

// --- Server-side admin auth (independent of Firebase Auth) ---
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12h

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function safeCompareToken(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function issueBackendSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ sub: 'super_admin', exp: expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyBackendSessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeCompareToken(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    return parsed.sub === 'super_admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export async function getAuthState(): Promise<{ adminTokenEnv: boolean; authClaimed: boolean }> {
  const adminTokenEnv = Boolean((process.env.BACKEND_ADMIN_TOKEN || '').trim());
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

export async function claimBackendAdminPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  const clean = password.trim();
  if (clean.length < 8 || clean.length > 128) {
    return { ok: false, error: 'رمز عبور مدیریتی باید بین ۸ تا ۱۲۸ کاراکتر باشد.' };
  }
  if ((process.env.BACKEND_ADMIN_TOKEN || '').trim()) {
    return { ok: false, error: 'کلید BACKEND_ADMIN_TOKEN در سرور تنظیم شده و اولویت دارد.' };
  }
  const existing = await getSingleRecord(META_COLLECTION, AUTH_DOC_ID);
  if (existing?.data?.passwordHash) {
    return { ok: false, error: 'رمز عبور مدیریت قبلاً ثبت شده است.' };
  }
  await upsertRecords(META_COLLECTION, [
    {
      id: AUTH_DOC_ID,
      data: {
        passwordHash: hashPasswordScrypt(clean),
        claimedAt: new Date().toISOString(),
      },
    },
  ]);
  return { ok: true };
}

export async function verifyBackendAdminSecret(secret: string): Promise<boolean> {
  const clean = secret.trim();
  if (!clean) return false;
  const envToken = (process.env.BACKEND_ADMIN_TOKEN || '').trim();
  if (envToken) {
    return safeCompareToken(clean, envToken);
  }
  const rec = await getSingleRecord(META_COLLECTION, AUTH_DOC_ID);
  const hash = typeof rec?.data?.passwordHash === 'string' ? rec.data.passwordHash : '';
  if (!hash) return false;
  return verifyPasswordScrypt(clean, hash);
}

export async function isAuthorizedBearer(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  if (verifyBackendSessionToken(token)) return true;
  const envToken = (process.env.BACKEND_ADMIN_TOKEN || '').trim();
  if (envToken && safeCompareToken(token, envToken)) return true;
  return false;
}

export async function probeBackendStatus(): Promise<BackendStatusSummary> {
  const started = Date.now();
  const cfg = detectDriver();
  const envConfigured = {
    databaseUrl: Boolean((process.env.DATABASE_URL || '').trim()),
    neonUrl: Boolean((process.env.NEON_DATABASE_URL || '').trim()),
    supabaseUrl: Boolean((process.env.SUPABASE_URL || '').trim()),
    supabaseServiceKey: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
    adminTokenEnv: Boolean((process.env.BACKEND_ADMIN_TOKEN || '').trim()),
  };

  let connected = false;
  let message = '';
  let counts = ALLOWED_COLLECTIONS.reduce((acc, col) => {
    acc[col] = 0;
    return acc;
  }, {} as Record<SyncCollection, number>);
  let syncSettings: SyncSettings = { ...DEFAULT_SYNC_SETTINGS };
  let authClaimed = envConfigured.adminTokenEnv;

  try {
    await ensureBackendSchema();
    counts = await getCollectionCounts();
    syncSettings = await getSyncSettings();
    const authState = await getAuthState();
    authClaimed = authState.authClaimed;
    connected = true;
    message = `اتصال به ${getDriverLabelFa(cfg.driver)} برقرار است.`;
  } catch (err: unknown) {
    connected = false;
    message = err instanceof Error ? err.message : 'خطا در برقراری ارتباط با پایگاه داده بک‌اند.';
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
    message,
  };
}

export async function getPublicBootstrapPayload(): Promise<{
  ok: boolean;
  driver: BackendDriver;
  preferredMode: SyncSettings['preferredMode'];
  siteSettings: Record<string, unknown> | null;
  stores: Record<string, unknown>[];
  products: Record<string, unknown>[];
  updatedAt: string;
}> {
  if (bootstrapCache && Date.now() - bootstrapCache.at < BOOTSTRAP_CACHE_TTL_MS) {
    return bootstrapCache.data;
  }
  const data = await buildPublicBootstrapPayload();
  bootstrapCache = { at: Date.now(), data };
  return data;
}

async function buildPublicBootstrapPayload(): Promise<{
  ok: boolean;
  driver: BackendDriver;
  preferredMode: SyncSettings['preferredMode'];
  siteSettings: Record<string, unknown> | null;
  stores: Record<string, unknown>[];
  products: Record<string, unknown>[];
  updatedAt: string;
}> {
  const cfg = detectDriver();
  const syncSettings = await getSyncSettings();
  const [settingsRec, storeRecs, productRecs] = await Promise.all([
    getSingleRecord('siteSettings', 'global'),
    listCollectionRecords('stores', 200),
    listCollectionRecords('products', 500),
  ]);

  const pickPublicFields = (source: Record<string, unknown>, allowed: readonly string[]) =>
    Object.fromEntries(
      allowed
        .filter((key) => Object.prototype.hasOwnProperty.call(source, key))
        .map((key) => [key, source[key]])
    );

  const publicStoreFields = [
    'id', 'name', 'slug', 'description', 'logoUrl', 'bannerUrl', 'category',
    'status', 'rating', 'salesCount', 'city', 'createdAt', 'updatedAt',
  ] as const;
  const publicProductFields = [
    'id', 'storeId', 'storeName', 'title', 'slug', 'category', 'brand', 'price',
    'compareAtPrice', 'stock', 'imageUrl', 'galleryUrls', 'colors', 'sizes',
    'specs', 'availabilityLabel', 'customLabels', 'description', 'status',
    'featured', 'rating', 'createdAt', 'updatedAt', 'seoTitle', 'seoDescription',
    'seoKeywords',
  ] as const;

  const activeStores = storeRecs
    .map((r) => r.data)
    .filter((store) => store.status === 'active')
    .map((store) => pickPublicFields(store, publicStoreFields));

  const publishedProducts = productRecs
    .map((r) => r.data)
    .filter((product) => product.status === 'published')
    .map((product) => pickPublicFields(product, publicProductFields));

  return {
    ok: true,
    driver: cfg.driver,
    preferredMode: syncSettings.preferredMode,
    siteSettings: settingsRec?.data || null,
    stores: activeStores,
    products: publishedProducts,
    updatedAt: new Date().toISOString(),
  };
}
