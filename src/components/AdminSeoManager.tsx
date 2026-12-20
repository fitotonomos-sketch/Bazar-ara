import { apiUrl } from '../lib/api';
import { useState } from 'react';
import { Globe, Layers, LayoutGrid, Loader2, Search, Sparkles } from 'lucide-react';
import { resolveCategoryNames } from '../lib/format';
import type { IntegrationConfig, SeoMetaEntry, SiteSettings } from '../types';

interface AdminSeoManagerProps {
  settings: SiteSettings;
  integrationConfig: IntegrationConfig;
  onChange: (next: SiteSettings) => void;
  onFeedback: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const SECTION_ITEMS: { key: string; label: string; path: string }[] = [
  { key: 'stores', label: 'فروشگاه‌ها', path: '/stores' },
  { key: 'sell', label: 'فروشنده شوید', path: '/sell' },
  { key: 'ai', label: 'دستیار هوشمند', path: '/ai' },
  { key: 'orders', label: 'پیگیری سفارش‌ها', path: '/orders' },
];

export function AdminSeoManager({
  settings,
  integrationConfig,
  onChange,
  onFeedback,
}: AdminSeoManagerProps) {
  const [scope, setScope] = useState<'section' | 'category'>('section');
  const [activeKey, setActiveKey] = useState<string>(SECTION_ITEMS[0].key);
  const [aiLoading, setAiLoading] = useState(false);
  const categoryNames = resolveCategoryNames(settings);

  const activeMap =
    scope === 'section' ? settings.sectionSeo || {} : settings.categorySeo || {};
  const entry: SeoMetaEntry = activeMap[activeKey] || {};

  const activeLabel =
    scope === 'section'
      ? SECTION_ITEMS.find((i) => i.key === activeKey)?.label || activeKey
      : activeKey;

  const activePath =
    scope === 'section'
      ? SECTION_ITEMS.find((i) => i.key === activeKey)?.path || '/'
      : `/?category=${encodeURIComponent(activeKey)}`;

  const previewOrigin = (settings.canonicalUrl || 'https://bazarara.ir').replace(/\/$/, '');

  const updateEntry = (patch: Partial<SeoMetaEntry>) => {
    const merged: SeoMetaEntry = { ...entry, ...patch };
    if (scope === 'section') {
      onChange({
        ...settings,
        sectionSeo: {
          ...(settings.sectionSeo || {}),
          [activeKey]: merged,
        },
      });
    } else {
      onChange({
        ...settings,
        categorySeo: {
          ...(settings.categorySeo || {}),
          [activeKey]: merged,
        },
      });
    }
  };

  const handleScopeChange = (nextScope: 'section' | 'category') => {
    setScope(nextScope);
    setActiveKey(nextScope === 'section' ? SECTION_ITEMS[0].key : (categoryNames[0] || 'کالای دیجیتال'));
  };

  const handleOptimizeWithAi = async () => {
    if (settings.aiEnabled === false || settings.aiModesSeoEnabled === false) {
      onFeedback('هوش مصنوعی یا حالت بهینه‌سازی سئو در تنظیمات غیرفعال است.', 'info');
      return;
    }
    const provider = integrationConfig.aiActiveProvider || 'gemini';
    const model =
      provider === 'openai'
        ? integrationConfig.aiOpenAiModel
        : provider === 'openrouter'
        ? integrationConfig.aiOpenRouterModel
        : provider === 'custom'
        ? integrationConfig.aiCustomModel
        : integrationConfig.aiGeminiModel;

    setAiLoading(true);
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'seo_meta',
          prompt:
            scope === 'section'
              ? `تولید عنوان و توضیحات و کلمات کلیدی سئو حرفه‌ای برای صفحه بخش «${activeLabel}» در بازار چندفروشندگی ${settings.siteName}`
              : `تولید عنوان و توضیحات و کلمات کلیدی سئو حرفه‌ای برای صفحه دسته‌بندی «${activeLabel}» در فروشگاه اینترنتی ${settings.siteName}`,
          context: `نام سایت: ${settings.siteName}\nشعار: ${settings.siteTagline || ''}\nآدرس صفحه: ${activePath}`,
          provider,
          model: model || undefined,
          customBaseUrl: provider === 'custom' ? integrationConfig.aiCustomBaseUrl || undefined : undefined,
          systemPrompt: integrationConfig.aiSystemPromptSeo || undefined,
          fallbackToGemini: integrationConfig.aiFallbackToGemini !== false,
          maxPromptLength: settings.aiMaxPromptLength ?? integrationConfig.aiMaxPromptLength ?? 600,
          dailyLimit: settings.aiDailyLimit ?? integrationConfig.aiDailyLimitPerUser ?? 30,
          cooldownSec: integrationConfig.aiRequestCooldownSec ?? 3,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onFeedback(data.error || 'خطا در بهینه‌سازی سئو با هوش مصنوعی.', 'error');
        return;
      }
      const r = data.result || {};
      const keywordsStr = Array.isArray(r.keywords)
        ? r.keywords.filter(Boolean).join('، ')
        : typeof r.keywords === 'string'
        ? r.keywords
        : entry.keywords || '';
      updateEntry({
        title: (r.seoTitle || entry.title || '').slice(0, 120),
        description: (r.seoDescription || entry.description || '').slice(0, 260),
        ogTitle: (r.ogTitle || r.seoTitle || entry.ogTitle || '').slice(0, 120),
        ogDescription: (r.ogDescription || r.seoDescription || entry.ogDescription || '').slice(0, 260),
        keywords: keywordsStr.slice(0, 240),
      });
      onFeedback(`سئوی «${activeLabel}» با هوش مصنوعی بهینه شد. برای اعمال، دکمه ذخیره را بزنید.`, 'success');
    } catch {
      onFeedback('عدم دسترسی به سرویس هوش مصنوعی سرور.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const titleLen = (entry.title || '').trim().length;
  const descLen = (entry.description || '').trim().length;

  return (
    <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#C81E3A]" />
            سئوی اختصاصی هر بخش و دسته‌بندی (با بهینه‌سازی هوشمند)
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            برای هر صفحه و دسته‌بندی می‌توانید عنوان، توضیحات، کلمات کلیدی و پیش‌نمایش لینک جداگانه تنظیم کنید.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-neutral-100 dark:bg-neutral-800 p-1">
          <button
            type="button"
            onClick={() => handleScopeChange('section')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              scope === 'section'
                ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            بخش‌های سایت
          </button>
          <button
            type="button"
            onClick={() => handleScopeChange('category')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              scope === 'category'
                ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            دسته‌بندی‌ها
          </button>
        </div>
      </div>

      {/* Selector buttons */}
      <div className="flex flex-wrap gap-2">
        {scope === 'section'
          ? SECTION_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveKey(item.key)}
                className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  activeKey === item.key
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white'
                    : 'border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A]'
                }`}
              >
                {item.label}
              </button>
            ))
          : categoryNames.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveKey(cat)}
                className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  activeKey === cat
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white'
                    : 'border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A]'
                }`}
              >
                {cat}
              </button>
            ))}
      </div>

      {/* Editor + Google preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-neutral-100 dark:border-neutral-800">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
              ویرایش متادیتای «{activeLabel}»
            </span>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleOptimizeWithAi()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C81E3A]/10 text-[#C81E3A] text-xs font-semibold hover:bg-[#C81E3A]/20 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              بهینه‌سازی با هوش مصنوعی
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-600 dark:text-neutral-400">عنوان سئو (Title)</span>
              <span className={`font-mono-tabular ${titleLen > 65 ? 'text-amber-600' : titleLen >= 30 ? 'text-emerald-600' : 'text-neutral-400'}`}>
                {titleLen}/60
              </span>
            </div>
            <input
              type="text"
              maxLength={120}
              value={entry.title || ''}
              onChange={(e) => updateEntry({ title: e.target.value })}
              placeholder={`مثلاً: خرید ${activeLabel} با بهترین قیمت | ${settings.siteName}`}
              className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:border-[#C81E3A]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-600 dark:text-neutral-400">توضیحات متا (Meta Description)</span>
              <span className={`font-mono-tabular ${descLen > 165 ? 'text-amber-600' : descLen >= 110 ? 'text-emerald-600' : 'text-neutral-400'}`}>
                {descLen}/155
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={260}
              value={entry.description || ''}
              onChange={(e) => updateEntry({ description: e.target.value })}
              placeholder="توضیح جذاب برای نمایش در نتایج گوگل..."
              className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:border-[#C81E3A]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-neutral-600 dark:text-neutral-400">کلمات کلیدی (با ویرگول جدا کنید)</span>
            <input
              type="text"
              maxLength={240}
              value={entry.keywords || ''}
              onChange={(e) => updateEntry({ keywords: e.target.value })}
              placeholder={`خرید ${activeLabel}، قیمت ${activeLabel}، ${settings.siteName}`}
              className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm outline-none focus:border-[#C81E3A]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-neutral-600 dark:text-neutral-400">عنوان پیش‌نمایش لینک (OG Title)</span>
              <input
                type="text"
                maxLength={120}
                value={entry.ogTitle || ''}
                onChange={(e) => updateEntry({ ogTitle: e.target.value })}
                placeholder="اختیاری"
                className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs outline-none focus:border-[#C81E3A]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-neutral-600 dark:text-neutral-400">توضیح پیش‌نمایش لینک (OG Description)</span>
              <input
                type="text"
                maxLength={260}
                value={entry.ogDescription || ''}
                onChange={(e) => updateEntry({ ogDescription: e.target.value })}
                placeholder="اختیاری"
                className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs outline-none focus:border-[#C81E3A]"
              />
            </label>
          </div>
        </div>

        {/* Live Google SERP snippet preview */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-neutral-950/60 p-4 space-y-2.5 h-full">
            <p className="text-[11px] font-semibold text-neutral-500 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5" />
              پیش‌نمایش زنده در نتایج گوگل
            </p>
            <div className="bg-white dark:bg-neutral-900 rounded-xl p-4 border border-neutral-200/80 dark:border-neutral-800 space-y-1.5">
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate font-mono-tabular" dir="ltr">
                {previewOrigin}{activePath}
              </p>
              <p className="text-sm font-bold text-[#1a0dab] dark:text-blue-400 line-clamp-1">
                {entry.title || `خرید ${activeLabel} | ${settings.siteName}`}
              </p>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6 line-clamp-3">
                {entry.description ||
                  `صفحه تخصصی ${activeLabel} در ${settings.siteName} با امکان مقایسه قیمت فروشگاه‌ها، تضمین اصالت و ارسال سریع.`}
              </p>
            </div>
            <p className="text-[11px] text-neutral-500 leading-5">
              پس از ویرایش یا بهینه‌سازی با هوش مصنوعی، حتماً دکمه <strong>«ذخیره همه تغییرات ظاهر و سئو»</strong> در پایین همین بخش را بزنید تا تغییرات برای گوگل و کاربران فعال شوند.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
