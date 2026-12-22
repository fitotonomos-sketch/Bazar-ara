import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { getProductPricing } from './src/lib/promotions.ts';
import type { Product, PromotionCampaign } from './src/types.ts';
import {
  ALLOWED_COLLECTIONS,
  claimBackendAdminPassword,
  deleteSingleRecord,
  ensureBackendSchema,
  getPublicBootstrapPayload,
  getPublicSchemaSql,
  isAuthorizedBearer,
  isValidCollectionName,
  issueBackendSessionToken,
  listCollectionRecords,
  probeBackendStatus,
  sanitizeDocId,
  saveSyncSettings,
  upsertRecords,
  verifyBackendAdminSecret,
} from './server/backendAdapter.ts';
import {
  getRuntimeConfig,
  maskRuntimeAi,
  saveRuntimeAiConfig,
  saveRuntimeFirebaseEnabled,
  type RuntimeAiProvider,
} from './server/runtimeConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Exact-origin CORS for an optional separate static frontend. Same-origin requests
// remain supported without requiring any configuration.
const configuredFrontendOrigins = new Set(
  (process.env.FRONTEND_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (!origin) {
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
    return;
  }

  const sameOrigin = `${req.protocol}://${req.get('host')}` === origin;
  const allowed = sameOrigin || configuredFrontendOrigins.has(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    res.sendStatus(allowed ? 204 : 403);
    return;
  }
  next();
});

const defaultJsonParser = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (req.path === '/api/backend/sync/push') {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// Security headers (multi-host: DirectAdmin, cPanel, VPS, Docker, serverless)
const isPreviewEmbedAllowed =
  process.env.NODE_ENV !== 'production' ||
  /^https:\/\/ais-(dev|pre)-[^/]+\.run\.app/i.test((process.env.APP_URL || '').trim()) ||
  process.env.ALLOW_IFRAME_EMBED === 'true';

const FRAME_ANCESTORS = (process.env.FRAME_ANCESTORS || '').trim() || (
  isPreviewEmbedAllowed
    ? "'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com"
    : "'self'"
);

const CONTENT_SECURITY_POLICY = [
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
  `frame-ancestors ${FRAME_ANCESTORS}`,
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (!isPreviewEmbedAllowed && FRAME_ANCESTORS === "'self'") {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  const p = req.path.toLowerCase();
  if (p.startsWith('/sistanwolf') || p.startsWith('/frooshandeghan')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  if (p.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (p.startsWith('/images/') || p.startsWith('/src/assets/images/') || p === '/og-preview.jpg' || p === '/icon.svg') {
    res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
  }
  next();
});

// Gzip compression for text, JS, CSS, JSON, HTML, XML, and SVG responses (skips SSE & streams)
const COMPRESSIBLE_RE = /^(text\/(?!event-stream)|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || req.method === 'HEAD') {
    next();
    return;
  }

  const compressIfEligible = (raw: Buffer): Buffer | null => {
    if (res.headersSent || res.statusCode !== 200) return null;
    if (res.getHeader('Content-Encoding')) return null;
    const contentType = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_RE.test(contentType)) return null;
    try {
      const zipped = zlib.gzipSync(raw, { level: 4 });
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(zipped.length));
      return zipped;
    } catch {
      return null;
    }
  };

  const origSend = res.send.bind(res);
  res.send = ((body?: unknown) => {
    if (res.headersSent) return origSend(body);
    let buf: Buffer | null = null;
    if (typeof body === 'string') buf = Buffer.from(body);
    else if (Buffer.isBuffer(body)) buf = body;
    else if (body && typeof body === 'object') {
      buf = Buffer.from(JSON.stringify(body));
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    if (buf && buf.length >= 1024) {
      const zipped = compressIfEligible(buf);
      if (zipped) return origSend(zipped);
    }
    return origSend(body);
  }) as typeof res.send;

  let wroteStream = false;
  const origWrite = res.write.bind(res);
  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    wroteStream = true;
    return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof res.write;

  const origEnd = res.end.bind(res);
  res.end = ((chunk?: unknown, encodingOrCb?: unknown, maybeCb?: unknown) => {
    if (!wroteStream && req.method === 'GET' && chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      const enc = typeof encodingOrCb === 'string' ? (encodingOrCb as BufferEncoding) : 'utf8';
      const cb = typeof encodingOrCb === 'function' ? encodingOrCb : maybeCb;
      let buf: Buffer | null = null;
      if (typeof chunk === 'string') buf = Buffer.from(chunk, enc);
      else if (Buffer.isBuffer(chunk)) buf = chunk;
      else if (chunk instanceof Uint8Array) buf = Buffer.from(chunk);
      if (buf && buf.length >= 2048) {
        const zipped = compressIfEligible(buf);
        if (zipped) {
          return cb
            ? origEnd(zipped, cb as () => void)
            : origEnd(zipped);
        }
      }
    }
    return (origEnd as (...args: unknown[]) => typeof res)(chunk, encodingOrCb, maybeCb);
  }) as typeof res.end;

  next();
});

const getGeminiClient = (apiKeyOverride?: string) => {
  const apiKey = (apiKeyOverride || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

// Lightweight bounded in-memory rate limiters for public & integration endpoints
type RateBucketEntry = { day: string; count: number; lastAt: number };
const rateBuckets = new Map<string, Map<string, RateBucketEntry>>();

function checkRateLimit(
  bucketName: string,
  ip: string,
  dailyLimit: number,
  cooldownSec: number
): string | null {
  const today = new Date().toISOString().slice(0, 10);
  const now = Date.now();
  let bucket = rateBuckets.get(bucketName);
  if (!bucket) {
    bucket = new Map<string, RateBucketEntry>();
    rateBuckets.set(bucketName, bucket);
  }
  // Keep memory strictly bounded on long-running free-tier hosts
  if (bucket.size > 5000) {
    for (const [k, v] of bucket.entries()) {
      if (v.day !== today) bucket.delete(k);
    }
    if (bucket.size > 5000) bucket.clear();
  }

  const prev = bucket.get(ip);
  if (!prev || prev.day !== today) {
    bucket.set(ip, { day: today, count: 1, lastAt: now });
    return null;
  }

  if (cooldownSec > 0 && now - prev.lastAt < cooldownSec * 1000) {
    return `لطفاً ${cooldownSec} ثانیه صبر کنید و سپس دوباره درخواست بدهید.`;
  }

  if (prev.count >= dailyLimit) {
    return `سهمیه روزانه (${dailyLimit} درخواست) برای امروز به پایان رسیده است.`;
  }

  prev.count += 1;
  prev.lastAt = now;
  return null;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isPrivateOrLoopbackHost(rawHost: string): boolean {
  let host = rawHost.toLowerCase().trim();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7);
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(mapped)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(mapped)) return true;
  }
  if (host === '0.0.0.0') return true;
  if (host.startsWith('10.') || host.startsWith('127.') || host.startsWith('192.168.') || host.startsWith('169.254.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (host.startsWith('100.6') || host.startsWith('100.7')) return true;
  return false;
}

// Strict SSRF guard for custom OpenAI-compatible HTTPS endpoints
function isSafeExternalAiBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host.endsWith('.') === true && isPrivateOrLoopbackHost(host.slice(0, -1))) return false;
    if (isPrivateOrLoopbackHost(host)) return false;
    return true;
  } catch {
    return false;
  }
}

// Allowed Gemini models guard (never routes to retired models)
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
]);

// Schemas
const aiRequestSchema = z.object({
  mode: z.enum(['shopping_advisor', 'product_copy', 'seo_meta', 'admin_insight']),
  prompt: z.string().trim().min(1, 'متن پیام نمی‌تواند خالی باشد.').max(2000, 'طول پیام بیشتر از ۲۰۰۰ کاراکتر است.'),
  context: z.string().max(12000, 'طول اطلاعات زمینه بیش از حد مجاز است.').optional(),
  provider: z.enum(['gemini', 'openai', 'openrouter', 'custom']).optional(),
  model: z.string().trim().max(140).optional(),
  // Provider endpoints and API keys are server-controlled; never accept a custom URL from callers.
  systemPrompt: z.string().trim().max(2500, 'طول دستور سیستم بیش از حد مجاز است.').optional(),
  fallbackToGemini: z.boolean().optional(),
});

const digikalaImportSchema = z.object({
  url: z.string().trim().min(4, 'لینک یا شناسه محصول دیجیکالا را وارد کنید.').max(800, 'طول لینک بیش از حد مجاز است.'),
});

const aiTestSchema = z.object({
  provider: z.enum(['gemini', 'openai', 'openrouter', 'custom']),
  model: z.string().trim().max(140).optional(),
});

const runtimeConfigSchema = z.object({
  firebaseEnabled: z.boolean(),
});

const aiConfigSchema = z.object({
  provider: z.enum(['gemini', 'openai', 'openrouter', 'custom']),
  apiKey: z.string().trim().max(400).optional(),
  baseUrl: z.string().trim().max(300).optional(),
  model: z.string().trim().max(140).optional(),
  clearKey: z.boolean().optional(),
});

// Resolves the active AI credentials: panel-saved key (server-side store) has priority, then env vars.
async function getSavedAiConfig() {
  try {
    return (await getRuntimeConfig()).ai;
  } catch {
    return null;
  }
}

function savedKeyFor(
  saved: Awaited<ReturnType<typeof getSavedAiConfig>>,
  provider: RuntimeAiProvider
): string {
  return saved && saved.provider === provider && saved.apiKey ? saved.apiKey : '';
}

const telegramSchema = z.object({
  chatId: z.string().trim().regex(/^-?[0-9a-zA-Z_@]{3,64}$/, 'شناسه چت تلگرام معتبر نیست'),
  message: z.string().trim().min(1).max(2000),
});

const paymentInitSchema = z.object({
  amount: z.number().int().positive().max(10_000_000_000),
  description: z.string().trim().min(2).max(250),
  callbackUrl: z
    .string()
    .trim()
    .url()
    .max(300)
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'), 'آدرس بازگشت باید با http یا https شروع شود'),
  orderId: z.string().trim().regex(/^[a-zA-Z0-9_\-]{1,128}$/),
  mobile: z.string().trim().max(20).optional(),
});

const smsSchema = z.object({
  receptor: z.string().trim().regex(/^(09|\+?989)[0-9]{9}$/, 'شماره موبایل معتبر ایران وارد کنید'),
  message: z.string().trim().min(2).max(600),
  sender: z.string().trim().max(30).optional(),
});

const backendAuthSchema = z.object({
  secret: z.string().min(4).max(200),
});

const backendSettingsSchema = z.object({
  preferredMode: z.enum(['auto', 'hybrid_fallback', 'backend_first']).optional(),
  siteOriginHint: z.string().trim().max(200).optional(),
  iranCdnFreeMode: z.boolean().optional(),
});

const backendPushSchema = z.object({
  collections: z.record(
    z.string(),
    z.array(
      z.object({
        id: z.string().min(1).max(160),
        data: z.record(z.string(), z.unknown()),
      })
    ).max(1000)
  ),
});

async function requireBackendAdmin(req: Request, res: Response): Promise<boolean> {
  const ok = await isAuthorizedBearer(req.headers.authorization);
  if (!ok) {
    res.status(401).json({
      error: 'احراز هویت مدیریت بک‌اند انجام نشده یا منقضی شده است. لطفاً ابتدا وارد بخش همگام‌سازی شوید.',
    });
    return false;
  }
  return true;
}

const DEFAULT_PROMPTS = {
  shopping_advisor:
    'شما دستیار خرید هوشمند و تخصصی بازار چندفروشندگی «بازارآرا» هستید. به زبان فارسی روان، دقیق و بی‌طرفانه به مشتری کمک کنید بهترین محصول را بر اساس بودجه، کاربری و موجودی فروشگاه‌ها انتخاب کند. پاسخ کوتاه، ساختارمند و کاربردی باشد.',
  product_copy:
    'شما کارشناس ارشد محتوای فروشگاهی (مثل دیجیکالا و آمازون) هستید. بر اساس اطلاعات محصول، یک توضیح فارسی حرفه‌ای، جذاب و سئومحور شامل معرفی کوتاه، ۵ ویژگی کلیدی و پیشنهاد جمع‌بندی برای خریدار بنویسید.',
  seo_meta:
    'شما متخصص سئوی فنی گوگل برای سایت‌های فروشگاهی ایرانی هستید. فقط یک JSON معتبر با فیلدهای seoTitle (حداکثر ۶۰ کاراکتر فارسی)، seoDescription (حداکثر ۱۵۵ کاراکتر فارسی)، ogTitle، ogDescription و keywords (آرایه ۵ عبارت کلیدی) تولید کنید.',
  admin_insight:
    'شما مشاور ارشد رشد فروش و مدیریت بازارچه چندفروشندگی هستید. بر اساس آمار فروشگاه و سفارش‌ها، تحلیل شفاف و ۳ پیشنهاد عملی و اولویت‌بندی‌شده به زبان فارسی برای افزایش فروش و بهبود تجربه مشتری ارائه دهید.',
};

// Helper: execute OpenAI-compatible chat completion strictly over HTTPS
async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  inputText: string,
  expectJson: boolean
): Promise<string> {
  if (!isSafeExternalAiBaseUrl(baseUrl)) {
    throw new Error('آدرس سرویس هوش مصنوعی سفارشی باید HTTPS عمومی و معتبر باشد.');
  }
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: inputText },
    ],
  };
  if (expectJson) {
    body.response_format = { type: 'json_object' };
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(data.error?.message || `خطا در سرویس هوش مصنوعی (کد ${resp.status})`);
  }
  return data.choices?.[0]?.message?.content?.trim() || '';
}

function extractUpstreamErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return 'خطا در ارتباط با سرویس هوش مصنوعی';
  }
  const e = err as {
    name?: string;
    status?: number;
    statusCode?: number;
    message?: string;
    body?: string;
    error?: unknown;
  };
  let statusCode = Number(e.statusCode || e.status || 0);
  let apiStatus = '';
  let apiReason = '';
  let apiMessage = '';

  if (typeof e.body === 'string' && e.body.trim()) {
    try {
      const parsed = JSON.parse(e.body) as unknown;
      const root = Array.isArray(parsed) ? parsed[0] : parsed;
      const inner = (root as { error?: { code?: number; status?: string; message?: string; details?: Array<{ reason?: string }> } })?.error;
      if (inner) {
        if (inner.code) statusCode = Number(inner.code) || statusCode;
        if (inner.status) apiStatus = String(inner.status);
        if (inner.message) apiMessage = String(inner.message);
        const reasonItem = Array.isArray(inner.details)
          ? inner.details.find((d) => d && typeof d.reason === 'string')
          : undefined;
        if (reasonItem?.reason) apiReason = reasonItem.reason;
      }
    } catch {
      // non-JSON error body
    }
  }

  const rawMsg = apiMessage || (typeof e.message === 'string' ? e.message : '');
  const safeMsg = rawMsg.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]').replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED]').slice(0, 260);
  const tag = apiReason || apiStatus || (statusCode ? `HTTP ${statusCode}` : '');

  if (apiReason === 'API_KEY_INVALID' || /api key not valid|api_key_invalid/i.test(safeMsg)) {
    return 'کلید API سرویس هوش مصنوعی نامعتبر است. لطفاً در تنظیمات سرویس (Settings > Secrets) یا پنل مدیر اصلی کلید معتبر Gemini را بررسی کنید.';
  }
  if (apiStatus === 'PERMISSION_DENIED' || statusCode === 403) {
    return 'دسترسی به سرویس Gemini رد شد (کد ۴۰۳). لطفاً وضعیت فعال بودن کلید API را در تنظیمات (Settings > Secrets) بررسی کنید.';
  }
  if (apiStatus === 'RESOURCE_EXHAUSTED' || statusCode === 429) {
    return 'سهمیه یا محدودیت نرخ درخواست سرویس هوش مصنوعی تمام شده است. چند لحظه بعد دوباره تلاش کنید یا سطح کلید API را ارتقا دهید.';
  }
  if (apiStatus === 'NOT_FOUND' || statusCode === 404) {
    return 'مدل هوش مصنوعی انتخاب‌شده در دسترس نیست. لطفاً در پنل مدیر مدل را روی gemini-helium یا gemini-3.5-flash-lite قرار دهید.';
  }
  if (apiStatus === 'FAILED_PRECONDITION' || /user location is not supported/i.test(safeMsg)) {
    return 'سرویس Gemini در موقعیت جغرافیایی یا شرایط فعلی سرور در دسترس نیست (FAILED_PRECONDITION). می‌توانید از ارائه‌دهنده جایگزین مثل OpenRouter در پنل مدیر استفاده کنید.';
  }
  if (safeMsg && !safeMsg.includes('{"httpMeta"')) {
    return tag ? `${safeMsg} (${tag})` : safeMsg;
  }
  if (apiMessage) {
    return tag ? `${apiMessage.slice(0, 220)} (${tag})` : apiMessage.slice(0, 220);
  }
  return tag
    ? `خطا در ارتباط با سرویس هوش مصنوعی (${tag}). لطفاً مدل و تنظیمات کلید API را بررسی کنید.`
    : 'خطا در ارتباط با سرویس هوش مصنوعی';
}

// Helper: execute built-in Gemini Interactions API
async function callGemini(
  modelInput: string | undefined,
  systemPrompt: string,
  inputText: string,
  expectJson: boolean,
  apiKeyOverride?: string
): Promise<string> {
  const ai = getGeminiClient(apiKeyOverride);
  if (!ai) {
    throw new Error(
      'کلید Gemini تنظیم نشده است. کلید GEMINI_API_KEY را در متغیرهای سرور یا در پنل مدیر (بخش هوش مصنوعی) ثبت کنید.'
    );
  }
  const model = modelInput && ALLOWED_GEMINI_MODELS.has(modelInput) ? modelInput : 'gemini-helium';
  const cleanSystem = systemPrompt.trim();

  if (expectJson) {
    const interaction = await ai.interactions.create({
      model,
      input: inputText,
      ...(cleanSystem ? { system_instruction: cleanSystem } : {}),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            seoTitle: { type: 'string' },
            seoDescription: { type: 'string' },
            ogTitle: { type: 'string' },
            ogDescription: { type: 'string' },
            keywords: { type: 'array', items: { type: 'string' } },
          },
          required: ['seoTitle', 'seoDescription', 'ogTitle', 'ogDescription', 'keywords'],
        },
      },
    });
    return interaction.output_text?.trim() || '{}';
  }

  const interaction = await ai.interactions.create({
    model,
    input: inputText,
    ...(cleanSystem ? { system_instruction: cleanSystem } : {}),
    store: false,
  });
  return interaction.output_text?.trim() || '';
}

// 0. Health Check (for DirectAdmin / cPanel / Liara / Arvan / Docker / Uptime monitors)
app.get('/api/health', async (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'bazarara', timestamp: new Date().toISOString() });
});

// 0a. Client boot flag: tells the browser whether Firebase should be loaded at all.
app.get('/runtime-config.js', async (_req: Request, res: Response) => {
  let firebaseEnabled = process.env.FIREBASE_ENABLED !== 'false';
  try {
    firebaseEnabled = (await getRuntimeConfig()).firebaseEnabled;
  } catch {
    // keep env/default value
  }
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`window.__BAZARARA_FIREBASE_ENABLED__=${firebaseEnabled ? 'true' : 'false'};`);
});

// 0a2. Public runtime config summary (no secrets)
app.get('/api/runtime-config', async (_req: Request, res: Response) => {
  try {
    const cfg = await getRuntimeConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, firebaseEnabled: cfg.firebaseEnabled });
  } catch {
    res.json({ ok: true, firebaseEnabled: process.env.FIREBASE_ENABLED !== 'false' });
  }
});

// 0a3. Protected: enable/disable the Firebase connection for the whole site
app.patch('/api/runtime-config', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  const parsed = runtimeConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'مقدار تنظیمات فایربیس نامعتبر است.' });
    return;
  }
  if ((process.env.FIREBASE_ENABLED || '').trim()) {
    res.status(409).json({
      error: 'متغیر FIREBASE_ENABLED در متغیرهای محیطی سرور تنظیم شده و اولویت دارد.',
    });
    return;
  }
  try {
    const saved = await saveRuntimeFirebaseEnabled(parsed.data.firebaseEnabled);
    res.json({ ok: true, firebaseEnabled: saved.firebaseEnabled });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'ذخیره تنظیمات فایربیس ناموفق بود.',
    });
  }
});

// 0a4. Protected: read the masked AI API config stored on the server
app.get('/api/ai/config', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  try {
    const saved = await getSavedAiConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...maskRuntimeAi(saved) });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'خواندن تنظیمات هوش مصنوعی ناموفق بود.',
    });
  }
});

// 0a5. Protected: save the API key / base URL / model of ANY OpenAI-compatible or Gemini AI
app.patch('/api/ai/config', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  const parsed = aiConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'اطلاعات API هوش مصنوعی نامعتبر است.' });
    return;
  }
  try {
    const existing = await getSavedAiConfig();
    const sameProvider = Boolean(existing && existing.provider === parsed.data.provider);
    const keepExisting = sameProvider && !parsed.data.clearKey;
    const effectiveKey = parsed.data.clearKey
      ? ''
      : parsed.data.apiKey && parsed.data.apiKey.length > 0
        ? parsed.data.apiKey
        : keepExisting
          ? existing?.apiKey || ''
          : '';
    const effectiveBase = (parsed.data.baseUrl ?? '').trim() || (keepExisting ? existing?.baseUrl || '' : '');
    const effectiveModel = (parsed.data.model ?? '').trim() || (keepExisting ? existing?.model || '' : '');

    if (parsed.data.provider === 'custom') {
      if (!effectiveBase || !isSafeExternalAiBaseUrl(effectiveBase)) {
        res.status(400).json({
          error: 'آدرس Base URL سرویس سفارشی باید HTTPS عمومی و معتبر باشد (مثل https://api.deepseek.com/v1).',
        });
        return;
      }
      if (!effectiveKey) {
        res.status(400).json({ error: 'برای سرویس سفارشی، کلید API را وارد کنید.' });
        return;
      }
    }
    if (!parsed.data.clearKey && !effectiveKey) {
      res.status(400).json({ error: 'کلید API را وارد کنید.' });
      return;
    }
    if (effectiveBase && !isSafeExternalAiBaseUrl(effectiveBase)) {
      res.status(400).json({ error: 'آدرس Base URL واردشده معتبر نیست.' });
      return;
    }

    const saved = await saveRuntimeAiConfig({
      provider: parsed.data.provider,
      apiKey: effectiveKey,
      baseUrl: effectiveBase,
      model: effectiveModel,
    });
    res.json({ ok: true, ...maskRuntimeAi(saved.ai) });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'ذخیره تنظیمات هوش مصنوعی ناموفق بود.',
    });
  }
});

// 0b. Firebase-independent backend status (public non-sensitive summary only)
app.get('/api/backend/status', async (_req: Request, res: Response) => {
  try {
    const status = await probeBackendStatus();
    res.json(status);
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'خطا در بررسی وضعیت دیتابیس بک‌اند.',
    });
  }
});

// 0c. Portable PostgreSQL schema SQL (for Neon / Supabase / Iranian host)
app.get('/api/backend/schema.sql', (_req: Request, res: Response) => {
  res.type('text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bazarara-schema.sql"');
  res.send(getPublicSchemaSql());
});

// 0d. Public non-PII storefront bootstrap (used when Firebase is unreachable or in backend-first mode)
app.get('/api/backend/public/bootstrap', async (_req: Request, res: Response) => {
  try {
    const payload = await getPublicBootstrapPayload();
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json(payload);
  } catch (err: unknown) {
    // Return honest unconfigured status (HTTP 200) instead of noisy 503 so clients cleanly use Firebase without console errors.
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.status(200).json({
      ok: false,
      configured: false,
      driver: 'none',
      preferredMode: 'auto',
      siteSettings: null,
      stores: [],
      products: [],
      reason: err instanceof Error ? err.message : 'دیتابیس مستقل پیکربندی نشده است.',
      updatedAt: new Date().toISOString(),
    });
  }
});

// 0e. One-time backend admin claim (active only when BACKEND_ADMIN_TOKEN is unset and unclaimed)
app.post('/api/backend/auth/claim', async (req: Request, res: Response) => {
  // In production, the first admin must be provisioned out-of-band through a
  // deployment secret. Never let an anonymous first visitor claim the panel.
  if (process.env.NODE_ENV === 'production' && !(process.env.BACKEND_ADMIN_TOKEN || '').trim()) {
    res.status(503).json({
      error: 'راه‌اندازی امن مدیر بک‌اند کامل نیست. ابتدا BACKEND_ADMIN_TOKEN را در تنظیمات محرمانه سرور ثبت کنید و سرویس را مجدداً راه‌اندازی کنید.',
    });
    return;
  }
  const rateErr = checkRateLimit('backend_claim', getClientIp(req), 20, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = backendAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' });
    return;
  }
  try {
    const claimed = await claimBackendAdminPassword(parsed.data.secret);
    if (!claimed.ok) {
      res.status(409).json({ error: claimed.error || 'امکان ثبت رمز اولیه وجود ندارد.' });
      return;
    }
    const session = issueBackendSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'خطا در ثبت رمز اولیه مدیریت بک‌اند.',
    });
  }
});

// 0f. Backend admin sign-in (verifies BACKEND_ADMIN_TOKEN or scrypt-hashed claimed password)
app.post('/api/backend/auth/login', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('backend_login', getClientIp(req), 30, 1);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = backendAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'رمز عبور یا توکن مدیریت وارد نشده است.' });
    return;
  }
  try {
    const valid = await verifyBackendAdminSecret(parsed.data.secret);
    if (!valid) {
      res.status(401).json({ error: 'رمز عبور یا توکن BACKEND_ADMIN_TOKEN اشتباه است.' });
      return;
    }
    const session = issueBackendSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'خطا در بررسی ورود مدیریت بک‌اند.',
    });
  }
});

// 0g. Protected: auto-migrate schema on Neon / Supabase / Deployment Host PG
app.post('/api/backend/migrate', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  try {
    const result = await ensureBackendSchema();
    res.json(result);
  } catch (err: unknown) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در ایجاد جداول دیتابیس.',
    });
  }
});

// 0h. Protected: latency ping & full status check
app.post('/api/backend/test', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  try {
    const status = await probeBackendStatus();
    res.json(status);
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'تست اتصال دیتابیس ناموفق بود.',
    });
  }
});

// 0i. Protected: save sync settings (hybrid fallback / backend-first / Iran mode)
app.patch('/api/backend/settings', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  const parsed = backendSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'تنظیمات همگام‌سازی نامعتبر است.' });
    return;
  }
  try {
    const saved = await saveSyncSettings(parsed.data);
    res.json({ ok: true, syncSettings: saved });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'ذخیره تنظیمات همگام‌سازی ناموفق بود.',
    });
  }
});

// 0j. Protected: push marketplace snapshot to independent backend DB
app.post(
  '/api/backend/sync/push',
  express.json({ limit: '12mb' }),
  async (req: Request, res: Response) => {
    if (!(await requireBackendAdmin(req, res))) return;
    const parsed = backendPushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'ساختار داده ارسالی برای همگام‌سازی معتبر نیست.' });
      return;
    }
    try {
      let totalSaved = 0;
      const savedByCollection: Record<string, number> = {};
      for (const [col, records] of Object.entries(parsed.data.collections)) {
        if (!isValidCollectionName(col)) continue;
        const count = await upsertRecords(col, records);
        savedByCollection[col] = count;
        totalSaved += count;
      }
      const syncSettings = await saveSyncSettings({
        lastPushedAt: new Date().toISOString(),
        lastPushCount: totalSaved,
      });
      res.json({
        ok: true,
        totalSaved,
        savedByCollection,
        syncSettings,
        message: `${totalSaved} رکورد با موفقیت در دیتابیس مستقل ذخیره و همگام‌سازی شد.`,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در همگام‌سازی داده‌ها با دیتابیس مستقل.',
      });
    }
  }
);

// 0k. Protected: pull full snapshot from independent backend DB
app.get('/api/backend/sync/pull', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  try {
    const collections: Record<string, Array<{ id: string; data: Record<string, unknown>; updatedAt: string }>> = {};
    let total = 0;
    await Promise.all(
      ALLOWED_COLLECTIONS.map(async (col) => {
        const rows = await listCollectionRecords(col, 1000);
        collections[col] = rows;
        total += rows.length;
      })
    );
    const syncSettings = await saveSyncSettings({
      lastPulledAt: new Date().toISOString(),
    });
    res.json({
      ok: true,
      exportedAt: new Date().toISOString(),
      total,
      collections,
      syncSettings,
    });
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'خطا در دریافت داده‌ها از دیتابیس مستقل.',
    });
  }
});

// 0l. Protected: delete a single record in an allowlisted collection
app.delete('/api/backend/records/:collection/:id', async (req: Request, res: Response) => {
  if (!(await requireBackendAdmin(req, res))) return;
  const col = String(req.params.collection || '');
  const id = sanitizeDocId(String(req.params.id || ''));
  if (!isValidCollectionName(col) || !id) {
    res.status(400).json({ error: 'نام کالکشن یا شناسه رکورد نامعتبر است.' });
    return;
  }
  try {
    const deleted = await deleteSingleRecord(col, id);
    res.json({ ok: deleted });
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'حذف رکورد ناموفق بود.',
    });
  }
});

// Integration availability status (booleans only)
app.get('/api/integrations/status', async (_req: Request, res: Response) => {
  const savedAi = await getSavedAiConfig();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    gemini: Boolean(process.env.GEMINI_API_KEY) || Boolean(savedKeyFor(savedAi, 'gemini')),
    openai: Boolean(process.env.OPENAI_API_KEY) || Boolean(savedKeyFor(savedAi, 'openai')),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY) || Boolean(savedKeyFor(savedAi, 'openrouter')),
    customAi:
      Boolean(process.env.CUSTOM_AI_API_KEY && process.env.CUSTOM_AI_BASE_URL) ||
      Boolean(
        savedAi && savedAi.provider === 'custom' && savedAi.apiKey && savedAi.baseUrl
      ),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    zarinpal: Boolean(process.env.ZARINPAL_MERCHANT_ID),
    kavenegar: Boolean(process.env.KAVENEGAR_API_KEY),
    zarinpalSandbox: process.env.ZARINPAL_SANDBOX !== 'false',
    appUrl: process.env.APP_URL || '',
  });
});

// Multi-provider AI assistant endpoint with rate limiting and fallback
app.post('/api/ai/assistant', async (req: Request, res: Response) => {
  const parsed = aiRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    res.status(400).json({ error: firstIssue || 'ورودی نامعتبر است. لطفاً متن خود را بررسی کنید.' });
    return;
  }

  const {
    mode,
    prompt,
    context,
    provider = 'gemini',
    model,
    systemPrompt,
    fallbackToGemini = true,
  } = parsed.data;

  const cleanPrompt = prompt.trim();
  if (cleanPrompt.length < 1) {
    res.status(400).json({ error: 'لطفاً متن پیام خود را وارد کنید.' });
    return;
  }

  const serverMaxPromptLength = Math.max(50, Math.min(
    Number.parseInt(process.env.AI_MAX_PROMPT_LENGTH || '1600', 10) || 1600,
    2000
  ));
  if (cleanPrompt.length > serverMaxPromptLength) {
    res.status(400).json({
      error: `طول پیام بیشتر از حد مجاز سرور (${serverMaxPromptLength} کاراکتر) است.`,
    });
    return;
  }

  // Enforce request budgets on the server. Client-supplied limits are untrusted.
  const enforcedDailyLimit = Math.max(1, Math.min(
    Number.parseInt(process.env.AI_DAILY_LIMIT_PER_IP || '20', 10) || 20,
    100
  ));
  const enforcedCooldownSec = Math.max(2, Math.min(
    Number.parseInt(process.env.AI_REQUEST_COOLDOWN_SEC || '4', 10) || 4,
    300
  ));
  const rateErr = checkRateLimit('ai_assistant', getClientIp(req), enforcedDailyLimit, enforcedCooldownSec);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }

  const resolvedSystemPrompt = systemPrompt?.trim() || DEFAULT_PROMPTS[mode];
  const inputText = context ? `اطلاعات زمینه:\n${context}\n\nدرخواست:\n${prompt}` : prompt;
  const expectJson = mode === 'seo_meta';
  const savedAi = await getSavedAiConfig();

  const runProvider = async (target: 'gemini' | 'openai' | 'openrouter' | 'custom'): Promise<string> => {
    const savedKey = savedKeyFor(savedAi, target);
    const savedModel = savedAi && savedAi.provider === target ? savedAi.model : '';
    const effectiveModel = model || savedModel || '';
    if (target === 'gemini') {
      const key = savedKey || process.env.GEMINI_API_KEY || '';
      if (!key) {
        throw Object.assign(
          new Error('کلید Gemini تنظیم نشده است. کلید GEMINI_API_KEY را در سرور یا پنل مدیر ثبت کنید.'),
          { status: 503 }
        );
      }
      return callGemini(effectiveModel || undefined, resolvedSystemPrompt, inputText, expectJson, key);
    }
    if (target === 'openai') {
      const key = savedKey || process.env.OPENAI_API_KEY;
      if (!key) throw Object.assign(new Error('متغیر OPENAI_API_KEY در سرور تنظیم نشده است.'), { status: 503 });
      return callOpenAiCompatible(
        'https://api.openai.com/v1',
        key,
        effectiveModel || 'gpt-4o-mini',
        resolvedSystemPrompt,
        inputText,
        expectJson
      );
    }
    if (target === 'openrouter') {
      const key = savedKey || process.env.OPENROUTER_API_KEY;
      if (!key) throw Object.assign(new Error('متغیر OPENROUTER_API_KEY در سرور تنظیم نشده است.'), { status: 503 });
      return callOpenAiCompatible(
        'https://openrouter.ai/api/v1',
        key,
        effectiveModel || 'google/gemini-2.5-flash',
        resolvedSystemPrompt,
        inputText,
        expectJson
      );
    }
    const key = savedKey || process.env.CUSTOM_AI_API_KEY;
    // Never forward a server API key to a caller-supplied host. Base URL comes only from trusted server config.
    const baseUrl = (savedAi?.provider === 'custom' ? savedAi.baseUrl : '') || process.env.CUSTOM_AI_BASE_URL || '';
    if (!key || !baseUrl) {
      throw Object.assign(new Error('کلید و آدرس API سفارشی تنظیم نشده‌اند. آن‌ها را در پنل مدیر (بخش هوش مصنوعی) ثبت کنید.'), { status: 503 });
    }
    return callOpenAiCompatible(
      baseUrl,
      key,
      effectiveModel || 'gpt-4o-mini',
      resolvedSystemPrompt,
      inputText,
      expectJson
    );
  };

  try {
    let text = '';
    let usedProvider: string = provider;
    try {
      text = await runProvider(provider);
    } catch (primaryErr) {
      if (provider !== 'gemini' && fallbackToGemini && (process.env.GEMINI_API_KEY || savedKeyFor(savedAi, 'gemini'))) {
        text = await runProvider('gemini');
        usedProvider = 'gemini (fallback)';
      } else {
        throw primaryErr;
      }
    }

    if (expectJson) {
      const cleaned = (text || '{}')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      let parsedJson: Record<string, unknown> = {};
      try {
        parsedJson = JSON.parse(cleaned) as Record<string, unknown>;
      } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) {
          parsedJson = JSON.parse(match[0]) as Record<string, unknown>;
        } else {
          throw new Error('پاسخ هوش مصنوعی قالب JSON معتبر نداشت. لطفاً دوباره تلاش کنید.');
        }
      }
      res.json({ mode, provider: usedProvider, result: parsedJson, text: cleaned });
      return;
    }
    res.json({ mode, provider: usedProvider, text });
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    const message = extractUpstreamErrorMessage(err);
    console.error('[AI assistant error]', status || '', message);
    res.status(status === 503 ? 503 : 502).json({ error: message });
  }
});

// 2a-2. Hardened Digikala Product Importer (strict host/ID validation + hardcoded API endpoint)
function extractDigikalaProductId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (/^\d{4,12}$/.test(trimmed)) return trimmed;
  const directCode = trimmed.match(/^dkp-(\d{4,12})$/i);
  if (directCode) return directCode[1];
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = new Set(['digikala.com', 'www.digikala.com', 'm.digikala.com']);
    if (!allowedHosts.has(host)) return null;
    const pathMatch = parsed.pathname.match(/\/dkp-(\d{4,12})(?:\/|$)/i) ||
      parsed.pathname.match(/\/product\/(\d{4,12})(?:\/|$)/i);
    return pathMatch ? pathMatch[1] : null;
  } catch {
    return null;
  }
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pickSafeDigikalaImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('https://')) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith('digikala.com') || host.endsWith('dkstatics-public.digikala.com') || host.endsWith('digikala.ir')) {
      return parsed.toString().slice(0, 1000);
    }
    return '';
  } catch {
    return '';
  }
}

function extractImageUrlFromObj(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const record = obj as { url?: unknown };
  if (Array.isArray(record.url) && typeof record.url[0] === 'string') {
    return pickSafeDigikalaImageUrl(record.url[0]);
  }
  return pickSafeDigikalaImageUrl(record.url);
}

app.post('/api/vendors/import-digikala', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('digikala_import', getClientIp(req), 40, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }

  const parsed = digikalaImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'لینک دیجیکالا نامعتبر است.' });
    return;
  }

  const productId = extractDigikalaProductId(parsed.data.url);
  if (!productId) {
    res.status(400).json({
      error: 'لینک معتبر محصول دیجیکالا وارد کنید (مثال: https://www.digikala.com/product/dkp-12345678/... یا dkp-12345678).',
    });
    return;
  }

  const endpoints = [
    `https://api.digikala.com/v2/product/${productId}/`,
    `https://api.digikala.com/v1/product/${productId}/`,
  ];

  let productPayload: Record<string, unknown> | null = null;
  let lastStatus = 0;

  for (const endpoint of endpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.5',
          'User-Agent': 'Mozilla/5.0 (compatible; BazarAraImporter/1.0)',
        },
      });
      lastStatus = resp.status;
      if (!resp.ok) continue;
      const text = await resp.text();
      if (text.length > 2_500_000) continue;
      const json = JSON.parse(text) as { data?: { product?: Record<string, unknown> } };
      if (json?.data?.product && typeof json.data.product === 'object') {
        productPayload = json.data.product;
        break;
      }
    } catch {
      continue;
    }
  }

  if (!productPayload) {
    res.status(lastStatus === 404 ? 404 : 502).json({
      error:
        lastStatus === 404
          ? `محصولی با شناسه dkp-${productId} در دیجیکالا یافت نشد.`
          : 'دریافت اطلاعات از سرور دیجیکالا موقتاً ممکن نشد. ممکن است IP سرور محدود شده باشد یا بعداً دوباره تلاش کنید.',
    });
    return;
  }

  const title = stripHtmlTags(String(productPayload.title_fa || productPayload.title_en || '')).slice(0, 200);
  if (title.length < 2) {
    res.status(502).json({ error: 'عنوان محصول در پاسخ دیجیکالا یافت نشد.' });
    return;
  }

  const brandObj = productPayload.brand as { title_fa?: unknown; title_en?: unknown } | undefined;
  const brand = stripHtmlTags(String(brandObj?.title_fa || brandObj?.title_en || '')).slice(0, 80);

  const catObj = productPayload.category as { title_fa?: unknown } | undefined;
  const category = stripHtmlTags(String(catObj?.title_fa || '')).slice(0, 80);

  const defaultVariant = productPayload.default_variant as {
    price?: { selling_price?: unknown; rrp_price?: unknown };
    stock?: unknown;
  } | undefined;
  const variants = Array.isArray(productPayload.variants)
    ? (productPayload.variants as Array<{
        price?: { selling_price?: unknown; rrp_price?: unknown };
        color?: { title?: unknown; hex_code?: unknown };
      }>)
    : [];

  const priceObj = defaultVariant?.price || variants[0]?.price;
  const sellingRial = Number(priceObj?.selling_price || 0);
  const rrpRial = Number(priceObj?.rrp_price || 0);
  const priceToman = Number.isFinite(sellingRial) && sellingRial > 0 ? Math.round(sellingRial / 10) : 0;
  const compareAtToman =
    Number.isFinite(rrpRial) && rrpRial > sellingRial ? Math.round(rrpRial / 10) : 0;

  const imagesObj = productPayload.images as { main?: unknown; list?: unknown } | undefined;
  const mainImage = extractImageUrlFromObj(imagesObj?.main);
  const rawList = Array.isArray(imagesObj?.list) ? imagesObj!.list : [];
  const galleryUrls: string[] = [];
  for (const item of rawList) {
    const safeUrl = extractImageUrlFromObj(item);
    if (safeUrl && safeUrl !== mainImage && !galleryUrls.includes(safeUrl)) {
      galleryUrls.push(safeUrl);
    }
    if (galleryUrls.length >= 4) break;
  }

  // Extract unique color swatches
  const colors: { name: string; hex: string }[] = [];
  const seenColor = new Set<string>();
  const rawColors = Array.isArray(productPayload.colors)
    ? (productPayload.colors as Array<{ title?: unknown; hex_code?: unknown }>)
    : variants.map((v) => v.color).filter(Boolean) as Array<{ title?: unknown; hex_code?: unknown }>;
  for (const c of rawColors) {
    const name = stripHtmlTags(String(c?.title || '')).slice(0, 40);
    const hexRaw = String(c?.hex_code || '').trim();
    const hex = /^#[0-9a-fA-F]{6}$/.test(hexRaw) ? hexRaw.toUpperCase() : '#1F2937';
    if (name && !seenColor.has(name)) {
      seenColor.add(name);
      colors.push({ name, hex });
    }
    if (colors.length >= 12) break;
  }

  // Extract specs (up to 16 concise entries)
  const specs: { title: string; value: string }[] = [];
  const rawSpecs = Array.isArray(productPayload.specifications)
    ? (productPayload.specifications as Array<{
        attributes?: Array<{ title?: unknown; values?: unknown }>;
      }>)
    : [];
  for (const group of rawSpecs) {
    const attrs = Array.isArray(group?.attributes) ? group.attributes : [];
    for (const attr of attrs) {
      const sTitle = stripHtmlTags(String(attr?.title || '')).slice(0, 60);
      const sVal = Array.isArray(attr?.values)
        ? stripHtmlTags(attr.values.map((v) => String(v || '')).join('، ')).slice(0, 140)
        : stripHtmlTags(String(attr?.values || '')).slice(0, 140);
      if (sTitle && sVal) {
        specs.push({ title: sTitle, value: sVal });
      }
      if (specs.length >= 16) break;
    }
    if (specs.length >= 16) break;
  }

  const reviewObj = productPayload.review as { description?: unknown } | undefined;
  const expertObj = productPayload.expert_reviews as { description?: unknown } | undefined;
  const specSummary = specs.slice(0, 6).map((s) => `${s.title}: ${s.value}`).join('\n');
  const rawDesc = String(reviewObj?.description || expertObj?.description || '');
  const description = stripHtmlTags(rawDesc || specSummary || `${title}${brand ? ` برند ${brand}` : ''}`).slice(0, 3800);

  const ratingObj = productPayload.rating as { rate?: unknown } | undefined;
  const rawRate = Number(ratingObj?.rate || 0);
  const rating = Number.isFinite(rawRate) && rawRate > 0 ? Math.min(5, Math.max(1, Number((rawRate > 5 ? rawRate / 20 : rawRate).toFixed(1)))) : 4.7;

  const statusStr = String(productPayload.status || '').toLowerCase();
  const availabilityLabel = statusStr === 'marketable' ? 'in_stock' : statusStr === 'coming_soon' ? 'coming_soon' : 'out_of_stock';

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
      imageUrl: mainImage || galleryUrls[0] || '',
      galleryUrls,
      colors,
      specs,
      stock: availabilityLabel === 'in_stock' ? 10 : 0,
      rating,
      availabilityLabel,
    },
  });
});

// 2b. Test AI Provider Connectivity from Super Admin
app.post('/api/ai/test', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('ai_test', getClientIp(req), 15, 3);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = aiTestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'اطلاعات تست نامعتبر است.' });
    return;
  }
  if (!(await requireBackendAdmin(req, res))) return;
  const { provider, model } = parsed.data;
  const savedAi = await getSavedAiConfig();
  const savedKey = savedKeyFor(savedAi, provider);
  const savedModel = savedAi && savedAi.provider === provider ? savedAi.model : '';
  const effectiveModel = model || savedModel || '';
  try {
    let text = '';
    if (provider === 'gemini') {
      const key = savedKey || process.env.GEMINI_API_KEY || '';
      if (!key) {
        res.status(503).json({ error: 'کلید Gemini در سرور یا پنل مدیر تنظیم نشده است.' });
        return;
      }
      text = await callGemini(effectiveModel || undefined, 'فقط بنویس: متصل شد.', 'تست اتصال', false, key);
    } else if (provider === 'openai') {
      const key = savedKey || process.env.OPENAI_API_KEY;
      if (!key) {
        res.status(503).json({ error: 'متغیر OPENAI_API_KEY در متغیرهای سرور تنظیم نشده است.' });
        return;
      }
      text = await callOpenAiCompatible('https://api.openai.com/v1', key, effectiveModel || 'gpt-4o-mini', 'فقط بنویس: متصل شد.', 'تست', false);
    } else if (provider === 'openrouter') {
      const key = savedKey || process.env.OPENROUTER_API_KEY;
      if (!key) {
        res.status(503).json({ error: 'متغیر OPENROUTER_API_KEY در متغیرهای سرور تنظیم نشده است.' });
        return;
      }
      text = await callOpenAiCompatible('https://openrouter.ai/api/v1', key, effectiveModel || 'google/gemini-2.5-flash', 'فقط بنویس: متصل شد.', 'تست', false);
    } else {
      const key = savedKey || process.env.CUSTOM_AI_API_KEY;
      const base = (savedAi?.provider === 'custom' ? savedAi.baseUrl : '') || process.env.CUSTOM_AI_BASE_URL || '';
      if (!key || !base) {
        res.status(503).json({ error: 'کلید و آدرس API سفارشی در سرور یا پنل مدیر تنظیم نشده‌اند.' });
        return;
      }
      text = await callOpenAiCompatible(base, key, effectiveModel || 'gpt-4o-mini', 'فقط بنویس: متصل شد.', 'تست', false);
    }
    res.json({ ok: true, message: `اتصال به ${provider} موفق بود. پاسخ: ${text.slice(0, 60)}` });
  } catch (err: unknown) {
    const message = extractUpstreamErrorMessage(err);
    console.error('[AI test error]', message);
    res.status(502).json({ error: message });
  }
});

// Telegram Bot API integration
app.post('/api/integrations/telegram/send', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('telegram_send', getClientIp(req), 30, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = telegramSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'اطلاعات پیام تلگرام نامعتبر است.' });
    return;
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    res.status(503).json({
      configured: false,
      error:
        'متغیر TELEGRAM_BOT_TOKEN هنوز در سرور (Settings > Secrets یا تنظیمات هاست) وارد نشده است.',
    });
    return;
  }

  try {
    const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
    const tgRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: parsed.data.chatId,
        text: parsed.data.message,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const data = (await tgRes.json()) as { ok?: boolean; description?: string };
    if (!tgRes.ok || !data.ok) {
      res.status(502).json({ error: data.description || 'ارسال پیام توسط API تلگرام ناموفق بود.' });
      return;
    }
    res.json({ ok: true, message: 'پیام با موفقیت از طریق ربات تلگرام ارسال شد.' });
  } catch {
    res.status(502).json({ error: 'عدم دسترسی به سرورهای تلگرام. اتصال شبکه را بررسی کنید.' });
  }
});

// ZarinPal payment gateway integration
app.post('/api/integrations/payment/initiate', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('payment_init', getClientIp(req), 40, 2);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = paymentInitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'اطلاعات پرداخت نامعتبر است.' });
    return;
  }

  const merchantId = process.env.ZARINPAL_MERCHANT_ID;
  if (!merchantId) {
    res.status(503).json({
      configured: false,
      error:
        'متغیر ZARINPAL_MERCHANT_ID هنوز تنظیم نشده است. سفارش با وضعیت «در انتظار پرداخت» ثبت شد تا پس از افزودن مرچنت کد، اتصال مستقیم بانکی فعال شود.',
    });
    return;
  }

  try {
    const configuredOrigin = process.env.APP_URL
      ? new URL(process.env.APP_URL).origin
      : `${req.protocol}://${req.get('host')}`;
    const callbackOrigin = new URL(parsed.data.callbackUrl).origin;
    if (callbackOrigin !== configuredOrigin) {
      res.status(400).json({ error: 'آدرس بازگشت پرداخت باید روی دامنه اصلی بازارآرا باشد.' });
      return;
    }
  } catch {
    res.status(400).json({ error: 'آدرس بازگشت پرداخت معتبر نیست.' });
    return;
  }

  // Environment configuration is authoritative; never let a browser select production/sandbox mode.
  const isSandbox = (process.env.ZARINPAL_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const endpoint = isSandbox
    ? 'https://sandbox.zarinpal.com/pg/v4/payment/request.json'
    : 'https://payment.zarinpal.com/pg/v4/payment/request.json';
  const startPayBase = isSandbox
    ? 'https://sandbox.zarinpal.com/pg/StartPay/'
    : 'https://payment.zarinpal.com/pg/StartPay/';

  try {
    const zpRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: parsed.data.amount * 10,
        description: `${parsed.data.description} (${parsed.data.orderId})`,
        callback_url: parsed.data.callbackUrl,
        metadata: parsed.data.mobile ? { mobile: parsed.data.mobile } : undefined,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const result = (await zpRes.json()) as { data?: { code?: number; authority?: string }; errors?: { message?: string } };
    if (result.data?.code === 100 && result.data.authority) {
      res.json({
        ok: true,
        authority: result.data.authority,
        paymentUrl: `${startPayBase}${encodeURIComponent(result.data.authority)}`,
      });
      return;
    }
    res.status(502).json({ error: result.errors?.message || 'درگاه پرداخت درخواست را رد کرد.' });
  } catch {
    res.status(502).json({ error: 'عدم دسترسی به درگاه پرداخت زرین‌پال.' });
  }
});

// Kavenegar SMS integration
app.post('/api/integrations/sms/send', async (req: Request, res: Response) => {
  const rateErr = checkRateLimit('sms_send', getClientIp(req), 20, 3);
  if (rateErr) {
    res.status(429).json({ error: rateErr });
    return;
  }
  const parsed = smsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'اطلاعات پیامک نامعتبر است.' });
    return;
  }

  const apiKey = process.env.KAVENEGAR_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      configured: false,
      error: 'متغیر KAVENEGAR_API_KEY هنوز در تنظیمات سرور وارد نشده است.',
    });
    return;
  }

  try {
    const params = new URLSearchParams({
      receptor: parsed.data.receptor,
      message: parsed.data.message,
    });
    if (parsed.data.sender) {
      params.set('sender', parsed.data.sender);
    }
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/sms/send.json`;
    const smsRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(12000),
    });
    const data = (await smsRes.json()) as { return?: { status?: number; message?: string } };
    if (!smsRes.ok || data.return?.status !== 200) {
      res.status(502).json({ error: data.return?.message || 'ارسال پیامک ناموفق بود.' });
      return;
    }
    res.json({ ok: true, message: 'پیامک با موفقیت ارسال شد.' });
  } catch {
    res.status(502).json({ error: 'عدم دسترسی به سرویس پیامک کاوه‌نگار.' });
  }
});

// SEO & discovery endpoints are generated from the live public catalog (never demo IDs).
interface LiveSeoProduct {
  id: string;
  title?: string;
  slug?: string;
  category?: string;
  brand?: string;
  storeName?: string;
  price?: number;
  compareAtPrice?: number;
  storeId?: string;
  description?: string;
  imageUrl?: string;
  stock?: number;
  availabilityLabel?: string;
  updatedAt?: unknown;
  status?: string;
}
interface LiveSeoCatalog {
  categories: string[];
  products: LiveSeoProduct[];
  stores: Array<{ id?: string; name?: string; slug?: string; city?: string; category?: string }>;
  settings: Record<string, unknown>;
}

function liveProductPricing(product: LiveSeoProduct, settings: Record<string, unknown>) {
  const campaigns = Array.isArray(settings.campaigns) ? settings.campaigns as PromotionCampaign[] : [];
  return getProductPricing(product as unknown as Product, campaigns);
}

function getRequestOrigin(req: Request): string {
  try {
    const configured = (process.env.APP_URL || '').trim();
    if (configured) return new URL(configured).origin;
    return `${req.protocol}://${req.get('host')}`.replace(/\/$/, '');
  } catch {
    return '';
  }
}

function escapeXml(value: unknown): string {
  return String(value ?? '').replace(/[<>&'\"]/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;',
  })[char] || char);
}

function plainText(value: unknown, limit = 300): string {
  return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

async function loadLiveSeoCatalog(): Promise<LiveSeoCatalog> {
  try {
    const payload = await getPublicBootstrapPayload();
    const categories = new Set<string>();
    const products: LiveSeoProduct[] = [];
    for (const raw of payload.products || []) {
      const p = raw as Record<string, unknown>;
      if (typeof p.category === 'string' && p.category.trim()) categories.add(p.category.trim());
      if (typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(p.id)) {
        products.push({
          id: p.id,
          title: typeof p.title === 'string' ? p.title : undefined,
          slug: typeof p.slug === 'string' ? p.slug : undefined,
          category: typeof p.category === 'string' ? p.category : undefined,
          brand: typeof p.brand === 'string' ? p.brand : undefined,
          storeName: typeof p.storeName === 'string' ? p.storeName : undefined,
          price: Number.isFinite(Number(p.price)) ? Number(p.price) : undefined,
          compareAtPrice: Number.isFinite(Number(p.compareAtPrice)) ? Number(p.compareAtPrice) : undefined,
          storeId: typeof p.storeId === 'string' ? p.storeId : undefined,
          description: typeof p.description === 'string' ? p.description : undefined,
          imageUrl: typeof p.imageUrl === 'string' ? p.imageUrl : undefined,
          stock: Number.isFinite(Number(p.stock)) ? Number(p.stock) : undefined,
          availabilityLabel: typeof p.availabilityLabel === 'string' ? p.availabilityLabel : undefined,
          updatedAt: p.updatedAt,
          status: typeof p.status === 'string' ? p.status : undefined,
        });
      }
    }
    const stores = (payload.stores || []).map((raw) => {
      const store = raw as Record<string, unknown>;
      return {
        id: typeof store.id === 'string' ? store.id : undefined,
        name: typeof store.name === 'string' ? store.name : undefined,
        slug: typeof store.slug === 'string' ? store.slug : undefined,
        city: typeof store.city === 'string' ? store.city : undefined,
        category: typeof store.category === 'string' ? store.category : undefined,
      };
    });
    return {
      categories: Array.from(categories).sort((a, b) => a.localeCompare(b, 'fa')),
      products: products.slice(0, 500),
      stores: stores.slice(0, 200),
      settings: payload.siteSettings || {},
    };
  } catch {
    return { categories: [], products: [], stores: [], settings: {} };
  }
}

// A short-lived shared cache avoids one database bootstrap read for every crawler request.
let liveSeoCatalogCache: { expiresAt: number; value: LiveSeoCatalog } | null = null;
let liveSeoCatalogPending: Promise<LiveSeoCatalog> | null = null;
async function readLiveSeoCatalog(): Promise<LiveSeoCatalog> {
  const now = Date.now();
  if (liveSeoCatalogCache && liveSeoCatalogCache.expiresAt > now) return liveSeoCatalogCache.value;
  if (!liveSeoCatalogPending) {
    liveSeoCatalogPending = loadLiveSeoCatalog().then((value) => {
      liveSeoCatalogCache = { value, expiresAt: Date.now() + 30_000 };
      return value;
    }).finally(() => { liveSeoCatalogPending = null; });
  }
  return liveSeoCatalogPending;
}

function buildLlmsContent(origin: string, full: boolean, live: LiveSeoCatalog): string {
  const safeOrigin = origin || '';
  const abs = (p: string) => (safeOrigin ? `${safeOrigin}${p}` : p);
  const siteName = plainText(live.settings.siteName || 'بازارآرا', 80);
  const tagline = plainText(live.settings.siteTagline || 'بازار آنلاین چندفروشندگی فارسی', 180);
  const freeShip = Number(live.settings.freeShippingThreshold ?? 1500000);
  const freeShipText = freeShip > 0
    ? `ارسال رایگان برای سفارش‌های بالای ${freeShip.toLocaleString('fa-IR')} تومان.`
    : 'هزینه ارسال در مرحله تسویه حساب محاسبه و نمایش داده می‌شود.';

  const catLines = live.categories.map((cat) =>
    `- [${cat}](${abs(`/?category=${encodeURIComponent(cat)}`)})`
  );
  const productLines = live.products.slice(0, full ? 200 : 30).map((product) => {
    const title = plainText(product.title || product.id, 120);
    const currentPrice = product.price !== undefined ? liveProductPricing(product, live.settings).finalPrice : undefined;
    const details = [product.brand, product.category, currentPrice ? `${currentPrice.toLocaleString('fa-IR')} تومان` : undefined]
      .filter(Boolean).map((item) => plainText(item, 80)).join(' · ');
    return `- [${title}](${abs(`/?product=${encodeURIComponent(product.id)}`)})${details ? `: ${details}` : ''}`;
  });
  const storeLines = live.stores.slice(0, full ? 100 : 20).map((store) => {
    const name = plainText(store.name || store.id || '', 80);
    const city = store.city ? ` (${plainText(store.city, 40)})` : '';
    return name ? `- [${name}](${abs('/stores')})${city}` : '';
  }).filter(Boolean);

  const summary = [
    `# ${siteName} (BazarAra)`,
    '',
    `> ${tagline}. بازارآرا یک بازار آنلاین چندفروشندگی فارسی با فروشگاه‌های معتبر، مقایسه قیمت و مشخصات، پرداخت و پیگیری سفارش و دستیار خرید هوشمند است.`,
    '',
    '## Main Pages',
    `- [صفحه اصلی و کاتالوگ محصولات](${abs('/')}): مرور محصولات منتشرشده، جستجو و فیلتر پیشرفته`,
    `- [فروشگاه‌های فعال](${abs('/stores')}): فهرست فروشگاه‌های تاییدشده و مشخصات هر غرفه`,
    `- [ثبت‌نام فروشندگان](${abs('/sell')}): راهنما و فرم درخواست همکاری برای فروشندگان`,
    `- [دستیار خرید هوشمند](${abs('/ai')}): مشاوره خرید و مقایسه کالاها بر اساس بودجه و نیاز`,
    `- [نقشه سایت XML](${abs('/sitemap.xml')}): فهرست رسمی صفحات عمومی برای موتورهای جستجو`,
    `- [نسخه کامل راهنما](${abs('/llms-full.txt')}): فهرست گسترده‌تر محصولات و فروشگاه‌ها`,
    '',
    '## Shipping, Returns & Public Policies',
    `- ارسال و تحویل: ${freeShipText} ارسال به سراسر ایران انجام می‌شود.`,
    '- بازگشت کالا و اصالت: بررسی وضعیت کالا، شرایط اصالت و امکان پیگیری سفارش بر اساس قوانین هر فروشگاه و پلتفرم انجام می‌شود.',
    '- حریم خصوصی و دسترسی: اطلاعات حساب‌های کاربری، سفارش‌های خصوصی و پنل‌های مدیریتی عمومی نیستند.',
    '',
    '## Categories',
    ...(catLines.length ? catLines : [`- [مشاهده همه محصولات](${abs('/')})`]),
    '',
    '## Published Products',
    ...(productLines.length ? productLines : [`- [مشاهده کاتالوگ زنده محصولات](${abs('/')})`]),
    '',
  ].join('\n');

  if (!full) return summary;
  return [
    summary,
    '## Active Stores',
    ...(storeLines.length ? storeLines : [`- [مشاهده فروشگاه‌های فعال](${abs('/stores')})`]),
    '',
    '## Content Accuracy',
    '- قیمت، موجودی، تخفیف و وضعیت ارسال ممکن است در هر لحظه تغییر کنند؛ پیش از خرید، اطلاعات صفحهٔ محصول و سبد خرید ملاک است.',
    '- امتیازها، فروش و تضمین‌های تجاری فقط بر اساس داده‌های معتبر و قابل‌راستی‌آزمایی منتشر می‌شوند.',
    '',
  ].join('\n');
}

app.get('/robots.txt', (req: Request, res: Response) => {
  const origin = getRequestOrigin(req);
  const aiBots = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'Google-Extended', 'PerplexityBot', 'ClaudeBot', 'Applebot-Extended', 'Bingbot'];
  const aiRules = aiBots.map((bot) => `User-agent: ${bot}\nAllow: /\nDisallow: /api/\nDisallow: /sistanwolf\nDisallow: /frooshandeghan\nDisallow: /orders`).join('\n\n');
  res.type('text/plain; charset=utf-8');
  res.send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /sistanwolf\nDisallow: /frooshandeghan\nDisallow: /orders\n\n${aiRules}\n\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`);
});

app.get('/llms.txt', async (req: Request, res: Response) => {
  const live = await readLiveSeoCatalog();
  res.type('text/plain; charset=utf-8');
  res.send(buildLlmsContent(getRequestOrigin(req), false, live));
});

app.get('/llms-full.txt', async (req: Request, res: Response) => {
  const live = await readLiveSeoCatalog();
  res.type('text/plain; charset=utf-8');
  res.send(buildLlmsContent(getRequestOrigin(req), true, live));
});

function seoLastModified(value: unknown, fallback: string): string {
  let date: Date | null = null;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) date = parsed;
  } else if (value && typeof value === 'object') {
    const candidate = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    try {
      if (typeof candidate.toDate === 'function') date = candidate.toDate();
      else if (typeof candidate.seconds === 'number') date = new Date(candidate.seconds * 1000);
      else if (typeof candidate._seconds === 'number') date = new Date(candidate._seconds * 1000);
    } catch { date = null; }
  }
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : fallback;
}

app.get('/sitemap.xml', async (req: Request, res: Response) => {
  const origin = getRequestOrigin(req);
  if (!origin) {
    res.status(503).type('text/plain').send('Set APP_URL to the canonical public website URL before publishing the sitemap.');
    return;
  }
  const now = new Date().toISOString().slice(0, 10);
  const live = await readLiveSeoCatalog();
  const categoryEntries = live.categories.map((category) =>
    `  <url><loc>${escapeXml(`${origin}/?category=${encodeURIComponent(category)}`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>0.75</priority></url>`
  ).join('\n');
  const productEntries = live.products.map((product) => {
    const lastmod = seoLastModified(product.updatedAt, now);
    return `  <url><loc>${escapeXml(`${origin}/?product=${encodeURIComponent(product.id)}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`;
  }).join('\n');
  res.type('application/xml; charset=utf-8');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${escapeXml(`${origin}/`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n  <url><loc>${escapeXml(`${origin}/stores`)}</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>\n  <url><loc>${escapeXml(`${origin}/sell`)}</loc><lastmod>${now}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>\n  <url><loc>${escapeXml(`${origin}/ai`)}</loc><lastmod>${now}</lastmod><changefreq>weekly</changefreq><priority>0.5</priority></url>\n${categoryEntries}${categoryEntries ? '\n' : ''}${productEntries}\n</urlset>`);
});

// JSON 404 catch-all for unknown API routes
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'مسیر درخواست‌شده در API یافت نشد.' });
});

// Global error handler (returns 400 on malformed JSON and never leaks internal stack traces)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: 'قالب درخواست JSON نامعتبر است.' });
    return;
  }
  console.error('Unhandled server error:', err instanceof Error ? err.message : String(err));
  if (res.headersSent) return;
  res.status(500).json({ error: 'خطای داخلی سرور. لطفاً دوباره تلاش کنید.' });
});

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] || char);
}

function escapeHtmlAttribute(value: unknown): string {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function upsertHtmlMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta(?=[^>]*\\b${attr}\\s*=\\s*[\\"']${escapedKey}[\\"'])[^>]*>`, 'i');
  const tag = `<meta ${attr}="${escapeHtmlAttribute(key)}" content="${escapeHtmlAttribute(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

function buildServerJsonLd(origin: string, siteName: string, description: string, product?: LiveSeoProduct, canonical?: string, campaigns: PromotionCampaign[] = []): string {
  const graph: Record<string, unknown>[] = [
    { '@type': 'Organization', '@id': `${origin}/#organization`, name: siteName, url: `${origin}/`, description, areaServed: 'IR' },
    { '@type': 'WebSite', '@id': `${origin}/#website`, name: siteName, url: `${origin}/`, inLanguage: 'fa-IR', publisher: { '@id': `${origin}/#organization` }, potentialAction: { '@type': 'SearchAction', target: `${origin}/?q={search_term_string}`, 'query-input': 'required name=search_term_string' } },
  ];
  if (product && canonical) {
    const image = product.imageUrl
      ? (product.imageUrl.startsWith('/') ? `${origin}${product.imageUrl}` : /^https:\/\//i.test(product.imageUrl) ? product.imageUrl : undefined)
      : undefined;
    graph.push({
      '@type': 'Product',
      name: plainText(product.title || product.id, 150),
      sku: product.id,
      description: plainText(product.description, 500),
      category: product.category,
      brand: product.brand ? { '@type': 'Brand', name: plainText(product.brand, 80) } : undefined,
      image,
      offers: product.price && product.price > 0 ? {
        '@type': 'Offer', url: canonical, priceCurrency: 'IRR', price: product.price * 10,
        availability: product.stock !== undefined && product.stock <= 0
          ? 'https://schema.org/OutOfStock'
          : product.availabilityLabel === 'preorder' || product.availabilityLabel === 'coming_soon'
            ? 'https://schema.org/PreOrder'
            : 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
      } : undefined,
    });
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'صفحه اصلی', item: `${origin}/` },
        ...(product.category ? [{ '@type': 'ListItem', position: 2, name: product.category, item: `${origin}/?category=${encodeURIComponent(product.category)}` }] : []),
        { '@type': 'ListItem', position: product.category ? 3 : 2, name: plainText(product.title || product.id, 150), item: canonical },
      ],
    });
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

async function renderSearchFriendlyHtml(template: string, req: Request): Promise<string> {
  const origin = getRequestOrigin(req);
  const live = await readLiveSeoCatalog();
  const settings = live.settings;
  const siteName = plainText(settings.siteName || 'بازارآرا', 80);
  const siteDescription = plainText(settings.seoDescription || settings.heroSubtitle || settings.siteTagline || 'بازار آنلاین چندفروشندگی فارسی', 240);
  const pathName = req.path.toLowerCase();
  const isPrivate = pathName.startsWith('/sistanwolf') || pathName.startsWith('/frooshandeghan') || pathName === '/orders';
  const productId = typeof req.query.product === 'string' ? req.query.product : '';
  const category = typeof req.query.category === 'string' ? plainText(req.query.category, 100) : '';
  const product = productId ? live.products.find((item) => item.id === productId) : undefined;
  let title = plainText(settings.seoTitle || `${siteName} — ${settings.siteTagline || 'بازار آنلاین چندفروشندگی'}`, 150);
  let description = siteDescription;
  let canonical = `${origin}${req.path === '/' ? '/' : req.path}`;
  if (product) {
    title = plainText(product.title || 'محصول', 120) + ` | خرید در ${siteName}`;
    description = plainText(product.description || `${product.title} از ${product.storeName || siteName}`, 240);
    canonical = `${origin}/?product=${encodeURIComponent(product.id)}`;
  } else if (category) {
    title = `خرید ${category} با بهترین قیمت | ${siteName}`;
    description = `مشاهده و مقایسه محصولات منتشرشده در دستهٔ ${category} از فروشگاه‌های فعال ${siteName}.`;
    canonical = `${origin}/?category=${encodeURIComponent(category)}`;
  } else if (pathName === '/stores') {
    title = `فروشگاه‌های فعال | ${siteName}`;
    description = `فهرست فروشگاه‌های فعال و محصولات منتشرشده در ${siteName}.`;
  } else if (pathName === '/sell') {
    title = `ثبت‌نام فروشندگان | ${siteName}`;
    description = `اطلاعات همکاری و ثبت درخواست فروشندگی در ${siteName}.`;
  } else if (pathName === '/ai') {
    title = `دستیار خرید هوشمند | ${siteName}`;
    description = `راهنمای انتخاب و مقایسه محصولات بر اساس نیاز و بودجه در ${siteName}.`;
  }
  const invalidProduct = Boolean(productId && !product);
  const invalidCategory = Boolean(category && !live.products.some((item) => item.category === category));
  const robots = isPrivate || invalidProduct || invalidCategory ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';

  let fallback = '';
  if (isPrivate) {
    fallback = `<main id="seo-fallback" class="seo-fallback"><h1>${escapeHtml(title)}</h1><p>این بخش مخصوص کاربران واردشده است. برای مشاهده اطلاعات، وارد حساب کاربری شوید.</p></main>`;
  } else if (product) {
    const rows = [product.brand, product.category, product.storeName].filter(Boolean).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
    const currentPrice = product.price !== undefined ? liveProductPricing(product, settings).finalPrice : undefined;
    const price = currentPrice ? `<p><strong>قیمت فعلی: ${currentPrice.toLocaleString('fa-IR')} تومان</strong></p>` : '';
    fallback = `<main id="seo-fallback" class="seo-fallback"><nav aria-label="مسیر صفحه"><a href="/">صفحه اصلی</a> / <a href="/?category=${encodeURIComponent(product.category || '')}">${escapeHtml(product.category || 'محصولات')}</a></nav><article><h1>${escapeHtml(product.title || 'محصول')}</h1><p>${escapeHtml(description)}</p>${price}<ul>${rows}</ul><p>اطلاعات قیمت و موجودی ممکن است تغییر کند؛ آخرین وضعیت در صفحه فروشگاه نمایش داده می‌شود.</p><a href="/">بازگشت به کاتالوگ</a></article></main>`;
  } else if (category) {
    const matching = live.products.filter((item) => item.category === category).slice(0, 40);
    const list = matching.map((item) => {
      const price = item.price !== undefined ? liveProductPricing(item, settings).finalPrice : undefined;
      return `<li><a href="/?product=${encodeURIComponent(item.id)}">${escapeHtml(item.title || item.id)}</a>${price ? ` — ${price.toLocaleString('fa-IR')} تومان` : ''}</li>`;
    }).join('');
    fallback = `<main id="seo-fallback" class="seo-fallback"><nav aria-label="مسیر صفحه"><a href="/">صفحه اصلی</a> / ${escapeHtml(category)}</nav><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><ul>${list || '<li>در حال حاضر محصول منتشرشده‌ای در این دسته ثبت نشده است.</li>'}</ul></main>`;
  } else {
    const productList = live.products.slice(0, 16).map((item) => {
      const price = item.price !== undefined ? liveProductPricing(item, settings).finalPrice : undefined;
      return `<li><a href="/?product=${encodeURIComponent(item.id)}">${escapeHtml(item.title || item.id)}</a>${price ? ` — ${price.toLocaleString('fa-IR')} تومان` : ''}</li>`;
    }).join('');
    const categoryList = live.categories.slice(0, 12).map((item) => `<li><a href="/?category=${encodeURIComponent(item)}">${escapeHtml(item)}</a></li>`).join('');
    fallback = `<main id="seo-fallback" class="seo-fallback"><h1>${escapeHtml(settings.heroTitle || siteName)}</h1><p>${escapeHtml(siteDescription)}</p><p><a href="/stores">فروشگاه‌ها</a> · <a href="/sell">همکاری با ما</a></p><h2>دسته‌بندی‌ها</h2><ul>${categoryList || '<li>دسته‌بندی عمومی ثبت نشده است.</li>'}</ul><h2>محصولات منتشرشده</h2><ul>${productList || '<li>در حال حاضر محصول منتشرشده‌ای برای نمایش وجود ندارد.</li>'}</ul></main>`;
  }

  fallback = fallback.replace('<main id="seo-fallback" class="seo-fallback"', '<main id="seo-fallback" class="seo-fallback" style="max-width:1100px;margin:0 auto;padding:2rem 1rem;line-height:2"');
  let html = template.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = upsertHtmlMeta(html, 'name', 'description', description);
  html = upsertHtmlMeta(html, 'name', 'robots', robots);
  html = upsertHtmlMeta(html, 'property', 'og:title', title);
  html = upsertHtmlMeta(html, 'property', 'og:description', description);
  html = upsertHtmlMeta(html, 'property', 'og:url', canonical);
  html = upsertHtmlMeta(html, 'property', 'og:type', product ? 'product' : 'website');
  const productOgImage = product?.imageUrl
    ? (product.imageUrl.startsWith('/') ? `${origin}${product.imageUrl}` : product.imageUrl)
    : `${origin}/og-preview.jpg`;
  html = upsertHtmlMeta(html, 'property', 'og:image', productOgImage);
  html = upsertHtmlMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = upsertHtmlMeta(html, 'name', 'twitter:image', productOgImage);
  html = upsertHtmlMeta(html, 'name', 'twitter:title', title);
  html = upsertHtmlMeta(html, 'name', 'twitter:description', description);
  html = html.replace(/<link[^>]*rel=[\\"']canonical[\\"'][^>]*>/i, '');
  html = html.replace('</head>', `    <link rel="canonical" href="${escapeHtmlAttribute(canonical)}" />\n  </head>`);
  const verification = plainText(settings.googleSiteVerification || '', 200);
  if (verification) html = upsertHtmlMeta(html, 'name', 'google-site-verification', verification);
  const campaigns = Array.isArray(settings.campaigns) ? settings.campaigns as PromotionCampaign[] : [];
  const jsonLd = buildServerJsonLd(origin, siteName, siteDescription, product, product ? canonical : undefined, campaigns);
  if (/<script[^>]*id=["']dynamic-jsonld["'][^>]*>[\s\S]*?<\/script>/i.test(html)) {
    html = html.replace(/(<script[^>]*id=["']dynamic-jsonld["'][^>]*>)[\s\S]*?(<\/script>)/i, (_match, opening: string, closing: string) => `${opening}${jsonLd}${closing}`);
  }
  if (/<main[^>]*id=["']seo-fallback["'][^>]*>[\s\S]*?<\/main>/i.test(html)) {
    html = html.replace(/<main[^>]*id=["']seo-fallback["'][^>]*>[\s\S]*?<\/main>/i, fallback);
  } else {
    html = html.replace('<div id="root"></div>', `<div id="root"></div>${fallback}`);
  }
  return html;
}

// Mount Vite dev server in development or static dist in production with optimal caching
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);
  if (!process.env.SESSION_SECRET) {
    console.warn(
      'SESSION_SECRET is not set. Backend admin sessions will be invalidated on every restart. Set SESSION_SECRET in production.'
    );
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const primaryDist = path.resolve(__dirname, '../dist');
    const rootDist = path.resolve(__dirname, 'dist');
    const distDir = fs.existsSync(primaryDist) ? primaryDist : rootDist;
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '30d',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            } else if (filePath.endsWith(`${path.sep}runtime-config.js`)) {
              res.setHeader('Cache-Control', 'no-store');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(jpe?g|png|webp|avif|svg|woff2?)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
            }
          },
        })
      );
      app.get('*', async (req, res) => {
        if (path.extname(req.path) || !['/', '/stores', '/sell', '/ai', '/orders', '/sistanwolf', '/frooshandeghan'].includes(req.path.toLowerCase())) {
          res.status(404).type('text/plain').send('صفحه مورد نظر یافت نشد.');
          return;
        }
        try {
          const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
          const rendered = await renderSearchFriendlyHtml(html, req);
          res.setHeader('Cache-Control', 'no-cache');
          res.type('html').send(rendered);
        } catch (err) {
          console.error('SEO HTML rendering failed:', err instanceof Error ? err.message : String(err));
          res.status(500).type('text/plain').send('صفحه در حال حاضر در دسترس نیست.');
        }
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`BazarAra server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
