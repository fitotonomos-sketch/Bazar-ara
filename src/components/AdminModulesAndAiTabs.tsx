import { apiUrl } from '../lib/api';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Bot,
  Check,
  Copy,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  Percent,
  Plus,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import type { AiProviderId, IntegrationConfig, IntegrationStatus, SiteSettings } from '../types';
import { formatNumberFa } from '../lib/format';
import { getBackendToken, subscribeBackendToken } from '../lib/backendSession';

interface ToggleRowProps {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ label, desc, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-start justify-between gap-4 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 cursor-pointer hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors">
      <div>
        <p className="text-sm font-semibold text-neutral-900 dark:text-white">{label}</p>
        <p className="text-xs text-neutral-500 mt-0.5 leading-5">{desc}</p>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 mt-1 accent-[#C81E3A] shrink-0"
      />
    </label>
  );
}

const THEME_PALETTES = [
  { label: 'یاقوتی کلاسیک', primary: '#C81E3A', secondary: '#2563EB' },
  { label: 'طلایی لوکس', primary: '#B4882E', secondary: '#0F172A' },
  { label: 'زمردی رویال', primary: '#047857', secondary: '#0F766E' },
  { label: 'سرمه‌ای شاهانه', primary: '#1D4ED8', secondary: '#4338CA' },
  { label: 'آلبالویی تیره', primary: '#9D174D', secondary: '#6D28D9' },
];

interface AdminModulesTabProps {
  cms: SiteSettings;
  setCms: React.Dispatch<React.SetStateAction<SiteSettings>>;
  integ: IntegrationConfig;
  setInteg: React.Dispatch<React.SetStateAction<IntegrationConfig>>;
  storesCount: number;
  busy: boolean;
  saveStatus?: { text: string; tone: 'success' | 'error' | 'info' } | null;
  onSaveAll: () => void;
  onApplyCommissionAll: (rate: number) => void;
}

export function AdminModulesTab({
  cms,
  setCms,
  integ,
  setInteg,
  storesCount,
  busy,
  saveStatus,
  onSaveAll,
  onApplyCommissionAll,
}: AdminModulesTabProps) {
  const [confirmApplyComm, setConfirmApplyComm] = useState(false);

  const defaultTheme = cms.defaultTheme || 'light';
  const commissionVal =
    typeof cms.defaultCommissionRate === 'number' && Number.isFinite(cms.defaultCommissionRate)
      ? cms.defaultCommissionRate
      : 8;
  const taxVal =
    typeof cms.taxRatePercent === 'number' && Number.isFinite(cms.taxRatePercent)
      ? cms.taxRatePercent
      : 0;

  return (
    <div className="space-y-6">
      {/* Site-wide Theme & Dark Mode Control */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#C81E3A]" />
            تم، حالت دارک مود و رنگ‌بندی کل سایت
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            تم پیش‌فرض و رنگ اصلی را مشخص کنید و در صورت تمایل به‌صورت یکپارچه روی کل سایت و برای همه کاربران اعمال کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'light' as const, label: 'تم روشن (Light)', desc: 'نمای روشن و شفاف روز', icon: Sun },
            { id: 'dark' as const, label: 'تم تاریک (Dark)', desc: 'نمای شبانه لوکس مشکی', icon: Moon },
            { id: 'system' as const, label: 'هماهنگ با دستگاه', desc: 'بر اساس تنظیم سیستم کاربر', icon: Monitor },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = defaultTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCms((prev) => ({ ...prev, defaultTheme: opt.id }))}
                className={`text-right rounded-xl border p-4 transition-colors cursor-pointer flex items-start gap-3 ${
                  active
                    ? 'border-[#C81E3A] bg-[#C81E3A]/5'
                    : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${active ? 'text-[#C81E3A]' : 'text-neutral-500'}`} />
                <div>
                  <p className="text-sm font-semibold text-neutral-900 dark:text-white">{opt.label}</p>
                  <p className="text-xs text-neutral-500 mt-0.5">{opt.desc}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ToggleRow
            label="اعمال اجباری تم روی کل سایت"
            desc="تم انتخابی بالا برای تمام صفحات و تمام بازدیدکنندگان قفل و اعمال می‌شود."
            checked={cms.forceTheme === true}
            onChange={(v) => setCms((prev) => ({ ...prev, forceTheme: v }))}
          />
          <ToggleRow
            label="اجازه تغییر تم توسط کاربران"
            desc="نمایش کلید تغییر تم روشن/تاریک در نوار بالای سایت (در صورت قفل نبودن)."
            checked={cms.darkModeAllowed !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, darkModeAllowed: v }))}
          />
          <ToggleRow
            label="جلوه شیشه‌ای (Glass Effect)"
            desc="اعمال افکت شفاف و مدرن روی کارت‌ها و هدر در سراسر سایت."
            checked={cms.glassEffectEnabled !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, glassEffectEnabled: v }))}
          />
        </div>

        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-4 space-y-3">
          <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            پالت‌های آماده رنگ کل سایت
          </p>
          <div className="flex flex-wrap gap-2">
            {THEME_PALETTES.map((pal) => {
              const selected =
                (cms.primaryColor || '#C81E3A').toLowerCase() === pal.primary.toLowerCase();
              return (
                <button
                  key={pal.label}
                  type="button"
                  onClick={() =>
                    setCms((prev) => ({
                      ...prev,
                      primaryColor: pal.primary,
                      secondaryColor: pal.secondary,
                    }))
                  }
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    selected
                      ? 'border-[#C81E3A] bg-[#C81E3A]/5 text-neutral-900 dark:text-white'
                      : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: pal.primary }}
                  />
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-black/15 -mr-1.5"
                    style={{ backgroundColor: pal.secondary }}
                  />
                  {pal.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-medium mb-1">رنگ اصلی برند (دکمه‌ها، آیکن‌ها و لینک‌ها)</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(cms.primaryColor || '') ? cms.primaryColor : '#C81E3A'}
                  onChange={(e) => setCms((prev) => ({ ...prev, primaryColor: e.target.value }))}
                  className="w-10 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer shrink-0"
                />
                <input
                  dir="ltr"
                  value={cms.primaryColor || '#C81E3A'}
                  onChange={(e) => setCms((prev) => ({ ...prev, primaryColor: e.target.value }))}
                  className="flex-1 px-3 py-2 text-xs font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">رنگ مکمل و گرادیانت</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(cms.secondaryColor || '') ? cms.secondaryColor : '#2563EB'}
                  onChange={(e) => setCms((prev) => ({ ...prev, secondaryColor: e.target.value }))}
                  className="w-10 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer shrink-0"
                />
                <input
                  dir="ltr"
                  value={cms.secondaryColor || '#2563EB'}
                  onChange={(e) => setCms((prev) => ({ ...prev, secondaryColor: e.target.value }))}
                  className="flex-1 px-3 py-2 text-xs font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Site-wide Commission & Tax Percentages */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Percent className="w-4 h-4 text-[#C81E3A]" />
            تنظیم درصد کمیسیون و مالیات کل سایت
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            درصد کمیسیون پیش‌فرض برای فروشگاه‌های جدید و درصد مالیات/ارزش افزوده در سبد خرید را تعیین کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium">درصد کمیسیون پیش‌فرض فروشندگان (۰ تا ۸۰٪)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={80}
                step={0.5}
                value={commissionVal}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  const clamped = Number.isFinite(n) ? Math.min(80, Math.max(0, n)) : 0;
                  setCms((prev) => ({ ...prev, defaultCommissionRate: clamped }));
                  setConfirmApplyComm(false);
                }}
                className="flex-1 px-3 py-2.5 text-sm tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
              <span className="text-sm font-bold text-neutral-500">٪</span>
            </div>
            {storesCount > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!confirmApplyComm ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmApplyComm(true)}
                    className="px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer disabled:opacity-50"
                  >
                    اعمال {formatNumberFa(commissionVal)}٪ به همه {formatNumberFa(storesCount)} فروشگاه
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmApplyComm(false);
                        onApplyCommissionAll(commissionVal);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-[#C81E3A] text-white text-xs font-medium hover:bg-[#A5162E] cursor-pointer disabled:opacity-50"
                    >
                      تایید اعمال روی همه فروشگاه‌ها
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmApplyComm(false)}
                      className="px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer"
                    >
                      انصراف
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium">درصد مالیات / ارزش افزوده سبد خرید (۰ تا ۳۰٪)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={taxVal}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  const clamped = Number.isFinite(n) ? Math.min(30, Math.max(0, n)) : 0;
                  setCms((prev) => ({ ...prev, taxRatePercent: clamped }));
                }}
                className="flex-1 px-3 py-2.5 text-sm tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
              <span className="text-sm font-bold text-neutral-500">٪</span>
            </div>
            <p className="text-[11px] text-neutral-500 leading-5">
              اگر روی ۰٪ باشد، مبلغی بابت مالیات به فاکتور مشتری اضافه نمی‌شود.
            </p>
          </div>
        </div>
      </div>

      {/* Modules On/Off */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-6">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#C81E3A]" />
            فعال و غیرفعال کردن ماژول‌ها و بخش‌های سایت
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            هر بخش یا سرویسی را که فعلاً نیاز ندارید خاموش کنید تا بلافاصله از صفحه اصلی و فرآیند خرید پنهان شود.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ToggleRow
            label="درگاه پرداخت آنلاین"
            desc="نمایش گزینه پرداخت بانکی آنلاین هنگام تسویه‌حساب."
            checked={cms.paymentEnabled !== false && integ.paymentEnabled !== false}
            onChange={(v) => {
              setCms((prev) => ({ ...prev, paymentEnabled: v }));
              setInteg((prev) => ({ ...prev, paymentEnabled: v }));
            }}
          />
          <ToggleRow
            label="پرداخت در محل (COD)"
            desc="اجازه ثبت سفارش با پرداخت هنگام تحویل حضوری."
            checked={integ.codEnabled !== false}
            onChange={(v) => setInteg((prev) => ({ ...prev, codEnabled: v }))}
          />
          <ToggleRow
            label="سرویس پیامکی (SMS)"
            desc="ارسال پیامک ثبت سفارش و اطلاع‌رسانی ارسال بسته."
            checked={cms.smsEnabled !== false && integ.smsEnabled !== false}
            onChange={(v) => {
              setCms((prev) => ({ ...prev, smsEnabled: v }));
              setInteg((prev) => ({ ...prev, smsEnabled: v }));
            }}
          />
          <ToggleRow
            label="ربات تلگرام ادمین‌ها"
            desc="ارسال اعلان سفارش جدید و درخواست فروشنده به تلگرام."
            checked={cms.telegramEnabled !== false && integ.telegramEnabled !== false}
            onChange={(v) => {
              setCms((prev) => ({ ...prev, telegramEnabled: v }));
              setInteg((prev) => ({ ...prev, telegramEnabled: v }));
            }}
          />
          <ToggleRow
            label="هوش مصنوعی کل سایت"
            desc="فعال یا غیرفعال کردن یک‌جای دستیار خرید و تولید محتوا."
            checked={cms.aiEnabled !== false}
            onChange={(v) => {
              setCms((prev) => ({ ...prev, aiEnabled: v }));
              setInteg((prev) => ({ ...prev, aiAdvisorEnabled: v }));
            }}
          />
          <ToggleRow
            label="جایگاه اینماد در فوتر"
            desc="نمایش یا مخفی‌سازی باکس نماد اعتماد الکترونیکی."
            checked={cms.enamadEnabled !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, enamadEnabled: v }))}
          />
          <ToggleRow
            label="جایگاه نشان ساماندهی"
            desc="نمایش یا مخفی‌سازی باکس نشان ملی ثبت رسانه‌های دیجیتال."
            checked={cms.samandehiEnabled !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, samandehiEnabled: v }))}
          />
          <ToggleRow
            label="ثبت‌نام فروشندگان جدید"
            desc="نمایش دکمه و فرم «فروشنده شوید» در منو و صفحه اصلی."
            checked={cms.vendorSignupEnabled !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, vendorSignupEnabled: v }))}
          />
          <ToggleRow
            label="بنر دعوت فروشندگان (بخش دوم)"
            desc="نمایش بنر مشکی تبلیغاتی پایین صفحه اصلی."
            checked={cms.showSecondaryBanner !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, showSecondaryBanner: v }))}
          />
          <ToggleRow
            label="نوار راهنمای بالای صفحه"
            desc="نمایش تعداد فروشگاه‌ها، ارسال رایگان و دکمه ورود."
            checked={cms.showUtilityBar !== false}
            onChange={(v) => setCms((prev) => ({ ...prev, showUtilityBar: v }))}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onSaveAll}
            className="px-6 py-3 rounded-xl bg-[#C81E3A] text-white text-sm font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'در حال ذخیره...' : 'ذخیره و اعمال برای کل سایت'}
          </button>
          {saveStatus?.text && (
            <span
              className={`text-xs font-medium px-3 py-2 rounded-lg ${
                saveStatus.tone === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : saveStatus.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200'
              }`}
            >
              {saveStatus.text}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface AdminAiControlTabProps {
  cms: SiteSettings;
  setCms: React.Dispatch<React.SetStateAction<SiteSettings>>;
  integ: IntegrationConfig;
  setInteg: React.Dispatch<React.SetStateAction<IntegrationConfig>>;
  envStatus: IntegrationStatus | null;
  busy: boolean;
  onSaveAll: () => void;
  onTestProvider: () => void;
}

export function AdminAiControlTab({
  cms,
  setCms,
  integ,
  setInteg,
  envStatus,
  busy,
  onSaveAll,
  onTestProvider,
}: AdminAiControlTabProps) {
  const [newQuickPrompt, setNewQuickPrompt] = useState('');
  const quickList = cms.aiQuickPrompts || [];

  // Direct AI API connection stored on the server (never exposed to the browser)
  const backendToken = useSyncExternalStore(subscribeBackendToken, getBackendToken, () => '');
  const [serverAi, setServerAi] = useState<{
    provider: AiProviderId;
    baseUrl: string;
    model: string;
    apiKey: string;
    apiKeySet: boolean;
  }>({
    provider: (integ.aiActiveProvider || 'gemini') as AiProviderId,
    baseUrl: integ.aiCustomBaseUrl || '',
    model: '',
    apiKey: '',
    apiKeySet: false,
  });
  const [aiKeyBusy, setAiKeyBusy] = useState(false);
  const [aiKeyMsg, setAiKeyMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!backendToken) return;
    fetch(apiUrl('/api/ai/config'), { headers: { Authorization: `Bearer ${backendToken}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => {
        const data = d as {
          ok?: boolean;
          provider?: AiProviderId;
          baseUrl?: string;
          model?: string;
          apiKeySet?: boolean;
        } | null;
        if (data?.ok) {
          setServerAi((prev) => ({
            ...prev,
            provider: data.provider || prev.provider,
            baseUrl: data.baseUrl || '',
            model: data.model || '',
            apiKey: '',
            apiKeySet: Boolean(data.apiKeySet),
          }));
        }
      })
      .catch(() => {});
  }, [backendToken]);

  const saveServerAiKey = async (clear = false) => {
    if (!backendToken) {
      setAiKeyMsg({
        kind: 'err',
        text: 'برای ثبت کلید، ابتدا در تب «بک‌اند و همگام‌سازی» وارد نشست مدیریت بک‌اند شوید.',
      });
      return;
    }
    setAiKeyBusy(true);
    setAiKeyMsg(null);
    try {
      const resp = await fetch(apiUrl('/api/ai/config'), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${backendToken}`,
        },
        body: JSON.stringify({
          provider: serverAi.provider,
          apiKey: clear ? '' : serverAi.apiKey,
          baseUrl: serverAi.baseUrl,
          model: serverAi.model,
          clearKey: clear,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        apiKeySet?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setAiKeyMsg({ kind: 'err', text: data.error || 'ذخیره کلید API ناموفق بود.' });
        return;
      }
      setServerAi((prev) => ({
        ...prev,
        apiKey: '',
        apiKeySet: clear ? false : Boolean(data.apiKeySet),
      }));
      if (!clear) {
        setInteg((prev) => ({ ...prev, aiActiveProvider: serverAi.provider }));
      }
      window.dispatchEvent(new Event('bazarara:refresh-status'));
      setAiKeyMsg({
        kind: 'ok',
        text: clear
          ? 'کلید ذخیره‌شده در سرور حذف شد.'
          : 'کلید و تنظیمات API به‌صورت امن در سرور ذخیره شد. حالا می‌توانید با دکمه «تست اتصال سرویس فعال» اتصال را بررسی کنید.',
      });
    } catch {
      setAiKeyMsg({ kind: 'err', text: 'خطا در ارتباط با سرور برای ذخیره کلید API.' });
    } finally {
      setAiKeyBusy(false);
    }
  };

  const addQuickPrompt = () => {
    const trimmed = newQuickPrompt.trim();
    if (!trimmed || quickList.length >= 8) return;
    setCms({ ...cms, aiQuickPrompts: [...quickList, trimmed.slice(0, 140)] });
    setNewQuickPrompt('');
  };

  const removeQuickPrompt = (idx: number) => {
    setCms({ ...cms, aiQuickPrompts: quickList.filter((_, i) => i !== idx) });
  };

  return (
    <div className="space-y-6">
      {/* Direct API Key Connection (any AI provider) */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#C81E3A]" />
            اتصال مستقیم API هر هوش مصنوعی از پنل مدیر
          </h3>
          <p className="text-xs text-neutral-500 mt-1 leading-6">
            کلید API را اینجا وارد کنید تا بدون دست‌زدن به فایل‌های سرور، مشاور خرید و ابزارهای هوش مصنوعی سایت فعال شوند. کلید فقط در سرور ذخیره می‌شود، هرگز در کد سایت یا مرورگر نمایش داده نمی‌شود. برای هر سرویس سازگار با OpenAI (DeepSeek، Grok، Mistral، Qwen، Metis و...) گزینه «API سفارشی» را انتخاب کنید و آدرس Base URL آن را وارد نمایید.
          </p>
        </div>

        {!backendToken && (
          <div className="text-xs rounded-xl px-4 py-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300 leading-6">
            برای ثبت یا تغییر کلید، ابتدا در تب «بک‌اند و همگام‌سازی» وارد نشست مدیریت بک‌اند شوید. تا آن زمان کلیدهای متغیرهای محیطی سرور (در صورت تنظیم) استفاده می‌شوند.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">سرویس هوش مصنوعی</label>
            <select
              value={serverAi.provider}
              onChange={(e) =>
                setServerAi((prev) => ({ ...prev, provider: e.target.value as AiProviderId }))
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="gemini">Gemini (گوگل)</option>
              <option value="openai">OpenAI (GPT)</option>
              <option value="openrouter">OpenRouter (همه مدل‌ها با یک کلید)</option>
              <option value="custom">API سفارشی سازگار با OpenAI (DeepSeek و...)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">نام مدل (اختیاری)</label>
            <input
              dir="ltr"
              value={serverAi.model}
              onChange={(e) => setServerAi((prev) => ({ ...prev, model: e.target.value }))}
              placeholder={
                serverAi.provider === 'gemini'
                  ? 'gemini-helium'
                  : serverAi.provider === 'openai'
                    ? 'gpt-4o-mini'
                    : serverAi.provider === 'openrouter'
                      ? 'google/gemini-2.5-flash'
                      : 'deepseek-chat'
              }
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">
              کلید API {serverAi.apiKeySet ? '(کلید جدید در سرور ذخیره شده است)' : ''}
            </label>
            <input
              type="password"
              dir="ltr"
              autoComplete="off"
              value={serverAi.apiKey}
              onChange={(e) => setServerAi((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder={serverAi.apiKeySet ? 'برای تغییر، کلید جدید را وارد کنید' : 'کلید API را وارد کنید'}
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">
              آدرس Base URL (فقط برای API سفارشی، سازگار با OpenAI و روی HTTPS عمومی)
            </label>
            <input
              dir="ltr"
              value={serverAi.baseUrl}
              onChange={(e) => setServerAi((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder="https://api.deepseek.com/v1"
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={aiKeyBusy || !backendToken}
            onClick={() => void saveServerAiKey(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C81E3A] hover:bg-[#A5162E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {aiKeyBusy ? 'در حال ذخیره...' : 'ذخیره امن کلید در سرور'}
          </button>
          {serverAi.apiKeySet && (
            <button
              type="button"
              disabled={aiKeyBusy || !backendToken}
              onClick={() => void saveServerAiKey(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف کلید ذخیره‌شده
            </button>
          )}
          {aiKeyMsg && (
            <span
              className={`text-xs font-medium px-3 py-2 rounded-lg ${
                aiKeyMsg.kind === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
              }`}
            >
              {aiKeyMsg.text}
            </span>
          )}
        </div>
      </div>

      {/* Provider Routing & Environment Status */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Bot className="w-5 h-5 text-[#C81E3A]" />
              انتخاب ارائه‌دهنده، مدل و کنترل API هوش مصنوعی
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              سرویس فعال، مدل، آدرس سرور (Base URL)، پرامپت‌ها و محدودیت‌ها را همین‌جا تنظیم کنید. کلیدهای محرمانه در متغیرهای محیطی سرور خوانده می‌شوند.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onTestProvider}
            className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
          >
            تست اتصال سرویس فعال
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {[
            { id: 'gemini' as AiProviderId, label: 'Gemini (پیش‌فرض)', env: 'GEMINI_API_KEY', ok: envStatus?.gemini },
            { id: 'openai' as AiProviderId, label: 'OpenAI (GPT)', env: 'OPENAI_API_KEY', ok: envStatus?.openai },
            { id: 'openrouter' as AiProviderId, label: 'OpenRouter', env: 'OPENROUTER_API_KEY', ok: envStatus?.openrouter },
            { id: 'custom' as AiProviderId, label: 'API سفارشی (HTTPS)', env: 'CUSTOM_AI_API_KEY', ok: envStatus?.customAi },
          ].map((p) => {
            const active = (integ.aiActiveProvider || 'gemini') === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setInteg({ ...integ, aiActiveProvider: p.id })}
                className={`text-right rounded-xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                  active
                    ? 'border-[#C81E3A] bg-[#C81E3A]/5'
                    : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                }`}
              >
                <p className="font-bold text-neutral-900 dark:text-white">{p.label}</p>
                <p className="text-[11px] font-mono-tabular text-neutral-500" dir="ltr">
                  {p.env}
                </p>
                <p className={p.ok ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                  {p.ok ? 'کلید سرور متصل' : 'نیازمند تنظیم در هاست/Secrets'}
                </p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">مدل Gemini</label>
            <select
              dir="ltr"
              value={integ.aiGeminiModel || 'gemini-helium'}
              onChange={(e) => setInteg({ ...integ, aiGeminiModel: e.target.value })}
              className="w-full px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="gemini-helium">gemini-helium (سریع و استاندارد)</option>
              <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (فوق‌العاده سبک)</option>
              <option value="gemini-4-hydrogen">gemini-4-hydrogen (تحلیل قوی‌تر)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">مدل OpenAI</label>
            <input
              dir="ltr"
              value={integ.aiOpenAiModel || ''}
              onChange={(e) => setInteg({ ...integ, aiOpenAiModel: e.target.value })}
              placeholder="gpt-4o-mini"
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">مدل OpenRouter</label>
            <input
              dir="ltr"
              value={integ.aiOpenRouterModel || ''}
              onChange={(e) => setInteg({ ...integ, aiOpenRouterModel: e.target.value })}
              placeholder="google/gemini-2.5-flash"
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">نام مدل API سفارشی</label>
            <input
              dir="ltr"
              value={integ.aiCustomModel || ''}
              onChange={(e) => setInteg({ ...integ, aiCustomModel: e.target.value })}
              placeholder="deepseek-chat / llama-3.3-70b"
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">
              آدرس Base URL سفارشی سازگار با OpenAI (فقط HTTPS عمومی)
            </label>
            <input
              dir="ltr"
              value={integ.aiCustomBaseUrl || ''}
              onChange={(e) => setInteg({ ...integ, aiCustomBaseUrl: e.target.value })}
              placeholder="https://api.deepseek.com/v1 یا پروکسی اختصاصی شما"
              className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={integ.aiFallbackToGemini !== false}
            onChange={(e) => setInteg({ ...integ, aiFallbackToGemini: e.target.checked })}
          />
          در صورت خطای سرویس خارجی، به صورت خودکار از Gemini داخلی استفاده شود (Fallback)
        </label>
      </div>

      {/* Limits & Modes */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <h3 className="text-base font-bold">محدودیت‌های مصرف و بخش‌های هوش مصنوعی</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">حداکثر طول پیام (کاراکتر)</label>
            <input
              type="number"
              min={50}
              max={2000}
              value={integ.aiMaxPromptLength ?? 600}
              onChange={(e) => {
                const v = Math.min(2000, Math.max(50, Number(e.target.value) || 600));
                setInteg({ ...integ, aiMaxPromptLength: v });
                setCms({ ...cms, aiMaxPromptLength: v });
              }}
              className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">سهمیه روزانه هر کاربر</label>
            <input
              type="number"
              min={1}
              max={500}
              value={integ.aiDailyLimitPerUser ?? 30}
              onChange={(e) => {
                const v = Math.min(500, Math.max(1, Number(e.target.value) || 30));
                setInteg({ ...integ, aiDailyLimitPerUser: v });
                setCms({ ...cms, aiDailyLimit: v });
              }}
              className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">فاصله بین دو درخواست (ثانیه)</label>
            <input
              type="number"
              min={0}
              max={300}
              value={integ.aiRequestCooldownSec ?? 3}
              onChange={(e) =>
                setInteg({
                  ...integ,
                  aiRequestCooldownSec: Math.min(300, Math.max(0, Number(e.target.value) || 0)),
                })
              }
              className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ToggleRow
            label="مشاور خرید مشتریان"
            desc="صفحه دستیار هوشمند در منوی اصلی سایت."
            checked={cms.aiModesShoppingEnabled !== false}
            onChange={(v) => setCms({ ...cms, aiModesShoppingEnabled: v })}
          />
          <ToggleRow
            label="تولید توضیحات کالا برای فروشندگان"
            desc="دکمه نوشتن متن محصول در پنل فروشنده."
            checked={cms.aiModesCopyEnabled !== false}
            onChange={(v) => setCms({ ...cms, aiModesCopyEnabled: v })}
          />
          <ToggleRow
            label="تولید عنوان و توضیحات سئو"
            desc="دکمه سئوی خودکار در پنل مدیر و فروشنده."
            checked={cms.aiModesSeoEnabled !== false}
            onChange={(v) => setCms({ ...cms, aiModesSeoEnabled: v })}
          />
          <ToggleRow
            label="گزارش تحلیلی مدیر"
            desc="تحلیل فروش و پیشنهادهای رشد در داشبورد اصلی."
            checked={cms.aiModesInsightEnabled !== false}
            onChange={(v) => setCms({ ...cms, aiModesInsightEnabled: v })}
          />
        </div>
      </div>

      {/* Custom System Prompts & Quick Commands */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <h3 className="text-base font-bold">پرامپت‌های سیستمی و دستورات آماده</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">عنوان صفحه دستیار هوشمند</label>
            <input
              value={cms.aiTitle || ''}
              onChange={(e) => setCms({ ...cms, aiTitle: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">پیام خوش‌آمدگویی اولیه</label>
            <input
              value={cms.aiWelcomeMessage || ''}
              onChange={(e) => setCms({ ...cms, aiWelcomeMessage: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">زیرعنوان صفحه دستیار هوشمند</label>
            <input
              value={cms.aiSubtitle || ''}
              maxLength={260}
              onChange={(e) => setCms({ ...cms, aiSubtitle: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">دستور سیستمی مشاور خرید</label>
            <textarea
              rows={2}
              value={integ.aiSystemPromptShopping || ''}
              onChange={(e) => setInteg({ ...integ, aiSystemPromptShopping: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">دستور سیستمی تولید توضیح محصول</label>
            <textarea
              rows={2}
              value={integ.aiSystemPromptCopy || ''}
              onChange={(e) => setInteg({ ...integ, aiSystemPromptCopy: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">دستور سیستمی تولید سئو</label>
            <textarea
              rows={2}
              value={integ.aiSystemPromptSeo || ''}
              onChange={(e) => setInteg({ ...integ, aiSystemPromptSeo: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">دستور سیستمی گزارش تحلیلی مدیر</label>
            <textarea
              rows={2}
              value={integ.aiSystemPromptInsight || ''}
              onChange={(e) => setInteg({ ...integ, aiSystemPromptInsight: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>

        <div className="space-y-2 pt-2">
          <label className="block text-xs font-medium">
            دستورات / سوالات آماده پیشنهادی به مشتری (حداکثر ۸ مورد)
          </label>
          <div className="flex gap-2">
            <input
              value={newQuickPrompt}
              onChange={(e) => setNewQuickPrompt(e.target.value)}
              placeholder="مثال: بهترین لپ‌تاپ دانشجویی زیر ۵۰ میلیون کدام است؟"
              className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
            <button
              type="button"
              onClick={addQuickPrompt}
              disabled={quickList.length >= 8}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" /> افزودن
            </button>
          </div>
          <div className="space-y-2">
            {quickList.map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                className="flex items-center justify-between gap-2 text-xs bg-neutral-50 dark:bg-neutral-900 rounded-lg px-3 py-2"
              >
                <span>{item}</span>
                <button
                  type="button"
                  onClick={() => removeQuickPrompt(idx)}
                  className="text-neutral-400 hover:text-rose-600 cursor-pointer"
                  aria-label="حذف دستور"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={onSaveAll}
          className="px-6 py-3 rounded-lg bg-[#C81E3A] text-white text-sm font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'در حال ذخیره...' : 'ذخیره تنظیمات هوش مصنوعی'}
        </button>
      </div>
    </div>
  );
}

export function AdminHostingTab() {
  const [copied, setCopied] = useState(false);

  const envTemplate = `NODE_ENV=production
PORT=10000
APP_URL=https://yourdomain.ir

# سرویس‌های هوش مصنوعی (هر کدام را که می‌خواهید پر کنید)
GEMINI_API_KEY=
OPENAI_API_KEY=
OPENROUTER_API_KEY=
CUSTOM_AI_API_KEY=
CUSTOM_AI_BASE_URL=

# پرداخت، پیامک و ربات تلگرام
ZARINPAL_MERCHANT_ID=
ZARINPAL_SANDBOX=true
KAVENEGAR_API_KEY=
TELEGRAM_BOT_TOKEN=`;

  const copyEnv = async () => {
    try {
      await navigator.clipboard.writeText(envTemplate);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard denied
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Server className="w-5 h-5 text-[#C81E3A]" />
            آماده استقرار روی هر هاست رایگان و ایرانی
          </h3>
          <p className="text-xs text-neutral-500 mt-1 leading-6">
            فایل‌های پیکربندی استاندارد، فشرده‌سازی، کش طولانی‌مدت و تقسیم هوشمند کدها (Code Splitting) در پروژه قرار گرفته‌اند تا روی هاست رایگان و اینترنت ایران با بالاترین سرعت و امتیاز گوگل اجرا شود.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-2">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">هاست رایگان Render</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              فایل <code className="font-mono-tabular">render.yaml</code> آماده است. ریپو گیت‌هاب را متصل کنید، مسیر سلامت <code className="font-mono-tabular">/api/health</code> تنظیم شده و پلن رایگان Node.js بدون هزینه اجرا می‌شود.
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-2">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">پلتفرم Vercel</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              فایل <code className="font-mono-tabular">vercel.json</code> شامل بازنویسی SPA، کش یک‌ساله فایل‌های استاتیک و هدرهای امنیتی برای بخش نمایشی سایت است. مسیرهای <code className="font-mono-tabular">/api</code> (پرداخت، پیامک، هوش مصنوعی و بک‌اند) روی Vercel اجرا نمی‌شوند؛ برای این قابلیت‌ها از Render یا VPS با Docker استفاده کنید.
            </p>
          </div>
          <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-2">
            <h4 className="font-bold text-sm text-neutral-900 dark:text-white">دایرکت ادمین / سی‌پنل ایرانی</h4>
            <p className="text-neutral-600 dark:text-neutral-400 leading-6">
              خروجی دستور <code className="font-mono-tabular">npm run build</code> داخل پوشه <code className="font-mono-tabular">dist/</code> همراه با <code className="font-mono-tabular">.htaccess</code> (فشرده‌سازی Gzip و روتینگ SPA) برای بخش نمایشی آماده آپلود در <code className="font-mono-tabular">public_html</code> است. مسیرهای <code className="font-mono-tabular">/api</code> روی هاست استاتیک اجرا نمی‌شوند و به سرور Node.js نیاز دارند.
            </p>
          </div>
        </div>

        <div className="border-t border-neutral-200 dark:border-neutral-800 pt-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold">قالب متغیرهای محیطی (.env) برای هاست</h4>
            <button
              type="button"
              onClick={() => void copyEnv()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'کپی شد' : 'کپی قالب .env'}
            </button>
          </div>
          <pre
            dir="ltr"
            className="text-left text-xs font-mono-tabular bg-neutral-950 text-neutral-100 rounded-xl p-4 overflow-x-auto leading-6"
          >
            {envTemplate}
          </pre>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">نقشه سایت گوگل</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/sitemap.xml</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">فایل ربات‌ها</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/robots.txt</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">بررسی سلامت سرور</p>
            <p className="font-mono-tabular font-semibold mt-0.5">/api/health</p>
          </div>
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-lg p-3">
            <p className="text-neutral-500">داده ساختاریافته</p>
            <p className="font-semibold mt-0.5">Schema.org JSON-LD</p>
          </div>
        </div>
      </div>
    </div>
  );
}
