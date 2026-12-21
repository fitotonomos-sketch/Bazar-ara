import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarClock, Check, Copy, Megaphone, Palette, Pencil, Plus, Save, Tag, Trash2, X } from 'lucide-react';
import type { CampaignTheme, Product, PromotionCampaign, SiteCategory, Store } from '../types';
import { formatNumberFa, formatToman, makeSafeId } from '../lib/format';
import { isCampaignActive } from '../lib/promotions';
import {
  CAMPAIGN_THEME_PRESETS,
  resolveCampaignTheme,
  sanitizeHexColor,
} from '../lib/campaignThemes';

interface AdminCampaignsTabProps {
  campaigns: PromotionCampaign[];
  products: Product[];
  stores: Store[];
  categories: SiteCategory[];
  promoTickerEnabled?: boolean;
  promoTickerText?: string;
  busy?: boolean;
  onChange: (next: PromotionCampaign[]) => void;
  onChangeTicker?: (patch: { promoTickerEnabled?: boolean; promoTickerText?: string }) => void;
  onSave: () => void;
}

const emptyCampaign = (): PromotionCampaign => ({
  id: makeSafeId('cmp'),
  name: '',
  type: 'percentage',
  value: 10,
  scope: 'all',
  active: true,
  startsAt: '',
  endsAt: '',
  couponCode: '',
  minimumOrderAmount: 0,
  usageLimit: 0,
  usedCount: 0,
  productIds: [],
  theme: 'crimson',
  accentColor: '#C81E3A',
  secondaryColor: '#6D0D20',
});

export function AdminCampaignsTab({
  campaigns,
  products,
  stores,
  categories,
  promoTickerEnabled = true,
  promoTickerText = '',
  busy,
  onChange,
  onChangeTicker,
  onSave,
}: AdminCampaignsTabProps) {
  const [draft, setDraft] = useState<PromotionCampaign | null>(null);
  const [productIdsText, setProductIdsText] = useState('');
  const sorted = useMemo(() => [...campaigns].sort((a, b) => Number(b.active) - Number(a.active)), [campaigns]);

  const startNew = () => {
    setDraft(emptyCampaign());
    setProductIdsText('');
  };

  const edit = (campaign: PromotionCampaign) => {
    const resolved = resolveCampaignTheme(campaign);
    setDraft({
      ...campaign,
      theme: campaign.theme || resolved.id,
      accentColor: sanitizeHexColor(campaign.accentColor, resolved.accentHex),
      secondaryColor: sanitizeHexColor(campaign.secondaryColor, resolved.secondaryHex),
    });
    setProductIdsText((campaign.productIds || []).join(', '));
  };

  const selectThemePreset = (presetId: CampaignTheme) => {
    if (!draft) return;
    const preset = CAMPAIGN_THEME_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setDraft({
      ...draft,
      theme: presetId,
      accentColor: presetId === 'custom' ? (draft.accentColor || preset.defaultAccent) : preset.defaultAccent,
      secondaryColor: presetId === 'custom' ? (draft.secondaryColor || preset.defaultSecondary) : preset.defaultSecondary,
    });
  };

  const saveDraft = () => {
    if (!draft || draft.name.trim().length < 3) return;
    if (!Number.isFinite(Number(draft.value)) || Number(draft.value) <= 0) return;
    if (draft.scope === 'category' && !draft.category) return;
    if (draft.scope === 'store' && !draft.storeId) return;
    const selectedIds = productIdsText.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 100);
    if (draft.scope === 'products' && selectedIds.length === 0) return;
    if (draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)) return;
    const resolved = resolveCampaignTheme(draft);
    const next: PromotionCampaign = {
      ...draft,
      name: draft.name.trim().slice(0, 100),
      value: draft.type === 'percentage' ? Math.min(90, Math.max(1, Number(draft.value))) : Math.max(1, Number(draft.value)),
      couponCode: draft.couponCode?.trim().toLocaleUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32) || '',
      minimumOrderAmount: Math.max(0, Number(draft.minimumOrderAmount) || 0),
      usageLimit: Math.max(0, Math.floor(Number(draft.usageLimit) || 0)),
      productIds: selectedIds,
      theme: draft.theme || resolved.id,
      accentColor: sanitizeHexColor(draft.accentColor, resolved.accentHex),
      secondaryColor: sanitizeHexColor(draft.secondaryColor, resolved.secondaryHex),
      updatedAt: new Date().toISOString(),
    };
    const exists = campaigns.some((item) => item.id === next.id);
    onChange(exists ? campaigns.map((item) => (item.id === next.id ? next : item)) : [next, ...campaigns].slice(0, 50));
    setDraft(null);
  };

  const remove = (id: string) => onChange(campaigns.filter((item) => item.id !== id));
  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      /* clipboard can be unavailable */
    }
  };

  const draftPreviewTheme = draft ? resolveCampaignTheme(draft) : null;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#12151B]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold">
              <Megaphone className="h-4 w-4 text-[#C81E3A]" /> تخفیف‌ها و کمپین‌های تبلیغاتی
            </h3>
            <p className="mt-1 text-xs leading-6 text-neutral-500">
              کمپین درصدی یا مبلغ ثابت، محدود به کل فروشگاه، دسته، فروشنده یا محصولات مشخص؛ با زمان‌بندی، کد تخفیف و تم رنگی اختصاصی برای هر کمپین.
            </p>
          </div>
          <button
            type="button"
            onClick={startNew}
            className="brand-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" /> کمپین جدید
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Summary label="کل کمپین‌ها" value={campaigns.length} />
          <Summary label="فعال و معتبر" value={campaigns.filter((campaign) => isCampaignActive(campaign)).length} />
          <Summary label="دارای کد تخفیف" value={campaigns.filter((item) => Boolean(item.couponCode)).length} />
          <Summary label="محصولات منتشرشده" value={products.filter((item) => item.status === 'published').length} />
        </div>
      </section>

      {onChangeTicker && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#12151B] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                نوار متحرک تبلیغات ویژه بالای سایت
              </h4>
              <p className="mt-0.5 text-xs text-neutral-500">
                کمپین‌های فعال (به‌همراه کد تخفیف قابل کپی) و مبلغ ارسال رایگان به‌صورت خودکار در این نوار نمایش داده می‌شوند.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-200 cursor-pointer">
              <input
                type="checkbox"
                checked={promoTickerEnabled}
                onChange={(e) => onChangeTicker({ promoTickerEnabled: e.target.checked })}
                className="accent-[#C81E3A] h-4 w-4"
              />
              <span>نمایش نوار متحرک</span>
            </label>
          </div>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
              پیام‌های اضافی دلخواه (برای جدا کردن چند پیام از علامت | استفاده کنید)
            </label>
            <input
              value={promoTickerText}
              onChange={(e) => onChangeTicker({ promoTickerText: e.target.value.slice(0, 400) })}
              maxLength={400}
              placeholder="مثال: ارسال سریع به سراسر کشور | تضمین اصالت کالا | پشتیبانی ۷ روز هفته"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-xs dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={onSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" /> ذخیره تنظیمات نوار و کمپین‌ها
            </button>
          </div>
        </section>
      )}

      {draft && draftPreviewTheme && (
        <section className="smooth-enter rounded-2xl border border-[#C81E3A]/30 bg-white p-5 dark:bg-[#12151B] space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-sm">
              {campaigns.some((item) => item.id === draft.id) ? 'ویرایش کمپین' : 'ساخت کمپین تازه'}
            </h4>
            <button
              type="button"
              onClick={() => setDraft(null)}
              aria-label="بستن"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="نام کمپین">
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={100} placeholder="مثلاً جشنواره پایان فصل" className={inputClass} />
            </Field>
            <Field label="توضیح کمپین">
              <input value={draft.description || ''} onChange={(e) => setDraft({ ...draft, description: e.target.value.slice(0, 220) })} maxLength={220} placeholder="هدف یا پیام کمپین برای تیم فروش" className={inputClass} />
            </Field>
            <Field label="نوع تخفیف">
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as PromotionCampaign['type'] })} className={inputClass}>
                <option value="percentage">درصدی</option>
                <option value="fixed">مبلغ ثابت (تومان)</option>
              </select>
            </Field>
            <Field label={draft.type === 'percentage' ? 'درصد تخفیف (۱ تا ۹۰)' : 'مبلغ تخفیف (تومان)'}>
              <input type="number" min="1" max={draft.type === 'percentage' ? 90 : undefined} value={draft.value} onChange={(e) => setDraft({ ...draft, value: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="محدوده اجرا">
              <select value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value as PromotionCampaign['scope'] })} className={inputClass}>
                <option value="all">همه محصولات</option>
                <option value="category">یک دسته‌بندی</option>
                <option value="store">یک فروشگاه</option>
                <option value="products">محصولات انتخابی</option>
              </select>
            </Field>
            {draft.scope === 'category' && (
              <Field label="دسته‌بندی">
                <select value={draft.category || ''} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={inputClass}>
                  <option value="">انتخاب دسته</option>
                  {categories.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                </select>
              </Field>
            )}
            {draft.scope === 'store' && (
              <Field label="فروشگاه">
                <select value={draft.storeId || ''} onChange={(e) => setDraft({ ...draft, storeId: e.target.value })} className={inputClass}>
                  <option value="">انتخاب فروشگاه</option>
                  {stores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </Field>
            )}
            {draft.scope === 'products' && (
              <Field label="شناسه محصولات (با ویرگول جدا شود)" wide>
                <input dir="ltr" value={productIdsText} onChange={(e) => setProductIdsText(e.target.value)} placeholder={products.slice(0, 2).map((item) => item.id).join(', ')} className={`${inputClass} text-left font-mono`} />
                <span className="text-[10px] text-neutral-500">برای نمونه: {products.slice(0, 3).map((item) => item.id).join('، ')}</span>
              </Field>
            )}
            <Field label="کد تخفیف اختیاری">
              <input dir="ltr" value={draft.couponCode || ''} onChange={(e) => setDraft({ ...draft, couponCode: e.target.value.toLocaleUpperCase() })} maxLength={32} placeholder="BAZARARA20" className={`${inputClass} text-left font-mono`} />
            </Field>
            <Field label="حداقل مبلغ سبد (تومان)">
              <input type="number" min="0" value={draft.minimumOrderAmount || 0} onChange={(e) => setDraft({ ...draft, minimumOrderAmount: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="سقف استفاده (۰ = نامحدود)">
              <input type="number" min="0" value={draft.usageLimit || 0} onChange={(e) => setDraft({ ...draft, usageLimit: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="شروع کمپین">
              <input type="datetime-local" value={draft.startsAt || ''} onChange={(e) => setDraft({ ...draft, startsAt: e.target.value })} className={inputClass} />
            </Field>
            <Field label="پایان کمپین">
              <input type="datetime-local" value={draft.endsAt || ''} onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })} className={inputClass} />
            </Field>
            <Field label="متن کوتاه بنر">
              <input value={draft.bannerText || ''} onChange={(e) => setDraft({ ...draft, bannerText: e.target.value })} maxLength={70} placeholder="فرصت محدود خرید با تخفیف ویژه" className={inputClass} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 px-3 text-xs dark:border-neutral-700 cursor-pointer">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} className="accent-[#C81E3A]" />
              فعال‌سازی کمپین
            </label>
          </div>

          {/* Campaign Theme Personalization */}
          <div className="space-y-4 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[#C81E3A]" />
                <h5 className="text-xs font-bold text-neutral-900 dark:text-white">شخصی‌سازی تم ظاهری کمپین</h5>
              </div>
              <span className="text-[11px] text-neutral-500">
                رنگ نشان تخفیف، یادداشت کمپین روی کارت کالا و بنر این کمپین
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
              {CAMPAIGN_THEME_PRESETS.map((preset) => {
                const selected = (draft.theme || draftPreviewTheme.id) === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectThemePreset(preset.id)}
                    className={`group flex flex-col items-stretch gap-2 rounded-xl border p-2 text-right transition-all cursor-pointer ${
                      selected
                        ? 'border-[#C81E3A] bg-white shadow-sm ring-1 ring-[#C81E3A]/30 dark:bg-[#12151B]'
                        : 'border-neutral-200 bg-white/70 hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#12151B]/70 dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className={`relative h-9 w-full rounded-lg ${preset.swatch} border border-black/10`}>
                      {selected && (
                        <span className="absolute left-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[#C81E3A] shadow">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <span className="truncate text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
                      {preset.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Custom hex pickers (always editable for fine tuning, highlighted on custom mode) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                رنگ اصلی نشان و تاکید (Hex)
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={sanitizeHexColor(draft.accentColor, draftPreviewTheme.accentHex)}
                    onChange={(e) => setDraft({ ...draft, theme: 'custom', accentColor: e.target.value.toUpperCase() })}
                    aria-label="انتخاب رنگ اصلی کمپین"
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-neutral-200 bg-white p-1 dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <input
                    dir="ltr"
                    value={draft.accentColor || draftPreviewTheme.accentHex}
                    onChange={(e) => setDraft({ ...draft, theme: 'custom', accentColor: e.target.value })}
                    placeholder="#C81E3A"
                    maxLength={7}
                    className={`${inputClass} text-left font-mono`}
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                رنگ پس‌زمینه / مکمل گرادیان (Hex)
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={sanitizeHexColor(draft.secondaryColor, draftPreviewTheme.secondaryHex)}
                    onChange={(e) => setDraft({ ...draft, theme: 'custom', secondaryColor: e.target.value.toUpperCase() })}
                    aria-label="انتخاب رنگ مکمل کمپین"
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-neutral-200 bg-white p-1 dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <input
                    dir="ltr"
                    value={draft.secondaryColor || draftPreviewTheme.secondaryHex}
                    onChange={(e) => setDraft({ ...draft, theme: 'custom', secondaryColor: e.target.value })}
                    placeholder="#6D0D20"
                    maxLength={7}
                    className={`${inputClass} text-left font-mono`}
                  />
                </div>
              </label>
            </div>

            {/* Live Visual Preview */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div
                style={draftPreviewTheme.surfaceStyle}
                className={`lg:col-span-8 hover-sheen rounded-2xl border p-4 sm:p-5 transition-all duration-300 ${
                  draftPreviewTheme.isDark ? 'text-white' : 'text-neutral-900'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className={`text-[11px] font-medium ${draftPreviewTheme.isDark ? 'text-white/80' : 'text-neutral-500'}`}>
                      پیش‌نمایش بنر کمپین · {draftPreviewTheme.label}
                    </p>
                    <h6 className="text-base font-bold">
                      {draft.name.trim() || 'عنوان کمپین تبلیغاتی شما'}
                    </h6>
                    <p className={`text-xs ${draftPreviewTheme.isDark ? 'text-white/85' : 'text-neutral-600'}`}>
                      {draft.bannerText?.trim() || draft.description?.trim() || 'فرصت محدود خرید با تخفیف ویژه برای مشتریان بازارآرا'}
                    </p>
                  </div>
                  <span
                    style={draftPreviewTheme.ctaStyle}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shadow-sm tabular-nums whitespace-nowrap"
                  >
                    {draft.type === 'percentage'
                      ? `${formatNumberFa(draft.value || 0)}٪ تخفیف`
                      : `${formatToman(draft.value || 0)} تخفیف`}
                  </span>
                </div>
                {draft.couponCode?.trim() && (
                  <p className={`mt-3 text-[11px] font-medium ${draftPreviewTheme.isDark ? 'text-white/85' : 'text-neutral-600'}`}>
                    کد تخفیف: <span className="font-mono font-bold" dir="ltr">{draft.couponCode.trim().toLocaleUpperCase()}</span>
                  </p>
                )}
              </div>

              <div className="lg:col-span-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#12151B] flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-neutral-500">پیش‌نمایش نشان روی کارت کالا</span>
                  <span
                    style={draftPreviewTheme.badgeStyle}
                    className="rounded-lg px-2 py-0.5 text-[11px] font-bold shadow-sm tabular-nums"
                  >
                    {draft.type === 'percentage'
                      ? `${formatNumberFa(Math.min(90, Math.max(1, draft.value || 10)))}٪-`
                      : 'تخفیف'}
                  </span>
                </div>
                <p style={draftPreviewTheme.noteStyle} className="text-[11px] font-semibold leading-5">
                  {draft.bannerText?.trim() || draft.name.trim() || 'پیشنهاد فعال کمپین'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="rounded-xl border border-neutral-300 px-4 py-2.5 text-xs dark:border-neutral-700 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={saveDraft}
              disabled={
                draft.name.trim().length < 3 ||
                Number(draft.value) <= 0 ||
                (draft.scope === 'category' && !draft.category) ||
                (draft.scope === 'store' && !draft.storeId) ||
                (draft.scope === 'products' && !productIdsText.trim()) ||
                Boolean(draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt))
              }
              className="brand-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" /> ثبت کمپین
            </button>
          </div>
        </section>
      )}

      <section className="space-y-3">
        {sorted.map((campaign) => {
          const active = isCampaignActive(campaign);
          const resolvedTheme = resolveCampaignTheme(campaign);
          const scopeLabel =
            campaign.scope === 'all'
              ? 'همه محصولات'
              : campaign.scope === 'category'
              ? campaign.category || 'دسته انتخاب نشده'
              : campaign.scope === 'store'
              ? stores.find((item) => item.id === campaign.storeId)?.name || 'فروشگاه انتخاب نشده'
              : `${formatNumberFa(campaign.productIds?.length || 0)} محصول`;
          return (
            <article
              key={campaign.id}
              className="card-interactive rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#12151B] sm:p-5"
              style={resolvedTheme.cardBorderStyle}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    style={resolvedTheme.swatchStyle}
                    title={`تم: ${resolvedTheme.label}`}
                    className="mt-0.5 h-10 w-10 shrink-0 rounded-xl border border-black/10 shadow-sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h4 className="font-bold text-sm text-neutral-900 dark:text-white">{campaign.name}</h4>
                      <span className="text-[11px] font-medium text-neutral-500">
                        · {active ? 'فعال' : campaign.active ? 'زمان‌بندی‌شده/منقضی' : 'غیرفعال'}
                      </span>
                      <span className="text-[11px] text-neutral-400">· تم {resolvedTheme.label}</span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-500">
                      {scopeLabel} ·{' '}
                      {campaign.type === 'percentage'
                        ? `${formatNumberFa(campaign.value)}٪ تخفیف`
                        : `${formatToman(campaign.value)} تخفیف`}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-neutral-500">
                      {campaign.couponCode && (
                        <button
                          type="button"
                          onClick={() => void copyCode(campaign.couponCode || '')}
                          className="inline-flex items-center gap-1 font-mono font-bold cursor-pointer"
                          style={resolvedTheme.noteStyle}
                        >
                          <Tag className="h-3 w-3" />
                          {campaign.couponCode}
                          <Copy className="h-3 w-3" />
                        </button>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3" />
                        {campaign.endsAt ? `پایان: ${new Date(campaign.endsAt).toLocaleString('fa-IR')}` : 'بدون تاریخ پایان'}
                      </span>
                      {campaign.usageLimit ? (
                        <span>
                          مصرف: {formatNumberFa(campaign.usedCount || 0)} / {formatNumberFa(campaign.usageLimit)}
                        </span>
                      ) : (
                        <span>سقف استفاده نامحدود</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => edit(campaign)}
                    aria-label="ویرایش کمپین"
                    className="rounded-lg border border-neutral-200 p-2 hover:border-[#C81E3A] dark:border-neutral-700 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(campaign.id)}
                    aria-label="حذف کمپین"
                    className="rounded-lg border border-neutral-200 p-2 text-rose-600 hover:border-rose-400 dark:border-neutral-700 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {!sorted.length && (
          <div className="rounded-2xl border border-dashed border-neutral-300 p-10 text-center text-xs text-neutral-500 dark:border-neutral-700">
            هنوز کمپینی ثبت نشده است. با ساخت اولین کمپین، می‌توانید تخفیف را برای کل کاتالوگ یا محصولات مشخص فعال کنید.
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
        <p className="text-xs text-neutral-500">
          تغییرات تم و تنظیمات کمپین‌ها پس از ذخیره بلافاصله در کارت محصولات و بنرهای سایت اعمال می‌شوند.
        </p>
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          className="brand-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {busy ? 'در حال ذخیره...' : 'ذخیره کمپین‌ها'}
        </button>
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
      <p className="text-[10px] text-neutral-500">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">{formatNumberFa(value)}</p>
    </div>
  );
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-400 ${wide ? 'sm:col-span-2 xl:col-span-3' : ''}`}>
      {label}
      {children}
    </label>
  );
}

const inputClass =
  'w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-xs text-neutral-900 outline-none focus:border-[#C81E3A] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white';
