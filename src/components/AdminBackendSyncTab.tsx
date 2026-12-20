import { apiUrl } from '../lib/api';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  AdminMember,
  Order,
  Product,
  Settlement,
  SiteSettings,
  Store,
  VendorApplication,
  VendorHandle,
  VendorInvite,
} from '../types';
import { formatNumberFa } from '../lib/format';
import { getBackendToken, setBackendToken, subscribeBackendToken } from '../lib/backendSession';

type BackendDriver = 'neon' | 'supabase_pg' | 'supabase_rest' | 'postgres' | 'host_json';
type PreferredMode = 'auto' | 'hybrid_fallback' | 'backend_first';

interface BackendStatus {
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
  counts: Record<string, number>;
  totalRecords: number;
  syncSettings: {
    preferredMode: PreferredMode;
    siteOriginHint: string;
    iranCdnFreeMode: boolean;
    lastPushedAt?: string;
    lastPulledAt?: string;
    lastPushCount?: number;
  };
  message?: string;
}

interface AdminBackendSyncTabProps {
  siteSettings: SiteSettings;
  stores: Store[];
  products: Product[];
  orders: Order[];
  applications: VendorApplication[];
  vendorInvites: VendorInvite[];
  vendorHandles: VendorHandle[];
  settlements: Settlement[];
  admins: AdminMember[];
}

const COLLECTION_LABELS_FA: Record<string, string> = {
  siteSettings: 'تنظیمات سایت',
  stores: 'فروشگاه‌ها',
  products: 'محصولات',
  orders: 'سفارش‌ها',
  vendorApplications: 'درخواست‌های فروشندگی',
  vendorInvites: 'دعوت‌نامه‌های فروشندگان',
  vendorHandles: 'شناسه‌های فروشندگان',
  settlements: 'تسویه‌حساب‌ها',
  admins: 'ادمین‌ها',
};

const ENV_TEMPLATES = {
  neon: `NODE_ENV=production
PORT=3000
APP_URL=https://yourdomain.ir

# اتصال به Neon PostgreSQL
DB_DRIVER=neon
NEON_DATABASE_URL=postgresql://USER:PASSWORD@ep-xxx.aws.neon.tech/neondb?sslmode=require
BACKEND_ADMIN_TOKEN=یک_توکن_تصادفی_طولانی_و_امن

# سرویس‌های اختیاری (سمت سرور)
ZARINPAL_MERCHANT_ID=
ZARINPAL_SANDBOX=true
KAVENEGAR_API_KEY=
TELEGRAM_BOT_TOKEN=
GEMINI_API_KEY=`,
  supabase: `NODE_ENV=production
PORT=3000
APP_URL=https://yourdomain.ir

# حالت پیشنهادی ۱: اتصال REST API روی HTTPS (مناسب هاست‌های با محدودیت پورت ۵۴۳۲)
DB_DRIVER=supabase_rest
SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY

# حالت جایگزین ۲: اتصال مستقیم PostgreSQL
# DB_DRIVER=supabase
# DATABASE_URL=postgresql://postgres.YOUR_REF:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:6543/postgres

BACKEND_ADMIN_TOKEN=یک_توکن_تصادفی_طولانی_و_امن`,
  iran_host: `NODE_ENV=production
PORT=3000
APP_URL=https://yourdomain.ir

# اتصال به PostgreSQL داخلی روی لیارا / ابرآروان / پارس‌پک / VPS
DB_DRIVER=postgres
DATABASE_URL=postgresql://bazarara:STRONG_PASSWORD@127.0.0.1:5432/bazarara
DATABASE_SSL=false
DATA_DIR=./data
BACKEND_ADMIN_TOKEN=یک_توکن_تصادفی_طولانی_و_امن

# درگاه پرداخت، پیامک و ربات ایرانی
ZARINPAL_MERCHANT_ID=
ZARINPAL_SANDBOX=false
KAVENEGAR_API_KEY=
TELEGRAM_BOT_TOKEN=`,
};

const DOCKER_COMPOSE_SNIPPET = `services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: bazarara
      POSTGRES_USER: bazarara
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-change_me_strong_password}
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./database/schema.sql:/docker-entrypoint-initdb.d/01-schema.sql:ro
  app:
    build: .
    restart: unless-stopped
    depends_on: [postgres]
    ports: ["3000:3000"]
    environment:
      NODE_ENV: production
      DB_DRIVER: postgres
      DATABASE_URL: postgres://bazarara:\${POSTGRES_PASSWORD:-change_me_strong_password}@postgres:5432/bazarara
      DATABASE_SSL: "false"
      BACKEND_ADMIN_TOKEN: \${BACKEND_ADMIN_TOKEN:-}
volumes:
  pgdata:`;

function sanitizeForJson<T>(val: T): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(val, (_k, v) => {
      if (v && typeof v === 'object' && 'seconds' in (v as Record<string, unknown>)) {
        const ts = v as { seconds?: number };
        if (typeof ts.seconds === 'number') {
          return new Date(ts.seconds * 1000).toISOString();
        }
      }
      return v;
    })
  ) as Record<string, unknown>;
}

export function AdminBackendSyncTab({
  siteSettings,
  stores,
  products,
  orders,
  applications,
  vendorInvites,
  vendorHandles,
  settlements,
  admins,
}: AdminBackendSyncTabProps) {
  const [status, setStatus] = useState<BackendStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Kept strictly in memory (shared module) — never persisted in browser storage
  const sessionToken = useSyncExternalStore(subscribeBackendToken, getBackendToken, () => '');
  const setSessionToken = setBackendToken;
  const [secretInput, setSecretInput] = useState('');
  const [firebaseEnabled, setFirebaseEnabled] = useState<boolean | null>(null);
  const [firebaseBusy, setFirebaseBusy] = useState(false);

  const [preferredMode, setPreferredMode] = useState<PreferredMode>('hybrid_fallback');
  const [siteOriginHint, setSiteOriginHint] = useState('');
  const [iranCdnFreeMode, setIranCdnFreeMode] = useState(true);

  const [templateTab, setTemplateTab] = useState<'neon' | 'supabase' | 'iran_host' | 'sql' | 'docker'>('iran_host');
  const [schemaSql, setSchemaSql] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(apiUrl('/api/backend/status'));
      const data = (await resp.json()) as BackendStatus;
      if (resp.ok) {
        setStatus(data);
        setPreferredMode(data.syncSettings.preferredMode);
        setSiteOriginHint(data.syncSettings.siteOriginHint || '');
        setIranCdnFreeMode(data.syncSettings.iranCdnFreeMode !== false);
      }
      const rtResp = await fetch(apiUrl('/api/runtime-config'));
      if (rtResp.ok) {
        const rt = (await rtResp.json()) as { firebaseEnabled?: boolean };
        setFirebaseEnabled(rt.firebaseEnabled !== false);
      }
    } catch {
      setFeedback({ kind: 'err', text: 'ارتباط با مسیر بررسی سلامت بک‌اند برقرار نشد.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const handleToggleFirebase = async (nextEnabled: boolean) => {
    const question = nextEnabled
      ? 'اتصال فایربیس دوباره فعال شود؟ پس از آن سایت مجدداً از فایربیس استفاده می‌کند.'
      : 'اتصال فایربیس غیرفعال شود؟ سایت بدون اتصال به فایربیس و گوگل از دیتابیس مستقل اجرا می‌شود، ورود کاربران و پنل‌ها تا فعال‌سازی مجدد در دسترس نخواهد بود و صفحه برای اعمال تغییر بارگذاری مجدد می‌شود.';
    if (!window.confirm(question)) return;
    setFirebaseBusy(true);
    setFeedback(null);
    try {
      const { ok, data } = await callProtected<{ firebaseEnabled?: boolean }>('/api/runtime-config', {
        method: 'PATCH',
        body: JSON.stringify({ firebaseEnabled: nextEnabled }),
      });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'تغییر وضعیت اتصال فایربیس ناموفق بود.' });
        return;
      }
      const applied = data.firebaseEnabled !== false;
      setFirebaseEnabled(applied);
      try {
        localStorage.setItem('bazarara_firebase_enabled', applied ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      setFeedback({
        kind: 'ok',
        text: applied
          ? 'اتصال فایربیس فعال شد. صفحه در حال بارگذاری مجدد است...'
          : 'اتصال فایربیس غیرفعال شد. صفحه در حال بارگذاری مجدد است...',
      });
      window.setTimeout(() => {
        window.location.href = applied ? '/sistanwolf' : '/';
      }, 1200);
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در تغییر وضعیت اتصال فایربیس.' });
    } finally {
      setFirebaseBusy(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (templateTab !== 'sql' || schemaSql) return;
    fetch(apiUrl('/api/backend/schema.sql'))
      .then((r) => r.text())
      .then((t) => setSchemaSql(t))
      .catch(() => setSchemaSql('-- خطا در دریافت فایل اسکیما'));
  }, [templateTab, schemaSql]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      setFeedback({ kind: 'err', text: 'مرورگر اجازه کپی خودکار نداد.' });
    }
  };

  const handleAuthSubmit = async (mode: 'claim' | 'login') => {
    if (!secretInput.trim()) {
      setFeedback({ kind: 'err', text: 'لطفاً رمز عبور یا توکن مدیریت را وارد کنید.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl(mode === 'claim' ? '/api/backend/auth/claim' : '/api/backend/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: secretInput }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setFeedback({ kind: 'err', text: data.error || 'ورود به مدیریت بک‌اند ناموفق بود.' });
        return;
      }
      setSessionToken(data.token);
      setSecretInput('');
      setFeedback({
        kind: 'ok',
        text:
          mode === 'claim'
            ? 'رمز مدیریت بک‌اند با رمزنگاری امن ثبت شد و نشست مدیریتی فعال گردید.'
            : 'ورود به کنترل‌سنتر دیتابیس و همگام‌سازی انجام شد.',
      });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در ارتباط با سرور احراز هویت.' });
    } finally {
      setBusy(false);
    }
  };

  const callProtected = async <T,>(
    url: string,
    init: RequestInit = {}
  ): Promise<{ ok: boolean; data: T & { error?: string } }> => {
    const resp = await fetch(apiUrl(url), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${sessionToken}`,
      },
    });
    const data = (await resp.json()) as T & { error?: string };
    if (resp.status === 401) {
      setSessionToken('');
    }
    return { ok: resp.ok, data };
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { ok, data } = await callProtected<BackendStatus>('/api/backend/test', { method: 'POST' });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'تست اتصال ناموفق بود.' });
        return;
      }
      setStatus(data);
      setFeedback({
        kind: data.connected ? 'ok' : 'err',
        text: `${data.message || ''} (${formatNumberFa(data.latencyMs)} میلی‌ثانیه)`,
      });
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در تست اتصال دیتابیس.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMigrate = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { ok, data } = await callProtected<{ message?: string }>('/api/backend/migrate', {
        method: 'POST',
      });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'ایجاد جداول ناموفق بود.' });
        return;
      }
      setFeedback({ kind: 'ok', text: data.message || 'جداول با موفقیت آماده شدند.' });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در اجرای اسکریپت ایجاد جداول.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { ok, data } = await callProtected<{ syncSettings?: BackendStatus['syncSettings'] }>(
        '/api/backend/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            preferredMode,
            siteOriginHint,
            iranCdnFreeMode,
          }),
        }
      );
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'ذخیره تنظیمات ناموفق بود.' });
        return;
      }
      setFeedback({ kind: 'ok', text: 'تنظیمات حالت اتصال و اجرای ایران ذخیره شد.' });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در ذخیره تنظیمات.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePushCurrentData = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const collections = {
        siteSettings: [{ id: 'global', data: sanitizeForJson(siteSettings) }],
        stores: stores.map((s) => ({ id: s.id, data: sanitizeForJson(s) })),
        products: products.map((p) => ({ id: p.id, data: sanitizeForJson(p) })),
        orders: orders.map((o) => ({ id: o.id, data: sanitizeForJson(o) })),
        vendorApplications: applications.map((a) => ({ id: a.id, data: sanitizeForJson(a) })),
        vendorInvites: vendorInvites.map((v) => ({ id: v.id, data: sanitizeForJson(v) })),
        vendorHandles: vendorHandles.map((h) => ({ id: h.username, data: sanitizeForJson(h) })),
        settlements: settlements.map((st) => ({ id: st.id, data: sanitizeForJson(st) })),
        admins: admins.map((ad) => ({ id: ad.uid, data: sanitizeForJson(ad) })),
      };

      const { ok, data } = await callProtected<{
        message?: string;
        totalSaved?: number;
      }>('/api/backend/sync/push', {
        method: 'POST',
        body: JSON.stringify({ collections }),
      });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'ارسال و همگام‌سازی ناموفق بود.' });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: data.message || 'همگام‌سازی داده‌ها با موفقیت انجام شد.',
      });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در ارسال داده‌ها به دیتابیس مستقل.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePullDownload = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { ok, data } = await callProtected<{
        exportedAt?: string;
        total?: number;
        collections?: Record<string, unknown>;
      }>('/api/backend/sync/pull', { method: 'GET' });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'دریافت داده‌ها ناموفق بود.' });
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bazarara-backend-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        kind: 'ok',
        text: `فایل پشتیبان شامل ${formatNumberFa(data.total || 0)} رکورد از دیتابیس مستقل دانلود شد.`,
      });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خطا در دریافت فایل پشتیبان.' });
    } finally {
      setBusy(false);
    }
  };

  const handleImportJson = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        collections?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
      };
      if (!parsed?.collections || typeof parsed.collections !== 'object') {
        setFeedback({ kind: 'err', text: 'قالب فایل JSON پشتیبان معتبر نیست.' });
        return;
      }
      const { ok, data } = await callProtected<{ message?: string }>('/api/backend/sync/push', {
        method: 'POST',
        body: JSON.stringify({ collections: parsed.collections }),
      });
      if (!ok) {
        setFeedback({ kind: 'err', text: data.error || 'بازیابی فایل پشتیبان ناموفق بود.' });
        return;
      }
      setFeedback({ kind: 'ok', text: data.message || 'فایل پشتیبان با موفقیت بازیابی شد.' });
      await loadStatus();
    } catch {
      setFeedback({ kind: 'err', text: 'خواندن فایل JSON ناموفق بود.' });
    } finally {
      setBusy(false);
    }
  };

  const activeTemplateContent =
    templateTab === 'neon'
      ? ENV_TEMPLATES.neon
      : templateTab === 'supabase'
        ? ENV_TEMPLATES.supabase
        : templateTab === 'iran_host'
          ? ENV_TEMPLATES.iran_host
          : templateTab === 'sql'
            ? schemaSql || '-- در حال بارگذاری...'
            : DOCKER_COMPOSE_SNIPPET;

  return (
    <div className="space-y-6">
      {/* Header & Live Driver Status */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold flex items-center gap-2 text-neutral-900 dark:text-white">
              <Database className="w-5 h-5 text-[#C81E3A]" />
              بک‌اند مستقل و همگام‌سازی (هاست استقراری / Neon / Supabase)
            </h3>
            <p className="text-xs text-neutral-500 leading-6 max-w-2xl">
              سمت سرور این سایت هیچ وابستگی به فایربیس ندارد. می‌توانید بدون تغییر کد، روی PostgreSQL هاست ایرانی، Neon، Supabase یا فایل مستقل سرور اجرا و همگام‌سازی کنید و فونت فارسی به‌صورت محلی (بدون وابستگی به گوگل) برای سرعت بالا در ایران بارگذاری می‌شود.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            بروزرسانی وضعیت
          </button>
        </div>

        {/* Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 bg-neutral-50/60 dark:bg-neutral-900/40">
            <p className="text-neutral-500 mb-1 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" />
              درایور فعال بک‌اند
            </p>
            <p className="font-bold text-neutral-900 dark:text-white">
              {status?.driverLabelFa || 'در حال بررسی...'}
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 bg-neutral-50/60 dark:bg-neutral-900/40">
            <p className="text-neutral-500 mb-1 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              وضعیت و سرعت پاسخ
            </p>
            <p className={`font-bold ${status?.connected ? 'text-emerald-600' : 'text-rose-600'}`}>
              {status
                ? status.connected
                  ? `متصل · ${formatNumberFa(status.latencyMs)} میلی‌ثانیه`
                  : 'قطع'
                : '...'}
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 bg-neutral-50/60 dark:bg-neutral-900/40">
            <p className="text-neutral-500 mb-1 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5" />
              کل رکوردهای همگام‌شده
            </p>
            <p className="font-bold text-neutral-900 dark:text-white tabular-nums">
              {status ? `${formatNumberFa(status.totalRecords)} رکورد` : '...'}
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 bg-neutral-50/60 dark:bg-neutral-900/40">
            <p className="text-neutral-500 mb-1 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              بهینه‌سازی ایران
            </p>
            <p className="font-bold text-emerald-600">فونت محلی + فشرده‌سازی Gzip</p>
          </div>
        </div>

        {/* Env Flags (booleans only) */}
        {status && (
          <div className="flex flex-wrap gap-2 text-[11px]">
            {[
              { label: 'DATABASE_URL', ok: status.envConfigured.databaseUrl },
              { label: 'NEON_DATABASE_URL', ok: status.envConfigured.neonUrl },
              { label: 'SUPABASE_URL', ok: status.envConfigured.supabaseUrl },
              { label: 'SUPABASE_SERVICE_ROLE_KEY', ok: status.envConfigured.supabaseServiceKey },
              { label: 'BACKEND_ADMIN_TOKEN', ok: status.envConfigured.adminTokenEnv },
            ].map((item) => (
              <span
                key={item.label}
                dir="ltr"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono-tabular ${
                  item.ok
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-neutral-200 dark:border-neutral-800 text-neutral-500'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${item.ok ? 'bg-emerald-500' : 'bg-neutral-400'}`} />
                {item.label}
              </span>
            ))}
          </div>
        )}

        {feedback && (
          <div
            className={`text-xs rounded-xl px-4 py-3 border ${
              feedback.kind === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Authentication Gate (in-memory Bearer token only) */}
        {!sessionToken ? (
          <div className="border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 rounded-2xl p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                  {status?.requiresAuthSetup
                    ? 'راه‌اندازی اولیه رمز عبور مدیریت بک‌اند'
                    : 'احراز هویت مدیریت همگام‌سازی و دیتابیس'}
                </h4>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
                  {status?.requiresAuthSetup
                    ? 'هنوز متغیر BACKEND_ADMIN_TOKEN روی سرور تنظیم نشده است. یک رمز عبور قوی (حداقل ۸ کاراکتر) تعریف کنید تا دسترسی همگام‌سازی و پشتیبان‌گیری قفل و محافظت شود. پس از تنظیم BACKEND_ADMIN_TOKEN در متغیرهای محیطی هاست، همیشه آن اولویت خواهد داشت.'
                    : status?.envConfigured.adminTokenEnv
                      ? 'برای اجرای همگام‌سازی، تست سرعت و بازیابی پشتیبان، مقدار BACKEND_ADMIN_TOKEN تنظیم‌شده در سرور را وارد کنید. نشست فقط در حافظه موقت صفحه نگهداری می‌شود.'
                      : 'رمز عبور مدیریت بک‌اند که قبلاً ثبت کرده‌اید را وارد کنید. نشست فقط در حافظه موقت صفحه نگهداری می‌شود.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="password"
                dir="ltr"
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder={status?.requiresAuthSetup ? 'حداقل ۸ کاراکتر...' : 'رمز عبور یا BACKEND_ADMIN_TOKEN'}
                className="flex-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm outline-none focus:border-[#C81E3A]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAuthSubmit(status?.requiresAuthSetup ? 'claim' : 'login')}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C81E3A] hover:bg-[#A5162E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <KeyRound className="w-4 h-4" />
                {status?.requiresAuthSetup ? 'ثبت رمز و ورود' : 'ورود به مدیریت بک‌اند'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5 border-t border-neutral-200 dark:border-neutral-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                <ShieldCheck className="w-4 h-4" />
                نشست مدیریتی بک‌اند فعال است
              </span>
              <button
                type="button"
                onClick={() => setSessionToken('')}
                className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-rose-600 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                خروج از نشست
              </button>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestConnection()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#C81E3A] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Zap className="w-4 h-4 text-amber-500" />
                تست اتصال و پینگ
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMigrate()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#C81E3A] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Database className="w-4 h-4 text-sky-500" />
                ساخت / بررسی جداول
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePushCurrentData()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#C81E3A] hover:bg-[#A5162E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <CloudUpload className="w-4 h-4" />
                ارسال و همگام‌سازی داده‌ها
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePullDownload()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                دانلود پشتیبان از بک‌اند
              </button>
            </div>

            {/* Restore JSON */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-4">
              <div className="text-xs">
                <p className="font-bold text-neutral-900 dark:text-white">
                  بازیابی یا انتقال از فایل JSON
                </p>
                <p className="text-neutral-500 mt-0.5">
                  خروجی دانلودشده قبلی را انتخاب کنید تا مستقیماً در دیتابیس مستقل فعلی وارد شود.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#C81E3A] text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                انتخاب فایل JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportJson(e.target.files?.[0] || null);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>

            {/* Firebase Connection Switch */}
            <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                  <Power className="w-3.5 h-3.5 text-[#C81E3A]" />
                  اتصال فایربیس (Firebase): فعال یا غیرفعال برای کل سایت
                </h4>
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                    firebaseEnabled === false
                      ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {firebaseEnabled === null ? 'در حال بررسی...' : firebaseEnabled ? 'فعال' : 'غیرفعال'}
                </span>
              </div>
              <p className="text-[11px] text-neutral-500 leading-5">
                با غیرفعال کردن، سایت هیچ درخواستی به فایربیس و سرویس‌های گوگل نمی‌فرستد و کاتالوگ، فروشگاه‌ها و تنظیمات از دیتابیس مستقل خوانده می‌شود (برای هاست‌های ایران و سرعت بیشتر). ورود کاربران و پنل‌های مدیریتی تا فعال‌سازی مجدد غیرفعال می‌شود. برای فعال‌سازی مجدد کافی است دوباره از همین دکمه یا صفحه /sistanwolf و رمز مدیریت بک‌اند استفاده کنید؛ یا در سرور متغیر FIREBASE_ENABLED=false/true را تنظیم کنید.
              </p>
              <button
                type="button"
                disabled={firebaseBusy || loading || firebaseEnabled === null}
                onClick={() => void handleToggleFirebase(firebaseEnabled === false)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 ${
                  firebaseEnabled === false
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {firebaseBusy
                  ? 'در حال اعمال...'
                  : firebaseEnabled === false
                    ? 'فعال کردن اتصال فایربیس'
                    : 'غیرفعال کردن اتصال فایربیس'}
              </button>
            </div>

            {/* Sync Mode Settings */}
            <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-4">
              <h4 className="text-xs font-bold text-neutral-900 dark:text-white">
                استراتژی بارگذاری در ایران و همگام‌سازی
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {[
                  {
                    id: 'hybrid_fallback' as PreferredMode,
                    title: 'ترکیبی هوشمند (پیشنهادی)',
                    desc: 'اگر اتصال مستقیم با محدودیت روبه‌رو شود، سایت خودکار از دیتابیس مستقل سرور بارگذاری می‌شود.',
                  },
                  {
                    id: 'backend_first' as PreferredMode,
                    title: 'اولویت کامل با بک‌اند مستقل',
                    desc: 'کاتالوگ، فروشگاه‌ها و تنظیمات ابتدا از Neon / Supabase / هاست ایران خوانده می‌شود.',
                  },
                  {
                    id: 'auto' as PreferredMode,
                    title: 'خودکار',
                    desc: 'انتخاب هوشمند بهترین منبع در دسترس بر اساس پاسخ سرور.',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreferredMode(opt.id)}
                    className={`text-right p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      preferredMode === opt.id
                        ? 'border-[#C81E3A] bg-[#C81E3A]/5'
                        : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300'
                    }`}
                  >
                    <p className="font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                      {preferredMode === opt.id && <CheckCircle2 className="w-3.5 h-3.5 text-[#C81E3A]" />}
                      {opt.title}
                    </p>
                    <p className="text-[11px] text-neutral-500 mt-1 leading-5">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    دامنه اصلی سایت (راهنما برای فایل‌های نقشه سایت و انتقال)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={siteOriginHint}
                    onChange={(e) => setSiteOriginHint(e.target.value)}
                    placeholder="https://yourdomain.ir"
                    className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs outline-none focus:border-[#C81E3A]"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={iranCdnFreeMode}
                    onChange={(e) => setIranCdnFreeMode(e.target.checked)}
                    className="accent-[#C81E3A] w-4 h-4"
                  />
                  حالت بدون وابستگی به CDN خارجی (ایران)
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveSettings()}
                  className="px-4 py-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  ذخیره تنظیمات
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Record counts table */}
        {status && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-2">
            {Object.entries(status.counts).map(([key, count]) => (
              <div
                key={key}
                className="flex items-center justify-between bg-neutral-50 dark:bg-neutral-900 rounded-lg px-3 py-2"
              >
                <span className="text-neutral-500 truncate">{COLLECTION_LABELS_FA[key] || key}</span>
                <span className="font-bold font-mono-tabular text-neutral-900 dark:text-white">
                  {formatNumberFa(count)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Templates & Iran Hosting Guide */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Server className="w-5 h-5 text-[#C81E3A]" />
            قالب‌های آماده استقرار (هاست ایران، Neon، Supabase، داکر)
          </h3>
          <p className="text-xs text-neutral-500 mt-1 leading-6">
            فایل‌های <code className="font-mono-tabular">Dockerfile</code>، <code className="font-mono-tabular">docker-compose.yml</code>، <code className="font-mono-tabular">database/schema.sql</code>، <code className="font-mono-tabular">render.yaml</code> و <code className="font-mono-tabular">vercel.json</code> آماده استقرار هستند.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">لیارا / ابرآروان / VPS ایران</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              با <code className="font-mono-tabular">docker compose up -d --build</code> یا سرویس Node.js + PostgreSQL داخلی بدون هیچ نیازی به سرویس‌های خارجی بالا می‌آید.
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">Neon PostgreSQL</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              فقط رشته اتصال <code className="font-mono-tabular">NEON_DATABASE_URL</code> را در متغیرهای سرور بگذارید و دکمه «ساخت جداول» را بزنید.
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-1.5">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">Supabase</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              هم با رشته اتصال مستقیم PostgreSQL و هم با <code className="font-mono-tabular">SUPABASE_URL</code> + <code className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</code> روی HTTPS کار می‌کند.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'iran_host', label: '.env هاست ایران' },
                  { id: 'neon', label: '.env نئون (Neon)' },
                  { id: 'supabase', label: '.env سوپابیس (Supabase)' },
                  { id: 'sql', label: 'اسکیمای SQL' },
                  { id: 'docker', label: 'Docker Compose' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplateTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    templateTab === t.id
                      ? 'bg-[#C81E3A] text-white border-[#C81E3A]'
                      : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-[#C81E3A]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {templateTab === 'sql' && (
                <a
                  href="/api/backend/schema.sql"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A]"
                >
                  <Download className="w-3.5 h-3.5" />
                  دانلود SQL
                </a>
              )}
              <button
                type="button"
                onClick={() => void copyText(templateTab, activeTemplateContent)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer"
              >
                {copiedKey === templateTab ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === templateTab ? 'کپی شد' : 'کپی متن'}
              </button>
            </div>
          </div>

          <pre
            dir="ltr"
            className="text-left text-xs font-mono-tabular bg-neutral-950 text-neutral-100 rounded-xl p-4 overflow-x-auto leading-6 max-h-80"
          >
            {activeTemplateContent}
          </pre>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">نقشه سایت گوگل</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/sitemap.xml</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">وضعیت بک‌اند</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/api/backend/status</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">بررسی سلامت سرور</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/api/health</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">اسکیمای دیتابیس</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/api/backend/schema.sql</p>
          </div>
        </div>
      </div>
    </div>
  );
}
