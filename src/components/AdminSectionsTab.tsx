import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  LayoutTemplate,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatNumberFa, makeSafeId, resolveCategoryNames } from '../lib/format';
import type {
  CustomSection,
  CustomSectionFilterMode,
  CustomSectionLayout,
  CustomSectionTheme,
  Product,
  SiteSettings,
} from '../types';
import { ImageUploadField } from './ImageUploadField';

interface AdminSectionsTabProps {
  settings: SiteSettings;
  products: Product[];
  busy: boolean;
  onSaveSettings: (nextCms: SiteSettings, message: string) => Promise<boolean | void>;
}

const THEME_OPTIONS: { id: CustomSectionTheme; label: string; swatch: string }[] = [
  { id: 'obsidian', label: 'مشکی و طلایی لوکس', swatch: 'bg-gradient-to-br from-[#0b0d13] to-[#3d3115]' },
  { id: 'crimson', label: 'زرشکی جشنواره', swatch: 'bg-gradient-to-br from-[#6D0D20] to-[#C81E3A]' },
  { id: 'emerald', label: 'زمردی عید و بهار', swatch: 'bg-gradient-to-br from-[#06382E] to-[#0D9488]' },
  { id: 'sapphire', label: 'سرمه‌ای منطقه آزاد', swatch: 'bg-gradient-to-br from-[#0D2149] to-[#2563EB]' },
  { id: 'amber', label: 'کهربایی برنزی', swatch: 'bg-gradient-to-br from-[#4D2E05] to-[#B45309]' },
  { id: 'glass', label: 'شیشه‌ای روشن', swatch: 'bg-gradient-to-br from-neutral-100 to-neutral-300' },
];

const QUICK_TEMPLATES: Omit<CustomSection, 'id' | 'order'>[] = [
  {
    title: 'طرح فروش شگفت‌انگیز شب یلدا',
    subtitle: 'بیشترین تخفیف‌های بلندترین شب سال روی ۱۰ کالای منتخب با ضمانت اصالت و ارسال فوری.',
    badge: 'شگفت‌انگیز شب یلدا',
    theme: 'crimson',
    layout: 'grid',
    filterMode: 'label',
    labelKeyword: 'شب یلدا',
    ctaText: 'مشاهده همه کالاهای یلدا',
    countdownEnd: '2026-12-23T23:59:59',
    active: true,
  },
  {
    title: 'طرح شگفت‌انگیز منطقه آزاد',
    subtitle: 'کالاهای اصل و برندهای جهانی با قیمت رقابتی و عرضه مستقیم از فروشندگان برگزیده مناطق آزاد.',
    badge: 'شگفت‌انگیز منطقه آزاد',
    theme: 'sapphire',
    layout: 'banner_grid',
    filterMode: 'label',
    labelKeyword: 'منطقه آزاد',
    ctaText: 'مشاهده فروشگاه‌های منطقه آزاد',
    active: true,
  },
  {
    title: 'فروش ویژه عید و سال نو',
    subtitle: 'تخفیف‌های استثنایی نوروزی روی محبوب‌ترین کالاهای فروشگاه‌های تاییدشده همراه با ارسال سریع.',
    badge: 'جشنواره عید',
    theme: 'emerald',
    layout: 'grid',
    filterMode: 'discount',
    minDiscount: 5,
    ctaText: 'مشاهده همه تخفیف‌ها',
    active: true,
  },
  {
    title: 'کالکشن لوکس و پرچم‌دار',
    subtitle: 'انتخابی خاص از بهترین طراحی‌ها، گجت‌های پرچم‌دار و لوازم منزل با ضمانت اصالت.',
    badge: 'منتخب خاص',
    theme: 'obsidian',
    layout: 'spotlight',
    filterMode: 'featured',
    ctaText: 'کاوش در کالکشن',
    active: true,
  },
  {
    title: 'پیشنهادهای شگفت‌انگیز امروز',
    subtitle: 'بیشترین تخفیف‌های روز را قبل از اتمام موجودی انبار از دست ندهید.',
    badge: 'پیشنهاد ویژه',
    theme: 'crimson',
    layout: 'grid',
    filterMode: 'discount',
    minDiscount: 1,
    ctaText: 'خرید با تخفیف',
    active: true,
  },
];

function emptySectionDraft(order: number): CustomSection {
  return {
    id: makeSafeId('sec'),
    title: '',
    subtitle: '',
    badge: 'پیشنهاد ویژه',
    bannerUrl: '',
    theme: 'obsidian',
    layout: 'grid',
    filterMode: 'featured',
    category: '',
    labelKeyword: '',
    minDiscount: 5,
    productIds: [],
    ctaText: 'مشاهده همه',
    ctaCategory: '',
    countdownEnd: '',
    active: true,
    order,
  };
}

export function AdminSectionsTab({
  settings,
  products,
  busy,
  onSaveSettings,
}: AdminSectionsTabProps) {
  const sections = [...(settings.customSections || [])].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0)
  );
  const categoryNames = resolveCategoryNames(settings);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomSection>(() => emptySectionDraft(sections.length));
  const [productPickerQuery, setProductPickerQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const persistList = async (nextList: CustomSection[], msg: string) => {
    const normalized = nextList.map((s, idx) => ({ ...s, order: idx }));
    await onSaveSettings({ ...settings, customSections: normalized }, msg);
  };

  const resetForm = () => {
    setEditingId(null);
    setDraft(emptySectionDraft(sections.length));
    setProductPickerQuery('');
  };

  const handleApplyTemplate = (tpl: Omit<CustomSection, 'id' | 'order'>) => {
    setEditingId(null);
    setDraft({
      ...emptySectionDraft(sections.length),
      ...tpl,
      id: makeSafeId('sec'),
      order: sections.length,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    const clean: CustomSection = {
      ...draft,
      title: draft.title.trim().slice(0, 120),
      subtitle: (draft.subtitle || '').trim().slice(0, 260),
      badge: (draft.badge || '').trim().slice(0, 40),
      ctaText: (draft.ctaText || '').trim().slice(0, 50),
      bannerUrl: (draft.bannerUrl || '').trim().slice(0, 140000),
      productIds: (draft.productIds || []).slice(0, 10),
      minDiscount: Math.min(99, Math.max(0, Number(draft.minDiscount) || 0)),
    };

    if (editingId) {
      const next = sections.map((s) => (s.id === editingId ? clean : s));
      await persistList(next, `بخش «${clean.title}» بروزرسانی شد.`);
    } else {
      if (sections.length >= 8) {
        return;
      }
      await persistList([...sections, clean], `بخش جدید «${clean.title}» به صفحه اصلی اضافه شد.`);
    }
    resetForm();
  };

  const toggleProductInDraft = (pid: string) => {
    setDraft((prev) => {
      const current = prev.productIds || [];
      if (current.includes(pid)) {
        return { ...prev, productIds: current.filter((id) => id !== pid) };
      }
      if (current.length >= 10) return prev;
      return { ...prev, productIds: [...current, pid] };
    });
  };

  const filteredPickerProducts = products.filter((p) => {
    const q = productPickerQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.storeName.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header & Quick Templates */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <LayoutTemplate className="w-5 h-5 text-[#C81E3A]" />
              مدیریت بخش‌های ویژه صفحه اصلی
            </h3>
            <p className="text-xs text-neutral-500 mt-1 leading-6">
              بخش‌های سفارشی مانند «فروش ویژه عید»، «محصولات منطقه آزاد» یا «پیشنهادهای لوکس» بسازید، رنگ‌بندی و شمارش‌معکوس بگذارید و ترتیب آن‌ها را تنظیم کنید. (حداکثر ۸ بخش برای حفظ سرعت بالا)
            </p>
          </div>
          <span className="text-xs text-neutral-500 tabular-nums">
            {formatNumberFa(sections.length)} از ۸ بخش
          </span>
        </div>

        {/* 1-Click Quick Templates */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#C8A24A]" />
            شروع سریع با قالب آماده:
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.title}
                type="button"
                onClick={() => handleApplyTemplate(tpl)}
                className="px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 hover:border-[#C81E3A] text-xs font-medium transition-colors cursor-pointer"
              >
                + {tpl.title}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add / Edit Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-bold">
            {editingId ? `ویرایش بخش: ${draft.title}` : 'ساخت بخش ویژه جدید'}
          </h4>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              انصراف از ویرایش
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">عنوان بخش</span>
            <input
              required
              maxLength={120}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="مثلاً: فروش ویژه عید نوروز ۱۴۰۵"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">برچسب کوچک بالا</span>
            <input
              maxLength={40}
              value={draft.badge || ''}
              onChange={(e) => setDraft({ ...draft, badge: e.target.value })}
              placeholder="مثلاً: منطقه آزاد"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
          <label className="space-y-1 sm:col-span-3">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">توضیح کوتاه</span>
            <input
              maxLength={260}
              value={draft.subtitle || ''}
              onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
              placeholder="معرفی کوتاه جشنواره یا مزایای این بخش..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
        </div>

        {/* Theme picker */}
        <div className="space-y-2">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400 block">
            تم و ظاهر لوکس بخش
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {THEME_OPTIONS.map((t) => {
              const selected = draft.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, theme: t.id })}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    selected
                      ? 'border-[#C81E3A] ring-2 ring-[#C81E3A]/20 bg-neutral-50 dark:bg-neutral-800 font-bold'
                      : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-400'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-md shrink-0 border border-black/10 ${t.swatch}`} />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Layout + Filter mode + CTA + Countdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">چیدمان</span>
            <select
              value={draft.layout}
              onChange={(e) => setDraft({ ...draft, layout: e.target.value as CustomSectionLayout })}
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="grid">شبکه ۴ ستونه کالا</option>
              <option value="banner_grid">بنر کنار + محصولات</option>
              <option value="spotlight">اسپات‌لایت ۳ ستونه بزرگ</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">نحوه انتخاب محصولات</span>
            <select
              value={draft.filterMode}
              onChange={(e) =>
                setDraft({ ...draft, filterMode: e.target.value as CustomSectionFilterMode })
              }
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="featured">محصولات منتخب (خودکار)</option>
              <option value="discount">کالاهای تخفیف‌دار</option>
              <option value="category">بر اساس دسته‌بندی</option>
              <option value="label">بر اساس برچسب یا کلیدواژه</option>
              <option value="manual">انتخاب دستی تک‌تک کالاها</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">متن دکمه</span>
            <input
              maxLength={50}
              value={draft.ctaText || ''}
              onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })}
              placeholder="مشاهده همه"
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              دسته‌بندی مقصد دکمه (اختیاری)
            </span>
            <select
              value={draft.ctaCategory || ''}
              onChange={(e) => setDraft({ ...draft, ctaCategory: e.target.value })}
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="">بدون دسته‌بندی</option>
              {categoryNames.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              لینک بیرونی دکمه (اختیاری)
            </span>
            <input
              dir="ltr"
              maxLength={250}
              value={draft.ctaUrl || ''}
              onChange={(e) => setDraft({ ...draft, ctaUrl: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              شمارش‌معکوس تا (اختیاری)
            </span>
            <input
              type="date"
              dir="ltr"
              value={(draft.countdownEnd || '').slice(0, 10)}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  countdownEnd: e.target.value ? `${e.target.value}T23:59:59` : '',
                })
              }
              className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
        </div>

        {/* Dynamic filter fields */}
        {draft.filterMode === 'category' && (
          <label className="block space-y-1 max-w-xs">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              دسته‌بندی هدف
            </span>
            <select
              value={draft.category || ''}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            >
              <option value="">انتخاب کنید...</option>
              {categoryNames.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        )}

        {draft.filterMode === 'discount' && (
          <label className="block space-y-1 max-w-xs">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              حداقل درصد تخفیف
            </span>
            <input
              type="number"
              min={0}
              max={99}
              value={draft.minDiscount ?? 5}
              onChange={(e) => setDraft({ ...draft, minDiscount: Number(e.target.value) })}
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </label>
        )}

        {draft.filterMode === 'label' && (
          <label className="block space-y-1 max-w-sm">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              برچسب یا کلمه کلیدی (مثلاً: منطقه آزاد، عید، اصل)
            </span>
            <input
              value={draft.labelKeyword || ''}
              onChange={(e) => setDraft({ ...draft, labelKeyword: e.target.value })}
              placeholder="کلمه کلیدی..."
              className="w-full px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </label>
        )}

        {draft.filterMode === 'manual' && (
          <div className="space-y-2 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 bg-neutral-50/70 dark:bg-neutral-900/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold">
                انتخاب دستی محصولات ({formatNumberFa((draft.productIds || []).length)} از ۱۰)
              </span>
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={productPickerQuery}
                  onChange={(e) => setProductPickerQuery(e.target.value)}
                  placeholder="جستجوی محصول..."
                  className="w-full pr-8 pl-3 py-1.5 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pt-1">
              {filteredPickerProducts.map((p) => {
                const picked = (draft.productIds || []).includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProductInDraft(p.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-right text-xs transition-colors cursor-pointer ${
                      picked
                        ? 'border-[#C81E3A] bg-rose-50 dark:bg-rose-950/30 font-semibold text-neutral-900 dark:text-white'
                        : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-neutral-400'
                    }`}
                  >
                    <span className="truncate">{p.title}</span>
                    {picked && <Check className="w-3.5 h-3.5 text-[#C81E3A] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {draft.layout === 'banner_grid' && (
          <ImageUploadField
            label="تصویر بنر کناری بخش (اختیاری)"
            value={draft.bannerUrl || ''}
            onChange={(url) => setDraft({ ...draft, bannerUrl: url })}
            preset="gallery"
            previewAspect="wide"
            hint="برای سرعت و پایداری بالای ذخیره‌سازی، تصویر به‌صورت بهینه فشرده می‌شود."
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
            />
            بخش بلافاصله در صفحه اصلی نمایش داده شود
          </label>
          <button
            type="submit"
            disabled={busy || (!editingId && sections.length >= 8)}
            className="brand-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'ذخیره تغییرات بخش' : 'افزودن بخش به صفحه اصلی'}
          </button>
        </div>
      </form>

      {/* Active Sections List */}
      <div className="space-y-3">
        {sections.length === 0 ? (
          <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center text-xs text-neutral-500">
            هنوز بخش سفارشی اضافه نشده است. از قالب‌های آماده بالا استفاده کنید.
          </div>
        ) : (
          sections.map((sec, idx) => {
            const themeMeta = THEME_OPTIONS.find((t) => t.id === sec.theme) || THEME_OPTIONS[0];
            return (
              <div
                key={sec.id}
                className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`w-10 h-10 rounded-xl shrink-0 border border-black/10 ${themeMeta.swatch}`} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                        {sec.title}
                      </h4>
                      <span className="text-[11px] text-neutral-500">
                        · {sec.active ? 'فعال' : 'مخفی'}
                        {sec.badge ? ` · ${sec.badge}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 truncate mt-0.5 max-w-md">
                      {sec.subtitle || 'بدون توضیح'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    onClick={() => {
                      const next = [...sections];
                      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                      void persistList(next, 'ترتیب بخش‌ها بروزرسانی شد.');
                    }}
                    title="بالا"
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === sections.length - 1}
                    onClick={() => {
                      const next = [...sections];
                      [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                      void persistList(next, 'ترتیب بخش‌ها بروزرسانی شد.');
                    }}
                    title="پایین"
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const next = sections.map((s) =>
                        s.id === sec.id ? { ...s, active: !s.active } : s
                      );
                      void persistList(next, sec.active ? 'بخش موقتاً مخفی شد.' : 'بخش فعال شد.');
                    }}
                    title={sec.active ? 'مخفی کردن' : 'نمایش دادن'}
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                  >
                    {sec.active ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5 text-neutral-400" />}
                  </button>
                  <button
                    type="button"
                    disabled={busy || sections.length >= 8}
                    onClick={() => {
                      const copy: CustomSection = {
                        ...sec,
                        id: makeSafeId('sec'),
                        title: `${sec.title} (کپی)`,
                        order: sections.length,
                      };
                      void persistList([...sections, copy], 'کپی از بخش ایجاد شد.');
                    }}
                    title="کپی بخش"
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] disabled:opacity-35 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(sec.id);
                      setDraft({ ...sec });
                    }}
                    title="ویرایش"
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {confirmDeleteId === sec.id ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void persistList(
                          sections.filter((s) => s.id !== sec.id),
                          `بخش «${sec.title}» حذف شد.`
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      تایید حذف
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(sec.id)}
                      title="حذف"
                      className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
