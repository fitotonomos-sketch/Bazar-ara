import { apiUrl } from '../lib/api';
import { Fragment, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Database,
  Download,
  Globe,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  LayoutGrid,
  LayoutTemplate,
  MessageSquare,
  Minus,
  Package,
  Palette,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Store as StoreIcon,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AdminAiControlTab, AdminModulesTab } from './AdminModulesAndAiTabs';
import { AdminBackendSyncTab } from './AdminBackendSyncTab';
import { AdminAccountingTab, AdminSecurityTab } from './AdminAccountingAndSecurityTabs';
import { AdminSeoManager } from './AdminSeoManager';
import { AdminCategoriesTab } from './AdminCategoriesTab';
import { AdminApplicationsTab, type ApplicationDecisionPayload } from './AdminApplicationsTab';
import { AdminVendorLimitsEditor } from './AdminVendorLimitsEditor';
import { AdminSectionsTab } from './AdminSectionsTab';
import { AdminHealthChecklist } from './AdminHealthChecklist';
import { AdminPerformancePanel } from './AdminPerformancePanel';
import { AdminCampaignsTab } from './AdminCampaignsTab';
import { AdminCommandPalette } from './AdminCommandPalette';
import { DigikalaImporterBox, type ImportedDigikalaProduct } from './DigikalaImporterBox';
import { exportProductsCsv } from '../lib/exportUtils';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  auth,
  createVendorAuthUser,
  db,
  handleFirestoreError,
  isValidVendorUsername,
  normalizeVendorUsername,
  OperationType,
} from '../lib/firebase';
import {
  formatNumberFa,
  formatToman,
  isSafeHttpUrl,
  makeSafeId,
  ORDER_STATUS_LABELS,
  parseTrustSealEmbed,
  resolveCategories,
  resolveCategoryNames,
  slugifyAscii,
  toMillis,
} from '../lib/format';
import {
  DEFAULT_PROMOTION_CAMPAIGNS,
  DEFAULT_SITE_SETTINGS,
  SITE_IMAGES,
  SHOWCASE_PRODUCTS,
  SHOWCASE_STORES,
} from '../data/showcase';
import { getBackendToken } from '../lib/backendSession';
import type {
  AdminMember,
  CustomSection,
  IntegrationConfig,
  IntegrationStatus,
  Order,
  Product,
  PromotionCampaign,
  SeoMetaEntry,
  Settlement,
  SiteSettings,
  Store,
  VendorApplication,
  VendorHandle,
  VendorInvite,
} from '../types';
import { SafeImage } from './SafeImage';
import { ImageUploadField } from './ImageUploadField';
import { ProductVariantEditor } from './ProductVariantEditor';
import { AVAILABILITY_LABELS, getEffectiveAvailability, isValidRuleUrl } from '../lib/format';
import { sendOrderSms } from '../lib/notifications';
import type { ProductAvailabilityLabel, ProductColor, ProductSpec } from '../types';

interface SuperAdminPanelProps {
  currentUserUid: string;
  currentUserEmail: string;
  stores: Store[];
  products: Product[];
  orders: Order[];
  admins: AdminMember[];
  applications: VendorApplication[];
  vendorInvites: VendorInvite[];
  vendorHandles: VendorHandle[];
  settlements: Settlement[];
  siteSettings: SiteSettings;
  integrationConfig: IntegrationConfig;
  isLiveCatalog: boolean;
  loadError?: string;
  onRefresh: () => void;
  onSettingsSaved: (next: SiteSettings) => void;
  onIntegrationsSaved: (next: IntegrationConfig) => void;
}

type FeedbackTone = 'success' | 'error' | 'info';

function formatAdminError(err: unknown, fallback: string): string {
  const errObj = err as { code?: string; message?: string };
  const code = errObj?.code || '';
  const msg = errObj?.message || '';
  const hint =
    code === 'permission-denied' || msg.includes('permission-denied')
      ? 'درخواست توسط قوانین امنیتی پایگاه داده رد شد. ایمیل تاییدشده مدیر اصلی (fitotonomos@gmail.com) و معتبر بودن فیلدهای فرم (آدرس تصاویر، رنگ‌ها و اعداد) را بررسی کنید.'
      : code === 'not-found' || msg.includes('No document to update')
      ? 'این رکورد هنوز در پایگاه داده ذخیره نشده است. ابتدا داده‌های اولیه را بارگذاری کنید.'
      : code === 'unavailable'
      ? 'ارتباط با پایگاه داده موقتاً برقرار نشد. اینترنت یا وضعیت سرور را بررسی کنید.'
      : code === 'invalid-argument'
      ? 'یکی از مقادیر واردشده (مثل آدرس تصویر، رنگ یا عدد) قالب معتبر ندارد.'
      : code === 'resource-exhausted'
      ? 'سهمیه روزانه رایگان پایگاه داده موقتاً پر شده است.'
      : '';
  if (hint) return `${fallback} — ${hint}${code ? ` (${code})` : ''}`;
  return `${fallback}${code ? ` (${code})` : ''}`;
}

function normalizeHexColor(val: string | undefined, fallback: string): string {
  const v = (val || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function buildSanitizedSiteSettings(cms: SiteSettings): { data: Record<string, unknown>; error?: string } {
  const urlFields: [string, string, number][] = [
    ['فاوآیکن', (cms.faviconUrl || '').trim(), 60000],
    ['لوگو', (cms.logoUrl || '').trim(), 90000],
    ['تصویر بنر اصلی', (cms.heroBannerUrl || '').trim(), 200000],
    ['تصویر بنر دوم', (cms.secondaryBannerUrl || '').trim(), 200000],
    ['تصویر پیش‌نمایش لینک (OG)', (cms.ogImageUrl || '').trim(), 200000],
    ['لینک استعلام اینماد', (cms.enamadVerifyUrl || '').trim(), 500],
    ['لوگوی اینماد', (cms.enamadLogoUrl || '').trim(), 90000],
    ['لینک استعلام نشان ملی', (cms.samandehiVerifyUrl || '').trim(), 500],
    ['لوگوی نشان ملی', (cms.samandehiLogoUrl || '').trim(), 90000],
    ['لینک امضای پایین سایت', (cms.footerSignatureUrl || '').trim(), 300],
  ];
  for (const [label, val, maxLen] of urlFields) {
    if (!isValidRuleUrl(val)) {
      return {
        data: {},
        error: `آدرس «${label}» معتبر نیست. باید با https:// یا / یا data:image/ شروع شود یا خالی باشد.`,
      };
    }
    if (val.length > maxLen) {
      return {
        data: {},
        error: `حجم یا طول آدرس «${label}» بیش از سقف مجاز است. لطفاً تصویر سبک‌تری انتخاب کنید.`,
      };
    }
  }
  const sigUrlCheck = (cms.footerSignatureUrl || '').trim();
  if (sigUrlCheck && !isSafeHttpUrl(sigUrlCheck)) {
    return {
      data: {},
      error: 'لینک امضای پایین سایت باید یک آدرس کامل وب با https:// یا http:// باشد.',
    };
  }
  const enamadUrlCheck = (cms.enamadVerifyUrl || '').trim();
  if (enamadUrlCheck && !isSafeHttpUrl(enamadUrlCheck)) {
    return {
      data: {},
      error: 'لینک استعلام اینماد باید با https:// یا http:// شروع شود.',
    };
  }
  const samandehiUrlCheck = (cms.samandehiVerifyUrl || '').trim();
  if (samandehiUrlCheck && !isSafeHttpUrl(samandehiUrlCheck)) {
    return {
      data: {},
      error: 'لینک استعلام نشان ملی باید با https:// یا http:// شروع شود.',
    };
  }

  const rawPrimary = (cms.primaryColor || '#C81E3A').trim();
  const rawSecondary = (cms.secondaryColor || '#2563EB').trim();
  const primaryColor = normalizeHexColor(rawPrimary, '#C81E3A');
  const secondaryColor = normalizeHexColor(rawSecondary, '#2563EB');

  const safePrompts = Array.isArray(cms.aiQuickPrompts)
    ? cms.aiQuickPrompts
        .map((item) => String(item || '').trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const freeShippingRaw = Number(cms.freeShippingThreshold);
  const freeShippingThreshold = Number.isFinite(freeShippingRaw)
    ? Math.min(1000000000, Math.max(0, Math.round(freeShippingRaw)))
    : 0;

  const sanitizeSeoMap = (
    raw: Record<string, SeoMetaEntry> | undefined,
    maxKeys: number
  ): Record<string, SeoMetaEntry> => {
    const out: Record<string, SeoMetaEntry> = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw).slice(0, maxKeys)) {
      if (!v || typeof v !== 'object') continue;
      out[k] = {
        title: String(v.title || '').trim().slice(0, 120),
        description: String(v.description || '').trim().slice(0, 320),
        keywords: String(v.keywords || '').trim().slice(0, 240),
        ogTitle: String(v.ogTitle || '').trim().slice(0, 120),
        ogDescription: String(v.ogDescription || '').trim().slice(0, 320),
      };
    }
    return out;
  };

  return {
    data: {
      siteName: (cms.siteName || 'بازارآرا').trim().slice(0, 100) || 'بازارآرا',
      siteTagline: (cms.siteTagline || '').trim().slice(0, 180),
      faviconUrl: (cms.faviconUrl || '').trim().slice(0, 60000),
      logoUrl: (cms.logoUrl || '').trim().slice(0, 90000),
      heroBannerUrl: (cms.heroBannerUrl || '').trim().slice(0, 200000),
      heroTitle: (cms.heroTitle || '').trim().slice(0, 160),
      heroSubtitle: (cms.heroSubtitle || '').trim().slice(0, 360),
      heroCtaText: (cms.heroCtaText || '').trim().slice(0, 60),
      secondaryBannerUrl: (cms.secondaryBannerUrl || '').trim().slice(0, 200000),
      secondaryBannerTitle: (cms.secondaryBannerTitle || '').trim().slice(0, 160),
      secondaryBannerSubtitle: (cms.secondaryBannerSubtitle || '').trim().slice(0, 400),
      secondaryBannerCtaText: (cms.secondaryBannerCtaText || '').trim().slice(0, 60),
      catalogTitle: (cms.catalogTitle || '').trim().slice(0, 120),
      navProductsLabel: (cms.navProductsLabel || 'محصولات').trim().slice(0, 40),
      navStoresLabel: (cms.navStoresLabel || 'فروشگاه‌ها').trim().slice(0, 40),
      navSellLabel: (cms.navSellLabel || 'فروشنده شوید').trim().slice(0, 40),
      navAiLabel: (cms.navAiLabel || 'دستیار هوشمند').trim().slice(0, 40),
      primaryColor,
      secondaryColor,
      glassEffectEnabled: cms.glassEffectEnabled !== false,
      maintenanceMode: Boolean(cms.maintenanceMode),
      maintenanceMessage: (cms.maintenanceMessage || '').trim().slice(0, 400),
      seoTitle: (cms.seoTitle || '').trim().slice(0, 120),
      seoDescription: (cms.seoDescription || '').trim().slice(0, 320),
      seoKeywords: (cms.seoKeywords || '').trim().slice(0, 240),
      ogTitle: (cms.ogTitle || '').trim().slice(0, 120),
      ogDescription: (cms.ogDescription || '').trim().slice(0, 320),
      ogImageUrl: (cms.ogImageUrl || '').trim().slice(0, 200000),
      canonicalUrl: (cms.canonicalUrl || '').trim().slice(0, 300),
      googleSiteVerification: (cms.googleSiteVerification || '').trim().slice(0, 200),
      categories: resolveCategories(cms)
        .slice(0, 24)
        .map((c, idx) => ({
          id: (c.id || `cat-${idx}`).trim().slice(0, 80),
          name: c.name.trim().slice(0, 60),
          description: (c.description || '').trim().slice(0, 120),
          iconKey: (c.iconKey || 'tag').trim().slice(0, 32),
        })),
      customSections: (Array.isArray(cms.customSections) ? cms.customSections : [])
        .filter((s) => s && typeof s.title === 'string' && s.title.trim().length > 0)
        .slice(0, 8)
        .map((s, idx): CustomSection => {
          const safeBanner = isValidRuleUrl((s.bannerUrl || '').trim())
            ? (s.bannerUrl || '').trim().slice(0, 140000)
            : '';
          const validThemes = ['obsidian', 'crimson', 'emerald', 'sapphire', 'amber', 'glass'];
          const validLayouts = ['grid', 'banner_grid', 'spotlight'];
          const validModes = ['manual', 'category', 'discount', 'label', 'featured'];
          return {
            id: (s.id || `sec-${idx}`).trim().slice(0, 80),
            title: s.title.trim().slice(0, 120),
            subtitle: (s.subtitle || '').trim().slice(0, 260),
            badge: (s.badge || '').trim().slice(0, 40),
            bannerUrl: safeBanner,
            theme: (validThemes.includes(s.theme) ? s.theme : 'obsidian') as CustomSection['theme'],
            layout: (validLayouts.includes(s.layout) ? s.layout : 'grid') as CustomSection['layout'],
            filterMode: (validModes.includes(s.filterMode) ? s.filterMode : 'featured') as CustomSection['filterMode'],
            category: (s.category || '').trim().slice(0, 60),
            labelKeyword: (s.labelKeyword || '').trim().slice(0, 60),
            minDiscount: clampInt(s.minDiscount, 0, 99, 0),
            productIds: Array.isArray(s.productIds)
              ? s.productIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 10)
              : [],
            ctaText: (s.ctaText || '').trim().slice(0, 50),
            ctaCategory: (s.ctaCategory || '').trim().slice(0, 60),
            ctaUrl: isSafeHttpUrl(s.ctaUrl) ? (s.ctaUrl || '').trim().slice(0, 250) : '',
            countdownEnd: (s.countdownEnd || '').trim().slice(0, 40),
            active: s.active !== false,
            order: idx,
          };
        }),
      sectionSeo: sanitizeSeoMap(cms.sectionSeo, 10),
      categorySeo: sanitizeSeoMap(cms.categorySeo, 24),
      campaigns: (Array.isArray(cms.campaigns) ? cms.campaigns : []).slice(0, 50).map((campaign) => {
        const validThemes = ['obsidian', 'crimson', 'emerald', 'sapphire', 'amber', 'glass', 'custom'];
        const safeTheme = campaign.theme && validThemes.includes(campaign.theme) ? campaign.theme : 'crimson';
        const safeAccent = normalizeHexColor(campaign.accentColor, '#C81E3A');
        const safeSecondary = normalizeHexColor(campaign.secondaryColor, '#6D0D20');
        return {
          id: String(campaign.id || makeSafeId('cmp')).slice(0, 80),
          name: String(campaign.name || '').trim().slice(0, 100),
          description: String(campaign.description || '').trim().slice(0, 300),
          type: campaign.type === 'fixed' ? 'fixed' : 'percentage',
          value: campaign.type === 'fixed'
            ? clampInt(campaign.value, 1, 1000000000, 1)
            : clampInt(campaign.value, 1, 90, 10),
          scope: ['category', 'store', 'products'].includes(campaign.scope) ? campaign.scope : 'all',
          category: String(campaign.category || '').trim().slice(0, 80),
          storeId: String(campaign.storeId || '').trim().slice(0, 100),
          productIds: Array.isArray(campaign.productIds) ? campaign.productIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 100) : [],
          couponCode: String(campaign.couponCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32),
          minimumOrderAmount: clampInt(campaign.minimumOrderAmount, 0, 1000000000, 0),
          usageLimit: clampInt(campaign.usageLimit, 0, 100000000, 0),
          usedCount: clampInt(campaign.usedCount, 0, 100000000, 0),
          startsAt: String(campaign.startsAt || '').slice(0, 40),
          endsAt: String(campaign.endsAt || '').slice(0, 40),
          bannerText: String(campaign.bannerText || '').trim().slice(0, 70),
          theme: safeTheme,
          accentColor: safeAccent,
          secondaryColor: safeSecondary,
          active: campaign.active !== false,
        };
      }),
      enamadCode: (cms.enamadCode || '').trim().slice(0, 200),
      enamadVerifyUrl: (cms.enamadVerifyUrl || '').trim().slice(0, 500),
      enamadLogoUrl: (cms.enamadLogoUrl || '').trim().slice(0, 90000),
      samandehiCode: (cms.samandehiCode || '').trim().slice(0, 200),
      samandehiVerifyUrl: (cms.samandehiVerifyUrl || '').trim().slice(0, 500),
      samandehiLogoUrl: (cms.samandehiLogoUrl || '').trim().slice(0, 90000),
      enamadEnabled: cms.enamadEnabled !== false,
      samandehiEnabled: cms.samandehiEnabled !== false,
      paymentEnabled: cms.paymentEnabled !== false,
      smsEnabled: cms.smsEnabled !== false,
      telegramEnabled: cms.telegramEnabled !== false,
      vendorSignupEnabled: cms.vendorSignupEnabled !== false,
      showSecondaryBanner: cms.showSecondaryBanner !== false,
      showUtilityBar: cms.showUtilityBar !== false,
      darkModeAllowed: cms.darkModeAllowed !== false,
      defaultTheme:
        cms.defaultTheme === 'dark' || cms.defaultTheme === 'system' ? cms.defaultTheme : 'light',
      forceTheme: Boolean(cms.forceTheme),
      defaultCommissionRate:
        typeof cms.defaultCommissionRate === 'number' && Number.isFinite(cms.defaultCommissionRate)
          ? Math.min(80, Math.max(0, Number(cms.defaultCommissionRate.toFixed(2))))
          : 8,
      taxRatePercent:
        typeof cms.taxRatePercent === 'number' && Number.isFinite(cms.taxRatePercent)
          ? Math.min(30, Math.max(0, Number(cms.taxRatePercent.toFixed(2))))
          : 0,
      aiEnabled: cms.aiEnabled !== false,
      aiTitle: (cms.aiTitle || 'دستیار خرید هوشمند').trim().slice(0, 100),
      aiSubtitle: (cms.aiSubtitle || '').trim().slice(0, 260),
      aiWelcomeMessage: (cms.aiWelcomeMessage || '').trim().slice(0, 600),
      aiQuickPrompts: safePrompts,
      aiMaxPromptLength: clampInt(cms.aiMaxPromptLength, 50, 2000, 600),
      aiDailyLimit: clampInt(cms.aiDailyLimit, 1, 500, 30),
      aiModesShoppingEnabled: cms.aiModesShoppingEnabled !== false,
      aiModesCopyEnabled: cms.aiModesCopyEnabled !== false,
      aiModesSeoEnabled: cms.aiModesSeoEnabled !== false,
      aiModesInsightEnabled: cms.aiModesInsightEnabled !== false,
      freeShippingThreshold,
      footerAbout: (cms.footerAbout || '').trim().slice(0, 600),
      footerCopyright: (cms.footerCopyright || '').trim().slice(0, 200),
      footerSignatureText: (cms.footerSignatureText || '').trim().slice(0, 120),
      footerSignatureUrl: (cms.footerSignatureUrl || '').trim().slice(0, 300),
      contactPhone: (cms.contactPhone || '').trim().slice(0, 40),
      contactEmail: (cms.contactEmail || '').trim().slice(0, 200),
      socialTelegram: (cms.socialTelegram || '').trim().slice(0, 200),
      socialInstagram: (cms.socialInstagram || '').trim().slice(0, 200),
      promoTickerEnabled: cms.promoTickerEnabled !== false,
      promoTickerText: (cms.promoTickerText || '').trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    },
  };
}

function buildSanitizedIntegrationConfig(integ: IntegrationConfig): {
  data: Record<string, unknown>;
  error?: string;
} {
  const customBaseUrl = (integ.aiCustomBaseUrl || '').trim();
  if (customBaseUrl && !isValidRuleUrl(customBaseUrl)) {
    return {
      data: {},
      error: 'آدرس Base URL سفارشی هوش مصنوعی معتبر نیست. باید با https:// شروع شود یا خالی باشد.',
    };
  }
  // Only ZarinPal is implemented on the server at this time; other selections fall back to it.
  const paymentProvider = 'zarinpal' as const;
  // Only Kavenegar is implemented on the server at this time; other selections fall back to it.
  const smsProvider = 'kavenegar' as const;
  const aiActiveProvider =
    integ.aiActiveProvider && ['gemini', 'openai', 'openrouter', 'custom'].includes(integ.aiActiveProvider)
      ? integ.aiActiveProvider
      : 'gemini';

  return {
    data: {
      paymentEnabled: integ.paymentEnabled !== false,
      paymentProvider,
      paymentSandbox: Boolean(integ.paymentSandbox),
      paymentCallbackUrl: (integ.paymentCallbackUrl || '').trim().slice(0, 300),
      codEnabled: integ.codEnabled !== false,
      smsEnabled: integ.smsEnabled !== false,
      smsProvider,
      smsSenderLine: (integ.smsSenderLine || '').trim().slice(0, 40),
      smsOrderConfirmation: Boolean(integ.smsOrderConfirmation),
      smsOrderShipped: Boolean(integ.smsOrderShipped),
      telegramEnabled: integ.telegramEnabled !== false,
      telegramAdminChatId: (integ.telegramAdminChatId || '').trim().slice(0, 64),
      telegramNotifyNewOrder: Boolean(integ.telegramNotifyNewOrder),
      telegramNotifyNewVendor: Boolean(integ.telegramNotifyNewVendor),
      telegramNotifyLowStock: Boolean(integ.telegramNotifyLowStock),
      aiAdvisorEnabled: integ.aiAdvisorEnabled !== false,
      aiActiveProvider,
      aiGeminiModel: (integ.aiGeminiModel || 'gemini-helium').trim().slice(0, 100),
      aiOpenAiModel: (integ.aiOpenAiModel || '').trim().slice(0, 100),
      aiOpenRouterModel: (integ.aiOpenRouterModel || '').trim().slice(0, 140),
      aiCustomModel: (integ.aiCustomModel || '').trim().slice(0, 140),
      aiCustomBaseUrl: customBaseUrl.slice(0, 300),
      aiFallbackToGemini: integ.aiFallbackToGemini !== false,
      aiMaxPromptLength: clampInt(integ.aiMaxPromptLength, 50, 2000, 600),
      aiDailyLimitPerUser: clampInt(integ.aiDailyLimitPerUser, 1, 500, 30),
      aiRequestCooldownSec: clampInt(integ.aiRequestCooldownSec, 0, 300, 3),
      aiSystemPromptShopping: (integ.aiSystemPromptShopping || '').trim().slice(0, 1500),
      aiSystemPromptCopy: (integ.aiSystemPromptCopy || '').trim().slice(0, 1500),
      aiSystemPromptSeo: (integ.aiSystemPromptSeo || '').trim().slice(0, 1500),
      aiSystemPromptInsight: (integ.aiSystemPromptInsight || '').trim().slice(0, 1500),
      updatedAt: serverTimestamp(),
    },
  };
}

async function safeFetchJson<T>(
  url: string,
  options?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(apiUrl(url), options);
  const text = await res.text();
  try {
    return { ok: res.ok, status: res.status, data: JSON.parse(text) as T };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: { error: `پاسخ نامعتبر از سرور (کد ${res.status})` } as T,
    };
  }
}

type AdminTab =
  | 'overview'
  | 'accounting'
  | 'stores'
  | 'applications'
  | 'categories'
  | 'sections'
  | 'admins'
  | 'products'
  | 'orders'
  | 'campaigns'
  | 'branding'
  | 'modules'
  | 'ai'
  | 'security'
  | 'integrations'
  | 'hosting';

export function SuperAdminPanel({
  currentUserUid,
  currentUserEmail,
  stores,
  products,
  orders,
  admins,
  applications,
  vendorInvites,
  vendorHandles,
  settlements,
  siteSettings,
  integrationConfig,
  isLiveCatalog,
  loadError = '',
  onRefresh,
  onSettingsSaved,
  onIntegrationsSaved,
}: SuperAdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [feedbackTone, setFeedbackTone] = useState<FeedbackTone>('info');
  const [aiInsight, setAiInsight] = useState('');
  const [envStatus, setEnvStatus] = useState<IntegrationStatus | null>(null);
  const contentTopRef = useRef<HTMLDivElement>(null);

  const showFeedback = (msg: string, tone?: FeedbackTone) => {
    setFeedback(msg);
    if (!msg) return;
    if (tone) {
      setFeedbackTone(tone);
    } else if (/خطا|ناموفق|نشد|معتبر نیست|اشتباه|تعلیق|پر شده/.test(msg)) {
      setFeedbackTone('error');
    } else if (/موفق|ذخیره|ایجاد|حذف شد|ویرایش شد|تغییر یافت|ارسال شد|تایید/.test(msg)) {
      setFeedbackTone('success');
    } else {
      setFeedbackTone('info');
    }
  };

  const [cms, setCmsRaw] = useState<SiteSettings>(siteSettings);
  const cmsDirtyRef = useRef(false);
  const setCms: React.Dispatch<React.SetStateAction<SiteSettings>> = (action) => {
    cmsDirtyRef.current = true;
    setCmsRaw(action);
  };
  const categoryNames = resolveCategoryNames(cms);
  const [integ, setIntegRaw] = useState<IntegrationConfig>(integrationConfig);
  const integDirtyRef = useRef(false);
  const setInteg: React.Dispatch<React.SetStateAction<IntegrationConfig>> = (action) => {
    integDirtyRef.current = true;
    setIntegRaw(action);
  };
  const [modulesSaveStatus, setModulesSaveStatus] = useState<{
    text: string;
    tone: 'success' | 'error' | 'info';
  } | null>(null);
  const [testSmsPhone, setTestSmsPhone] = useState('');

  // Create/edit store form
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreOwnerUid, setNewStoreOwnerUid] = useState(currentUserUid);
  const [newStoreOwnerEmail, setNewStoreOwnerEmail] = useState(currentUserEmail);
  const [newStoreCategory, setNewStoreCategory] = useState(resolveCategoryNames(siteSettings)[0] || 'کالای دیجیتال');
  const [newStoreCity, setNewStoreCity] = useState('تهران');
  const [newStoreCommission, setNewStoreCommission] = useState('8');
  const [newStoreLogoUrl, setNewStoreLogoUrl] = useState('');
  const [newStoreBannerUrl, setNewStoreBannerUrl] = useState('');

  // Pre-registered vendor allowlist form (Gmail + username + optional initial password)
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invUsername, setInvUsername] = useState('');
  const [invPassword, setInvPassword] = useState('');
  const [invVendorId, setInvVendorId] = useState(stores[0]?.id || '');
  const [editingInviteId, setEditingInviteId] = useState<string | null>(null);

  // Create admin form (direct UID)
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'super_admin' | 'vendor_admin'>('vendor_admin');
  const [newAdminVendorId, setNewAdminVendorId] = useState(stores[0]?.id || '');

  // Create/edit product form
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [confirmDeleteStoreId, setConfirmDeleteStoreId] = useState<string | null>(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [pTitle, setPTitle] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pStoreId, setPStoreId] = useState(stores[0]?.id || '');
  const [pCategory, setPCategory] = useState(resolveCategoryNames(siteSettings)[0] || 'کالای دیجیتال');
  const [pPrice, setPPrice] = useState('');
  const [pCompareAtPrice, setPCompareAtPrice] = useState('');
  const [pStock, setPStock] = useState('15');
  const [pImageUrl, setPImageUrl] = useState(SITE_IMAGES.smartphone);
  const [pGalleryUrls, setPGalleryUrls] = useState<string[]>([]);
  const [pColors, setPColors] = useState<ProductColor[]>([]);
  const [pSizes, setPSizes] = useState<string[]>([]);
  const [pSpecs, setPSpecs] = useState<ProductSpec[]>([]);
  const [pAvailabilityLabel, setPAvailabilityLabel] = useState<ProductAvailabilityLabel>('in_stock');
  const [pCustomLabels, setPCustomLabels] = useState<string[]>([]);
  const [pDesc, setPDesc] = useState('');
  const [pSeoTitle, setPSeoTitle] = useState('');
  const [pSeoDescription, setPSeoDescription] = useState('');
  const [pSeoKeywords, setPSeoKeywords] = useState('');
  const [pStatus, setPStatus] = useState<'published' | 'draft'>('published');
  const [pFeatured, setPFeatured] = useState(true);
  const [pAiBusy, setPAiBusy] = useState(false);

  // Per-store management filters & trust seal snippet helpers
  const [selectedProductStoreId, setSelectedProductStoreId] = useState<string>('all');
  const [selectedProductCategory, setSelectedProductCategory] = useState<string>('all');
  const [productStatusFilter, setProductStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [productStockFilter, setProductStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [productSearch, setProductSearch] = useState('');
  const [selectedOrderStoreId, setSelectedOrderStoreId] = useState<string>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | Order['status']>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [enamadSnippet, setEnamadSnippet] = useState('');
  const [samandehiSnippet, setSamandehiSnippet] = useState('');
  // Quick search & bulk actions
  const [commandOpen, setCommandOpen] = useState(false);
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [bulkPercent, setBulkPercent] = useState('10');
  const [bulkCategory, setBulkCategory] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!cmsDirtyRef.current) {
      setCmsRaw(siteSettings);
    }
  }, [siteSettings]);

  useEffect(() => {
    if (!integDirtyRef.current) {
      setIntegRaw(integrationConfig);
    }
  }, [integrationConfig]);

  useEffect(() => {
    if (!stores.some((s) => s.id === invVendorId)) {
      setInvVendorId(stores[0]?.id || '');
    }
    if (!stores.some((s) => s.id === newAdminVendorId)) {
      setNewAdminVendorId(stores[0]?.id || '');
    }
    if (!stores.some((s) => s.id === pStoreId)) {
      setPStoreId(stores[0]?.id || '');
    }
  }, [stores, invVendorId, newAdminVendorId, pStoreId]);

  useEffect(() => {
    const loadIntegrationStatus = () => {
      fetch(apiUrl('/api/integrations/status'))
        .then((r) => r.json())
        .then((data: IntegrationStatus) => setEnvStatus(data))
        .catch(() => {});
    };
    loadIntegrationStatus();
    window.addEventListener('bazarara:refresh-status', loadIntegrationStatus);
    return () => window.removeEventListener('bazarara:refresh-status', loadIntegrationStatus);
  }, []);

  const totalRevenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const pendingApps = applications.filter((a) => a.status === 'pending').length;

  const storeChartData = stores.slice(0, 8).map((s) => ({
    name: s.name.slice(0, 14),
    products: products.filter((p) => p.storeId === s.id).length,
    sales: s.salesCount,
  }));

  // One-click atomic seed: 7 stores + 60 products + Yalda & Free Zone sections & campaigns
  const seedInitialMarketplace = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const batch = writeBatch(db);
      for (const s of SHOWCASE_STORES) {
        batch.set(doc(db, 'stores', s.id), {
          ...s,
          ownerUid: currentUserUid,
          ownerEmail: currentUserEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const p of SHOWCASE_PRODUCTS) {
        batch.set(doc(db, 'products', p.id), {
          ...p,
          ownerUid: currentUserUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const nextSections = DEFAULT_SITE_SETTINGS.customSections || [];
      const nextCampaigns = DEFAULT_PROMOTION_CAMPAIGNS;
      batch.set(
        doc(db, 'siteSettings', 'global'),
        {
          siteName: cms.siteName || DEFAULT_SITE_SETTINGS.siteName,
          customSections: nextSections,
          campaigns: nextCampaigns,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await batch.commit();
      setCmsRaw((prev) => ({
        ...prev,
        customSections: nextSections,
        campaigns: nextCampaigns,
      }));
      onSettingsSaved({
        ...cms,
        customSections: nextSections,
        campaigns: nextCampaigns,
      });
      showFeedback(
        '۷ فروشگاه، ۶۰ محصول، بخش‌های شب یلدا و منطقه آزاد و کمپین‌های تخفیف با موفقیت ذخیره شدند.',
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'بارگذاری داده‌های اولیه ناموفق بود'), 'error');
      console.error('seedInitialMarketplace error:', err);
    } finally {
      setBusy(false);
    }
  };

  const syncMissingDemoProducts = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const existingStoreIds = new Set(stores.map((s) => s.id));
      const existingProductIds = new Set(products.map((p) => p.id));
      const batch = writeBatch(db);
      let addedStores = 0;
      let addedProducts = 0;

      for (const s of SHOWCASE_STORES) {
        if (!existingStoreIds.has(s.id)) {
          batch.set(doc(db, 'stores', s.id), {
            ...s,
            ownerUid: currentUserUid,
            ownerEmail: currentUserEmail,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          addedStores += 1;
        }
      }
      for (const p of SHOWCASE_PRODUCTS) {
        if (!existingProductIds.has(p.id)) {
          batch.set(doc(db, 'products', p.id), {
            ...p,
            ownerUid: currentUserUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          addedProducts += 1;
        }
      }

      // Ensure Yalda & Free Zone custom sections and campaigns exist in siteSettings
      const currentSections = Array.isArray(cms.customSections) ? cms.customSections : [];
      const defaultSections = DEFAULT_SITE_SETTINGS.customSections || [];
      const mergedSections = [...currentSections];
      let addedSections = 0;
      for (const ds of defaultSections) {
        if (!mergedSections.some((cs) => cs.id === ds.id)) {
          mergedSections.push(ds);
          addedSections += 1;
        }
      }
      const currentCampaigns = Array.isArray(cms.campaigns) ? cms.campaigns : [];
      const mergedCampaigns = [...currentCampaigns];
      let addedCampaigns = 0;
      for (const dc of DEFAULT_PROMOTION_CAMPAIGNS) {
        if (!mergedCampaigns.some((cc) => cc.id === dc.id)) {
          mergedCampaigns.push(dc);
          addedCampaigns += 1;
        }
      }

      if (addedStores === 0 && addedProducts === 0 && addedSections === 0 && addedCampaigns === 0) {
        showFeedback('تمام ۷ فروشگاه، ۶۰ محصول، بخش‌های یلدا/منطقه آزاد و کمپین‌ها قبلاً موجود هستند.', 'info');
        setBusy(false);
        return;
      }

      if (addedSections > 0 || addedCampaigns > 0) {
        batch.set(
          doc(db, 'siteSettings', 'global'),
          {
            siteName: cms.siteName || DEFAULT_SITE_SETTINGS.siteName,
            customSections: mergedSections,
            campaigns: mergedCampaigns,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();
      if (addedSections > 0 || addedCampaigns > 0) {
        const nextCms = {
          ...cms,
          customSections: mergedSections,
          campaigns: mergedCampaigns,
        };
        setCmsRaw(nextCms);
        onSettingsSaved(nextCms);
      }
      showFeedback(
        `${formatNumberFa(addedStores)} فروشگاه، ${formatNumberFa(addedProducts)} محصول، ${formatNumberFa(addedSections)} بخش و ${formatNumberFa(addedCampaigns)} کمپین جدید اضافه شد.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'همگام‌سازی محصولات دمو ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveSettingsOverride = async (nextCms: SiteSettings, successMessage?: string): Promise<boolean> => {
    const builtSettings = buildSanitizedSiteSettings(nextCms);
    if (builtSettings.error) {
      showFeedback(builtSettings.error, 'error');
      return false;
    }
    setBusy(true);
    try {
      await setDoc(doc(db, 'siteSettings', 'global'), builtSettings.data);
      cmsDirtyRef.current = false;
      setCmsRaw(nextCms);
      onSettingsSaved(nextCms);
      if (successMessage) showFeedback(successMessage, 'success');
      return true;
    } catch (err) {
      console.error('saveSettingsOverride error:', err, Object.keys(builtSettings.data));
      showFeedback(formatAdminError(err, 'ذخیره تنظیمات سایت ناموفق بود'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyCommissionToAllStores = async (rate: number) => {
    const cleanRate = Number.isFinite(rate) ? Math.min(80, Math.max(0, Number(rate.toFixed(2)))) : 8;
    if (stores.length === 0) {
      showFeedback('هنوز فروشگاهی ثبت نشده است.', 'info');
      return;
    }
    setBusy(true);
    setModulesSaveStatus(null);
    try {
      const batch = writeBatch(db);
      for (const s of stores) {
        batch.update(doc(db, 'stores', s.id), {
          commissionRate: cleanRate,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      const msg = `نرخ کمیسیون ${formatNumberFa(cleanRate)}٪ روی همه ${formatNumberFa(stores.length)} فروشگاه اعمال شد.`;
      setModulesSaveStatus({ text: msg, tone: 'success' });
      showFeedback(msg, 'success');
      onRefresh();
    } catch (err) {
      const msg = formatAdminError(err, 'اعمال درصد کمیسیون به فروشگاه‌ها ناموفق بود');
      setModulesSaveStatus({ text: msg, tone: 'error' });
      showFeedback(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const runBulkProductAction = async (
    action: 'publish' | 'draft' | 'feature' | 'unfeature' | 'category' | 'price_up' | 'price_down' | 'delete'
  ) => {
    if (selectedBulkIds.length === 0) return;
    const targets = products.filter((p) => selectedBulkIds.includes(p.id));
    if (targets.length === 0) return;
    const pct = Math.min(90, Math.max(1, Number(bulkPercent) || 0));

    setBusy(true);
    try {
      const batch = writeBatch(db);
      for (const p of targets) {
        const ref = doc(db, 'products', p.id);
        if (action === 'delete') {
          batch.delete(ref);
        } else if (action === 'publish') {
          batch.update(ref, { status: 'published', updatedAt: serverTimestamp() });
        } else if (action === 'draft') {
          batch.update(ref, { status: 'draft', updatedAt: serverTimestamp() });
        } else if (action === 'feature') {
          batch.update(ref, { featured: true, updatedAt: serverTimestamp() });
        } else if (action === 'unfeature') {
          batch.update(ref, { featured: false, updatedAt: serverTimestamp() });
        } else if (action === 'category' && bulkCategory) {
          batch.update(ref, { category: bulkCategory, updatedAt: serverTimestamp() });
        } else if (action === 'price_up') {
          batch.update(ref, {
            price: Math.max(0, Math.round((p.price * (1 + pct / 100)) / 1000) * 1000),
            updatedAt: serverTimestamp(),
          });
        } else if (action === 'price_down') {
          batch.update(ref, {
            price: Math.max(0, Math.round((p.price * (1 - pct / 100)) / 1000) * 1000),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setSelectedBulkIds([]);
      setConfirmBulkDelete(false);
      showFeedback(
        `عملیات گروهی با موفقیت روی ${formatNumberFa(targets.length)} محصول انجام شد.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'اجرای عملیات گروهی ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const resetStoreForm = () => {
    setEditingStoreId(null);
    setNewStoreName('');
    setNewStoreOwnerUid(currentUserUid);
    setNewStoreOwnerEmail(currentUserEmail);
    setNewStoreCategory(categoryNames[0] || 'کالای دیجیتال');
    setNewStoreCity('تهران');
    setNewStoreCommission(String(cms.defaultCommissionRate ?? 8));
    setNewStoreLogoUrl('');
    setNewStoreBannerUrl('');
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newStoreName.trim().length < 2) {
      showFeedback('نام فروشگاه باید حداقل ۲ کاراکتر باشد.', 'error');
      return;
    }
    if (!isValidRuleUrl(newStoreLogoUrl) || !isValidRuleUrl(newStoreBannerUrl)) {
      showFeedback('آدرس لوگو یا بنر فروشگاه معتبر نیست.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const parsedComm = Number(newStoreCommission);
      const safeCommissionRate =
        newStoreCommission.trim() !== '' && Number.isFinite(parsedComm)
          ? Math.min(80, Math.max(0, Number(parsedComm.toFixed(2))))
          : (cms.defaultCommissionRate ?? 8);

      if (editingStoreId) {
        await updateDoc(doc(db, 'stores', editingStoreId), {
          name: newStoreName.trim().slice(0, 120),
          category: newStoreCategory,
          commissionRate: safeCommissionRate,
          city: newStoreCity.trim().slice(0, 80),
          ownerEmail: (newStoreOwnerEmail || currentUserEmail).trim().slice(0, 200),
          logoUrl: newStoreLogoUrl.trim().slice(0, 90000),
          bannerUrl: newStoreBannerUrl.trim().slice(0, 200000),
          updatedAt: serverTimestamp(),
        });
        resetStoreForm();
        showFeedback('اطلاعات، لوگو و بنر فروشگاه ویرایش شد.', 'success');
      } else {
        const id = makeSafeId('store');
        await setDoc(doc(db, 'stores', id), {
          id,
          name: newStoreName.trim().slice(0, 120),
          slug: slugifyAscii(newStoreName, 'store'),
          ownerUid: (newStoreOwnerUid || currentUserUid).trim().replace(/[^a-zA-Z0-9_-]/g, '') || currentUserUid,
          ownerEmail: (newStoreOwnerEmail || currentUserEmail).trim().slice(0, 200),
          description: `فروشگاه رسمی ${newStoreName.trim()} در ${siteSettings.siteName}`.slice(0, 1000),
          logoUrl: (newStoreLogoUrl.trim() || SITE_IMAGES.smartphone).slice(0, 90000),
          bannerUrl: (newStoreBannerUrl.trim() || SITE_IMAGES.hero).slice(0, 200000),
          category: newStoreCategory,
          status: 'active',
          commissionRate: safeCommissionRate,
          rating: 5,
          salesCount: 0,
          city: newStoreCity.trim().slice(0, 80),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        resetStoreForm();
        showFeedback('فروشگاه جدید با موفقیت ایجاد شد.', 'success');
      }
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, editingStoreId ? 'ویرایش فروشگاه ناموفق بود' : 'ایجاد فروشگاه ناموفق بود'), 'error');
      console.error('handleCreateStore error:', err);
    } finally {
      setBusy(false);
    }
  };

  const toggleStoreStatus = async (s: Store) => {
    const next = s.status === 'active' ? 'suspended' : 'active';
    setBusy(true);
    try {
      await updateDoc(doc(db, 'stores', s.id), {
        status: next,
        updatedAt: serverTimestamp(),
      });
      showFeedback(
        `وضعیت فروشگاه «${s.name}» به ${next === 'active' ? 'فعال' : 'معلق موقت'} تغییر یافت.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'تغییر وضعیت فروشگاه ناموفق بود'), 'error');
      console.error('toggleStoreStatus error:', err);
    } finally {
      setBusy(false);
    }
  };

  const deleteStoreWithProducts = async (s: Store) => {
    setBusy(true);
    setFeedback('');
    try {
      const storeProds = products.filter((p) => p.storeId === s.id);
      // Firestore allows at most 500 writes per batch; delete products in chunks of 400.
      for (let i = 0; i < storeProds.length; i += 400) {
        const batch = writeBatch(db);
        for (const p of storeProds.slice(i, i + 400)) {
          batch.delete(doc(db, 'products', p.id));
        }
        await batch.commit();
      }
      const storeBatch = writeBatch(db);
      storeBatch.delete(doc(db, 'stores', s.id));
      await storeBatch.commit();
      setConfirmDeleteStoreId(null);
      showFeedback(`فروشگاه «${s.name}» و محصولات مرتبط با آن با موفقیت حذف شدند.`, 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'حذف فروشگاه ناموفق بود'), 'error');
      console.error('deleteStoreWithProducts error:', err);
    } finally {
      setBusy(false);
    }
  };

  const handleApplicationDecision = async (
    app: VendorApplication,
    decision: 'approved' | 'rejected',
    payload?: ApplicationDecisionPayload
  ) => {
    setBusy(true);
    setFeedback('');
    const finalMessage = (
      payload?.managerMessage?.trim() ||
      payload?.note?.trim() ||
      (decision === 'approved'
        ? 'درخواست شما تایید شد. فروشگاه و پنل فروشنده فعال گردید.'
        : 'درخواست شما نیاز به بررسی تکمیلی دارد.')
    ).slice(0, 1000);
    const finalNote = finalMessage.slice(0, 500);
    const cleanUser = payload?.username ? normalizeVendorUsername(payload.username) : '';
    if (decision === 'approved' && cleanUser && !isValidVendorUsername(cleanUser)) {
      showFeedback('نام کاربری فروشگاه باید ۳ تا ۳۲ کاراکتر شامل حروف انگلیسی، عدد، خط تیره یا زیرخط باشد.', 'error');
      setBusy(false);
      return;
    }
    const cleanPass = (payload?.password || '').trim().slice(0, 128);
    const limits = payload?.limits || {};
    const maxProducts = limits.maxProducts ?? 50;
    const maxDiscountPercent = limits.maxDiscountPercent ?? 50;
    const customCommissionRate = limits.customCommissionRate ?? cms.defaultCommissionRate ?? 8;
    const canPublishDirectly = limits.canPublishDirectly !== false;

    try {
      let createdAuthUid = '';
      let authNotice = '';
      if (decision === 'approved' && cleanPass && app.email.trim()) {
        const res = await createVendorAuthUser(app.email.trim().toLowerCase(), cleanPass);
        if (res.uid) createdAuthUid = res.uid;
        if (res.reason) authNotice = res.reason;
      }

      const batch = writeBatch(db);
      const storeId = decision === 'approved' ? makeSafeId('store') : '';
      const appUpdate: Record<string, unknown> = {
        status: decision,
        reviewNote: finalNote,
        managerMessage: finalMessage,
        updatedAt: serverTimestamp(),
      };
      if (decision === 'approved') {
        appUpdate.assignedStoreId = storeId;
        if (cleanUser) appUpdate.assignedUsername = cleanUser;
        if (cleanPass) appUpdate.assignedPassword = cleanPass;
      }
      batch.update(doc(db, 'vendorApplications', app.id), appUpdate);

      if (decision === 'approved') {
        const cleanEmail = app.email.trim().toLowerCase();
        batch.set(doc(db, 'stores', storeId), {
          id: storeId,
          name: app.storeName,
          slug: slugifyAscii(app.storeName, 'store'),
          ownerUid: app.applicantUid,
          ownerEmail: cleanEmail,
          description: app.description,
          logoUrl: SITE_IMAGES.smartphone,
          bannerUrl: SITE_IMAGES.hero,
          category: app.storeCategory,
          status: 'active',
          commissionRate: customCommissionRate,
          rating: 5,
          salesCount: 0,
          city: app.city || 'تهران',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const limitFields = {
          maxProducts,
          maxFeaturedProducts: 5,
          maxDiscountPercent,
          maxStockPerProduct: 1000,
          maxDailyAiRequests: 20,
          maxImagesPerProduct: 4,
          canEditPrices: true,
          canDeleteProducts: true,
          canPublishDirectly,
          canViewCustomerPhone: true,
          customCommissionRate,
        };

        const inviteId = cleanEmail ? makeSafeId('inv') : '';
        batch.set(doc(db, 'admins', app.applicantUid), {
          uid: app.applicantUid,
          email: cleanEmail,
          name: app.applicantName,
          role: 'vendor_admin',
          vendorId: storeId,
          ...(cleanUser ? { username: cleanUser } : {}),
          ...(inviteId ? { inviteId } : {}),
          status: 'active',
          canManageProducts: true,
          canManageOrders: true,
          canUseAi: true,
          canManageBranding: false,
          ...limitFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (cleanEmail) {
          batch.set(doc(db, 'vendorInvites', inviteId), {
            id: inviteId,
            email: cleanEmail,
            ...(cleanUser ? { username: cleanUser } : {}),
            name: app.applicantName,
            vendorId: storeId,
            storeName: app.storeName,
            status: 'active',
            authUid: createdAuthUid || app.applicantUid,
            hasPasswordAuth: Boolean(cleanPass),
            canManageProducts: true,
            canManageOrders: true,
            canUseAi: true,
            ...limitFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (cleanUser && cleanEmail) {
          batch.set(doc(db, 'vendorHandles', cleanUser), {
            username: cleanUser,
            email: cleanEmail,
            status: 'active',
            role: 'vendor_admin',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      showFeedback(
        decision === 'approved'
          ? `فروشگاه «${app.storeName}» تایید شد، پیام مدیر و مشخصات ورود ذخیره گردید.${authNotice ? ` ${authNotice}` : ''}`
          : 'درخواست رد شد و پیام مدیر برای متقاضی ثبت گردید.',
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'اعمال وضعیت درخواست ناموفق بود'), 'error');
      console.error('handleApplicationDecision error:', err);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVendorInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    const targetStore = stores.find((s) => s.id === invVendorId) || stores[0];
    if (!targetStore) {
      setFeedback('ابتدا حداقل یک فروشگاه در بخش «فروشگاه‌ها» ایجاد کنید.');
      return;
    }
    const cleanEmail = invEmail.trim().toLowerCase();
    const cleanName = invName.trim();
    const cleanUser = invUsername.trim() ? normalizeVendorUsername(invUsername) : '';
    if (cleanName.length < 2 || cleanName.length > 100) {
      setFeedback('نام فروشنده باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length < 5) {
      setFeedback('لطفاً یک جیمیل یا ایمیل معتبر وارد کنید.');
      return;
    }
    if (cleanUser && !isValidVendorUsername(cleanUser)) {
      setFeedback('نام کاربری باید ۳ تا ۳۲ کاراکتر شامل حروف انگلیسی، عدد، خط تیره یا زیرخط باشد.');
      return;
    }
    if (invPassword && invPassword.length < 8) {
      setFeedback('رمز عبور اولیه باید حداقل ۸ کاراکتر باشد (یا برای ورود فقط با جیمیل، خالی بگذارید).');
      return;
    }

    setBusy(true);
    try {
      let authUid = '';
      let authNotice = '';
      if (invPassword) {
        const res = await createVendorAuthUser(cleanEmail, invPassword);
        if (res.uid) authUid = res.uid;
        if (res.reason) authNotice = res.reason;
      }

      const inviteId = makeSafeId('inv');
      const batch = writeBatch(db);
      batch.set(doc(db, 'vendorInvites', inviteId), {
        id: inviteId,
        email: cleanEmail,
        username: cleanUser,
        name: invName.trim().slice(0, 100),
        vendorId: targetStore.id,
        storeName: targetStore.name,
        status: 'active',
        authUid,
        hasPasswordAuth: Boolean(invPassword && authUid),
        canManageProducts: true,
        canManageOrders: true,
        canUseAi: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (cleanUser) {
        batch.set(doc(db, 'vendorHandles', cleanUser), {
          username: cleanUser,
          email: cleanEmail,
          status: 'active',
          role: 'vendor_admin',
          updatedAt: serverTimestamp(),
        });
      }

      if (authUid) {
        batch.set(doc(db, 'admins', authUid), {
          uid: authUid,
          email: cleanEmail,
          name: invName.trim().slice(0, 100),
          role: 'vendor_admin',
          vendorId: targetStore.id,
          username: cleanUser,
          inviteId,
          status: 'active',
          canManageProducts: true,
          canManageOrders: true,
          canUseAi: true,
          canManageBranding: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setInvName('');
      setInvEmail('');
      setInvUsername('');
      setInvPassword('');
      showFeedback(
        authNotice
          ? `مدیر فروشگاه ثبت شد. ${authNotice}`
          : `مدیر فروشگاه «${cleanEmail}» با موفقیت در فهرست مجاز /frooshandeghan ثبت شد.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'ثبت مدیر مجاز فروشگاه ناموفق بود'), 'error');
      console.error('handleCreateVendorInvite error:', err);
    } finally {
      setBusy(false);
    }
  };

  const toggleInviteStatus = async (inv: VendorInvite) => {
    const next = inv.status === 'active' ? 'suspended' : 'active';
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'vendorInvites', inv.id), {
        status: next,
        updatedAt: serverTimestamp(),
      });
      if (inv.username) {
        batch.set(doc(db, 'vendorHandles', inv.username), {
          username: inv.username,
          email: inv.email.trim().toLowerCase(),
          status: next,
          role: 'vendor_admin',
          updatedAt: serverTimestamp(),
        });
      }
      if (inv.authUid) {
        const linked = admins.find((a) => a.uid === inv.authUid);
        if (linked) {
          batch.update(doc(db, 'admins', inv.authUid), {
            status: next,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      showFeedback(
        `دسترسی «${inv.name}» به حالت ${next === 'active' ? 'فعال' : 'تعلیق موقت'} تغییر یافت.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'تغییر وضعیت مدیر فروشگاه ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteVendorInvite = async (inv: VendorInvite) => {
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'vendorInvites', inv.id));
      if (inv.username) {
        batch.delete(doc(db, 'vendorHandles', inv.username));
      }
      if (inv.authUid) {
        const linked = admins.find((a) => a.uid === inv.authUid);
        if (linked) {
          batch.delete(doc(db, 'admins', inv.authUid));
        }
      }
      await batch.commit();
      showFeedback(`دسترسی «${inv.email}» از فهرست مجاز مدیران فروشگاه حذف شد.`, 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'حذف مدیر مجاز ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendResetForEmail = async (email: string) => {
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      showFeedback(`لینک امن تغییر رمز عبور به «${email}» ارسال شد.`, 'success');
    } catch (err) {
      showFeedback(
        formatAdminError(err, 'ارسال لینک تغییر رمز ناموفق بود. مطمئن شوید این ایمیل حساب رمز عبور دارد'),
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    const uid = newAdminUid.trim();
    const cleanEmail = newAdminEmail.trim().toLowerCase();
    const cleanName = newAdminName.trim();
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) {
      setFeedback('شناسه UID باید بین ۶ تا ۱۲۸ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFeedback('ایمیل ادمین معتبر نیست.');
      return;
    }
    if (cleanName.length < 2 || cleanName.length > 100) {
      setFeedback('نام ادمین باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
      return;
    }
    if (newAdminRole === 'vendor_admin' && !stores.some((s) => s.id === newAdminVendorId)) {
      setFeedback('برای ادمین فروشنده، یک فروشگاه معتبر انتخاب کنید.');
      return;
    }
    setBusy(true);
    try {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email: cleanEmail,
        name: cleanName,
        role: newAdminRole,
        vendorId: newAdminRole === 'vendor_admin' ? newAdminVendorId : '',
        status: 'active',
        canManageProducts: true,
        canManageOrders: true,
        canUseAi: true,
        canManageBranding: newAdminRole === 'super_admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewAdminUid('');
      setNewAdminEmail('');
      setNewAdminName('');
      showFeedback('ادمین جدید با موفقیت ثبت شد.', 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'ثبت ادمین ناموفق بود. شناسه UID معتبر وارد کنید'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleAdminField = async (
    member: AdminMember,
    field: 'status' | 'canManageProducts' | 'canManageOrders' | 'canUseAi' | 'canManageBranding'
  ) => {
    setBusy(true);
    try {
      const updateData =
        field === 'status'
          ? { status: member.status === 'active' ? 'suspended' : 'active', updatedAt: serverTimestamp() }
          : { [field]: !member[field], updatedAt: serverTimestamp() };
      await updateDoc(doc(db, 'admins', member.uid), updateData);
      showFeedback(`دسترسی‌های «${member.name}» بروزرسانی شد.`, 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'تغییر مجوز ادمین ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteAdmin = async (uid: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'admins', uid));
      showFeedback('ادمین با موفقیت حذف شد.', 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'حذف ادمین ناموفق بود'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setPTitle('');
    setPBrand('');
    setPPrice('');
    setPCompareAtPrice('');
    setPStock('15');
    setPImageUrl(SITE_IMAGES.smartphone);
    setPGalleryUrls([]);
    setPColors([]);
    setPSizes([]);
    setPSpecs([]);
    setPAvailabilityLabel('in_stock');
    setPCustomLabels([]);
    setPDesc('');
    setPSeoTitle('');
    setPSeoDescription('');
    setPSeoKeywords('');
    setPStatus('published');
    setPFeatured(true);
  };

  const generateProductCopyWithAi = async () => {
    if (cms.aiEnabled === false || cms.aiModesCopyEnabled === false) {
      showFeedback('تولید توضیحات هوشمند در تنظیمات غیرفعال است.', 'info');
      return;
    }
    if (!pTitle.trim()) {
      showFeedback('ابتدا نام محصول را وارد کنید.', 'error');
      return;
    }
    setPAiBusy(true);
    try {
      const provider = integ.aiActiveProvider || 'gemini';
      const model =
        provider === 'openai'
          ? integ.aiOpenAiModel
          : provider === 'openrouter'
          ? integ.aiOpenRouterModel
          : provider === 'custom'
          ? integ.aiCustomModel
          : integ.aiGeminiModel;
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'product_copy',
          prompt: `نام محصول: ${pTitle} | دسته: ${pCategory} | برند: ${pBrand || 'متفرقه'} | قیمت: ${formatToman(Number(pPrice) || 0)}`.slice(0, 1500),
          provider,
          model: model || undefined,
          customBaseUrl: provider === 'custom' ? integ.aiCustomBaseUrl || undefined : undefined,
          systemPrompt: integ.aiSystemPromptCopy || undefined,
          fallbackToGemini: integ.aiFallbackToGemini !== false,
          maxPromptLength: cms.aiMaxPromptLength ?? integ.aiMaxPromptLength ?? 600,
          dailyLimit: cms.aiDailyLimit ?? integ.aiDailyLimitPerUser ?? 30,
          cooldownSec: integ.aiRequestCooldownSec ?? 3,
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) showFeedback(data.error || 'خطا در هوش مصنوعی', 'error');
      else if (data.text) {
        setPDesc(data.text.slice(0, 4000));
        showFeedback('توضیحات محصول توسط هوش مصنوعی تولید شد.', 'success');
      }
    } catch {
      showFeedback('عدم دسترسی به سرویس هوش مصنوعی.', 'error');
    } finally {
      setPAiBusy(false);
    }
  };

  const generateProductSeoWithAi = async () => {
    if (cms.aiEnabled === false || cms.aiModesSeoEnabled === false) {
      showFeedback('تولید سئو هوشمند در تنظیمات غیرفعال است.', 'info');
      return;
    }
    if (!pTitle.trim()) {
      showFeedback('ابتدا نام محصول را وارد کنید.', 'error');
      return;
    }
    setPAiBusy(true);
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'seo_meta',
          prompt: `عنوان محصول: ${pTitle}\nدسته‌بندی: ${pCategory}\nبرند: ${pBrand || 'متفرقه'}\nتوضیحات: ${pDesc.slice(0, 300)}`.slice(0, 1500),
          ...getAdminAiExtras('seo_meta'),
        }),
      });
      const data = (await res.json()) as {
        result?: { seoTitle?: string; seoDescription?: string; keywords?: string[] | string };
        error?: string;
      };
      if (!res.ok) showFeedback(data.error || 'خطا در تولید سئو', 'error');
      else if (data.result) {
        setPSeoTitle((data.result.seoTitle || '').slice(0, 120));
        setPSeoDescription((data.result.seoDescription || '').slice(0, 320));
        const kw = Array.isArray(data.result.keywords)
          ? data.result.keywords.filter(Boolean).join('، ')
          : typeof data.result.keywords === 'string'
          ? data.result.keywords
          : '';
        if (kw) setPSeoKeywords(kw.slice(0, 240));
        showFeedback('عنوان، توضیحات متا و کلمات کلیدی سئوی محصول تولید شد.', 'success');
      }
    } catch {
      showFeedback('عدم دسترسی به سرویس هوش مصنوعی.', 'error');
    } finally {
      setPAiBusy(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStore = stores.find((s) => s.id === pStoreId) || stores[0];
    if (!targetStore) {
      showFeedback('ابتدا حداقل یک فروشگاه ایجاد کنید یا داده‌های اولیه را بارگذاری نمایید.', 'error');
      return;
    }
    if (pTitle.trim().length < 2) {
      showFeedback('نام محصول باید حداقل ۲ کاراکتر باشد.', 'error');
      return;
    }
    if (!isValidRuleUrl(pImageUrl.trim())) {
      showFeedback('تصویر محصول معتبر نیست.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    const id = makeSafeId('prod');
    const numCompare = pCompareAtPrice ? Math.max(0, Number(pCompareAtPrice) || 0) : undefined;
    try {
      const payload: Record<string, unknown> = {
        id,
        storeId: targetStore.id,
        storeName: targetStore.name,
        ownerUid: targetStore.ownerUid,
        title: pTitle.trim().slice(0, 200),
        slug: slugifyAscii(pTitle, 'prod'),
        category: pCategory,
        brand: pBrand.trim().slice(0, 80),
        price: Math.max(0, Number(pPrice) || 0),
        stock: Math.max(0, Math.floor(Number(pStock) || 0)),
        imageUrl: pImageUrl.trim().slice(0, 200000),
        galleryUrls: pGalleryUrls.slice(0, 4).map((u) => u.trim().slice(0, 130000)).filter(Boolean),
        colors: pColors.slice(0, 12),
        sizes: pSizes.slice(0, 12),
        specs: pSpecs.slice(0, 20),
        availabilityLabel: pAvailabilityLabel,
        customLabels: pCustomLabels.slice(0, 4),
        description: pDesc.trim().slice(0, 4000),
        seoTitle: (pSeoTitle.trim() || pTitle.trim()).slice(0, 120),
        seoDescription: (pSeoDescription.trim() || pDesc.trim()).slice(0, 320),
        seoKeywords: pSeoKeywords.trim().slice(0, 240),
        status: pStatus,
        featured: pFeatured,
        rating: 5,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (numCompare !== undefined && numCompare > 0) payload.compareAtPrice = numCompare;
      await setDoc(doc(db, 'products', id), payload);
      resetProductForm();
      showFeedback('محصول جدید با تمام جزئیات، برچسب و تصاویر در بازارآرا منتشر شد.', 'success');
      onRefresh();
    } catch (err) {
      showFeedback(formatAdminError(err, 'ثبت محصول انجام نشد'), 'error');
      console.error('handleCreateProduct error:', err);
    } finally {
      setBusy(false);
    }
  };

  const saveBrandingSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const builtSettings = buildSanitizedSiteSettings(cms);
    if (builtSettings.error) {
      showFeedback(builtSettings.error, 'error');
      return;
    }
    const builtInteg = buildSanitizedIntegrationConfig(integ);
    if (builtInteg.error) {
      showFeedback(builtInteg.error, 'error');
      return;
    }

    setBusy(true);
    setFeedback('');
    let settingsErr = '';
    let integErr = '';

    try {
      await setDoc(doc(db, 'siteSettings', 'global'), builtSettings.data);
      cmsDirtyRef.current = false;
      onSettingsSaved(cms);
    } catch (err) {
      settingsErr = formatAdminError(err, 'ذخیره تنظیمات ظاهر و سئو ناموفق بود');
      console.error('siteSettings save error:', err);
    }

    try {
      await setDoc(doc(db, 'integrationConfigs', 'admin'), builtInteg.data);
      integDirtyRef.current = false;
      onIntegrationsSaved(integ);
    } catch (err) {
      integErr = formatAdminError(err, 'ذخیره تنظیمات ماژول‌ها و هوش مصنوعی ناموفق بود');
      console.error('integrationConfigs save error:', err);
    }

    setBusy(false);
    if (settingsErr || integErr) {
      showFeedback([settingsErr, integErr].filter(Boolean).join(' | '), 'error');
    } else {
      showFeedback(
        'تمام تنظیمات سایت، ماژول‌ها، هوش مصنوعی، بنرها، سئو و فاوآیکن ذخیره و فوراً اعمال شدند.',
        'success'
      );
    }
  };

  const saveModulesSettings = async () => {
    setBusy(true);
    setFeedback('');
    setModulesSaveStatus(null);

    const builtSettings = buildSanitizedSiteSettings(cms);
    const builtInteg = buildSanitizedIntegrationConfig(integ);
    const errors: string[] = [];

    if (builtSettings.error) {
      errors.push(builtSettings.error);
    } else {
      try {
        await setDoc(doc(db, 'siteSettings', 'global'), builtSettings.data);
        cmsDirtyRef.current = false;
        onSettingsSaved(cms);
      } catch (err) {
        console.error('saveModulesSettings siteSettings error:', err, Object.keys(builtSettings.data));
        errors.push(formatAdminError(err, 'ذخیره وضعیت بخش‌ها و تم ناموفق بود'));
      }
    }

    if (builtInteg.error) {
      errors.push(builtInteg.error);
    } else {
      try {
        await setDoc(doc(db, 'integrationConfigs', 'admin'), builtInteg.data);
        integDirtyRef.current = false;
        onIntegrationsSaved(integ);
      } catch (err) {
        console.error('saveModulesSettings integrationConfigs error:', err, Object.keys(builtInteg.data));
        errors.push(formatAdminError(err, 'ذخیره وضعیت سرویس‌ها ناموفق بود'));
      }
    }

    setBusy(false);
    if (errors.length > 0) {
      const msg = errors.join(' | ');
      setModulesSaveStatus({ text: msg, tone: 'error' });
      showFeedback(msg, 'error');
    } else {
      const msg = 'تنظیمات ماژول‌ها، تم، رنگ‌بندی و درصدها ذخیره و روی کل سایت اعمال شدند.';
      setModulesSaveStatus({ text: msg, tone: 'success' });
      showFeedback(msg, 'success');
    }
  };

  const testActiveAiProvider = async () => {
    if (!getBackendToken()) {
      showFeedback('برای تست اتصال هوش مصنوعی، ابتدا در تب «بک‌اند و همگام‌سازی» نشست مدیریت بک‌اند را فعال کنید.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    const active = integ.aiActiveProvider || 'gemini';
    const model =
      active === 'openai'
        ? integ.aiOpenAiModel
        : active === 'openrouter'
        ? integ.aiOpenRouterModel
        : active === 'custom'
        ? integ.aiCustomModel
        : integ.aiGeminiModel;
    try {
      const { ok, data } = await safeFetchJson<{ message?: string; error?: string }>('/api/ai/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getBackendToken()}`,
        },
        body: JSON.stringify({
          provider: active,
          model: model || undefined,
        }),
      });
      showFeedback(data.message || data.error || 'نتیجه نامشخص', ok ? 'success' : 'error');
    } catch {
      showFeedback('خطا در بررسی اتصال سرویس هوش مصنوعی.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const getAdminAiExtras = (mode: 'seo_meta' | 'admin_insight') => {
    const provider = integ.aiActiveProvider || 'gemini';
    const model =
      provider === 'openai'
        ? integ.aiOpenAiModel
        : provider === 'openrouter'
        ? integ.aiOpenRouterModel
        : provider === 'custom'
        ? integ.aiCustomModel
        : integ.aiGeminiModel;
    const systemPrompt =
      mode === 'seo_meta' ? integ.aiSystemPromptSeo : integ.aiSystemPromptInsight;

    return {
      provider,
      model: model || undefined,
      customBaseUrl: provider === 'custom' ? integ.aiCustomBaseUrl || undefined : undefined,
      systemPrompt: systemPrompt || undefined,
      fallbackToGemini: integ.aiFallbackToGemini !== false,
      maxPromptLength: cms.aiMaxPromptLength ?? integ.aiMaxPromptLength ?? 600,
      dailyLimit: cms.aiDailyLimit ?? integ.aiDailyLimitPerUser ?? 30,
      cooldownSec: integ.aiRequestCooldownSec ?? 3,
    };
  };

  const generateSiteSeoWithAi = async () => {
    if (cms.aiEnabled === false || cms.aiModesSeoEnabled === false) {
      showFeedback('بخش تولید سئوی هوشمند در تنظیمات غیرفعال است.', 'info');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'seo_meta',
          prompt: `نام سایت: ${cms.siteName}\nشعار: ${cms.siteTagline}\nتعداد فروشگاه فعال: ${stores.length}\nحوزه فعالیت: بازار چندفروشندگی آنلاین مثل دیجیکالا و آمازون`,
          ...getAdminAiExtras('seo_meta'),
        }),
      });
      const data = (await res.json()) as {
        result?: {
          seoTitle?: string;
          seoDescription?: string;
          ogTitle?: string;
          ogDescription?: string;
          keywords?: string[] | string;
        };
        error?: string;
      };
      if (!res.ok) {
        showFeedback(data.error || 'خطا در هوش مصنوعی', 'error');
      } else if (data.result) {
        const kw = Array.isArray(data.result.keywords)
          ? data.result.keywords.filter(Boolean).join('، ')
          : typeof data.result.keywords === 'string'
          ? data.result.keywords
          : '';
        setCms((prev) => ({
          ...prev,
          seoTitle: data.result?.seoTitle || prev.seoTitle,
          seoDescription: data.result?.seoDescription || prev.seoDescription,
          seoKeywords: kw ? kw.slice(0, 240) : prev.seoKeywords,
          ogTitle: data.result?.ogTitle || prev.ogTitle,
          ogDescription: data.result?.ogDescription || prev.ogDescription,
        }));
        showFeedback('متن‌های سئو، کلمات کلیدی و پیش‌نمایش لینک توسط هوش مصنوعی تکمیل شد. دکمه ذخیره را بزنید.', 'success');
      }
    } catch {
      showFeedback('عدم دسترسی به سرویس هوش مصنوعی.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveIntegrationConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const built = buildSanitizedIntegrationConfig(integ);
    if (built.error) {
      showFeedback(built.error, 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await setDoc(doc(db, 'integrationConfigs', 'admin'), built.data);
      integDirtyRef.current = false;
      onIntegrationsSaved(integ);
      showFeedback('تنظیمات درگاه پرداخت، سرویس پیامک و ربات تلگرام ذخیره شدند.', 'success');
    } catch (err) {
      showFeedback(formatAdminError(err, 'ذخیره تنظیمات سرویس‌ها ناموفق بود'), 'error');
      console.error('saveIntegrationConfig error:', err);
    } finally {
      setBusy(false);
    }
  };

  const testTelegramBot = async () => {
    if (!integ.telegramAdminChatId?.trim()) {
      showFeedback('ابتدا شناسه چت تلگرام ادمین را وارد کنید.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const { ok, data } = await safeFetchJson<{ message?: string; error?: string }>(
        '/api/integrations/telegram/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chatId: integ.telegramAdminChatId.trim(),
            message: `پیام تست اتصال از پنل مدیریت ${cms.siteName}\nفروشگاه‌های فعال: ${stores.length}\nسفارش‌ها: ${orders.length}`,
          }),
        }
      );
      showFeedback(data.message || data.error || 'نتیجه نامشخص', ok ? 'success' : 'error');
    } catch {
      showFeedback('خطا در تست ربات تلگرام.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const testSmsSend = async () => {
    if (!testSmsPhone.trim()) {
      showFeedback('شماره موبایل مقصد تست پیامک را وارد کنید.', 'error');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const { ok, data } = await safeFetchJson<{ message?: string; error?: string }>(
        '/api/integrations/sms/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            receptor: testSmsPhone.trim(),
            message: `پیامک تست از پنل مدیریت ${cms.siteName}`,
            sender: integ.smsSenderLine || undefined,
          }),
        }
      );
      showFeedback(data.message || data.error || 'نتیجه نامشخص', ok ? 'success' : 'error');
    } catch {
      showFeedback('خطا در تست سرویس پیامک.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const generateMarketInsight = async () => {
    if (cms.aiEnabled === false || cms.aiModesInsightEnabled === false) {
      setFeedback('گزارش تحلیلی هوشمند در تنظیمات غیرفعال است.');
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'admin_insight',
          prompt: 'گزارش مدیریتی بازار چندفروشندگی من را تحلیل کن و ۳ راهکار رشد فروش ارائه بده.',
          context: `تعداد فروشگاه‌ها: ${stores.length}\nتعداد محصولات: ${products.length}\nتعداد سفارش‌ها: ${orders.length}\nجمع فروش: ${formatToman(totalRevenue)}\nدرخواست‌های فروشنده در انتظار: ${pendingApps}`,
          ...getAdminAiExtras('admin_insight'),
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) setFeedback(data.error || 'خطا در هوش مصنوعی');
      else setAiInsight(data.text || '');
    } catch {
      setFeedback('خطا در ارتباط با هوش مصنوعی.');
    } finally {
      setBusy(false);
    }
  };

  const navItems: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'نمای کلی و آمار', icon: LayoutDashboard },
    { id: 'accounting', label: 'حسابداری و گزارش مالی', icon: Receipt },
    { id: 'applications', label: `درخواست‌های فروشگاه‌ها (${formatNumberFa(pendingApps)})`, icon: Inbox },
    { id: 'stores', label: 'مدیریت فروشگاه‌ها', icon: StoreIcon },
    { id: 'categories', label: 'مدیریت دسته‌بندی‌ها', icon: LayoutGrid },
    { id: 'sections', label: 'بخش‌های ویژه و جشنواره‌ها', icon: LayoutTemplate },
    { id: 'products', label: 'محصولات کل بازار', icon: Package },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart },
    { id: 'campaigns', label: 'تخفیف‌ها و کمپین‌ها', icon: Megaphone },
    { id: 'admins', label: 'ادمین‌ها و دسترسی', icon: Users },
    { id: 'branding', label: 'ظاهر، پیش‌نمایش لینک و سئو', icon: Palette },
    { id: 'modules', label: 'روشن/خاموش کردن بخش‌ها', icon: SlidersHorizontal },
    { id: 'ai', label: 'کنترل هوش مصنوعی و API', icon: Bot },
    { id: 'security', label: 'امنیت، رمز و لینک‌ها', icon: KeyRound },
    { id: 'integrations', label: 'پرداخت، پیامک و تلگرام', icon: Send },
    { id: 'hosting', label: 'دیتابیس، همگام‌سازی و هاست ایران', icon: Server },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Sidebar */}
      <aside className="lg:col-span-3 glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-4 lg:sticky lg:top-20">
        <div className="px-3 pb-4 mb-3 border-b border-neutral-100 dark:border-neutral-800 space-y-2.5">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#C81E3A] font-medium mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>مدیریت اصلی</span>
            </div>
            <h2 className="text-base font-bold text-neutral-900 dark:text-white truncate">
              {cms.siteName}
            </h2>
            <p className="text-xs text-neutral-500 truncate mt-0.5 font-mono-tabular" dir="ltr">
              {currentUserEmail}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50/80 dark:bg-neutral-900/70 text-xs text-neutral-500 hover:border-[#C81E3A] hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5" />
              جستجوی سریع پنل
            </span>
            <span className="font-mono-tabular text-[10px] text-neutral-400" dir="ltr">
              Ctrl+K
            </span>
          </button>
        </div>

        <nav className="grid max-h-64 grid-cols-2 gap-1 overflow-y-auto pr-0.5 lg:max-h-none lg:grid-cols-1 lg:overflow-visible">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setFeedback('');
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setTimeout(() => contentTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
                  }
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C81E3A] text-white'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div ref={contentTopRef} className="lg:col-span-9 space-y-6 scroll-mt-20">
        {loadError && (
          <div className="bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 px-4 py-3 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span className="leading-6">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تلاش مجدد
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`text-xs font-medium px-4 py-3 rounded-xl flex items-center justify-between gap-4 border ${
              feedbackTone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
                : feedbackTone === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                : 'bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100'
            }`}
          >
            <span>{feedback}</span>
            <button onClick={() => setFeedback('')} className="cursor-pointer shrink-0" aria-label="بستن پیام">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Fixed Floating Toast so Save/Error feedback is ALWAYS visible regardless of scroll */}
        {feedback && (
          <div
            role="status"
            className={`fixed bottom-5 left-5 right-5 sm:right-auto sm:max-w-md z-50 px-4 py-3 rounded-2xl shadow-lg border flex items-start justify-between gap-3 text-xs font-medium backdrop-blur-md ${
              feedbackTone === 'error'
                ? 'bg-rose-600/95 border-rose-500 text-white'
                : feedbackTone === 'success'
                ? 'bg-emerald-600/95 border-emerald-500 text-white'
                : 'bg-neutral-900/95 border-neutral-700 text-white'
            }`}
          >
            <span className="leading-6">{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback('')}
              className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              aria-label="بستن اعلان"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-[#C81E3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    {!isLiveCatalog
                      ? 'پایگاه داده آماده ذخیره‌سازی کاتالوگ اولیه است'
                      : 'بارگذاری و همگام‌سازی داده‌های دمو'}
                  </h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    با یک کلیک می‌توانید ۷ فروشگاه نمونه، ۶۰ محصول، طرح فروش شگفت‌انگیز شب یلدا و منطقه آزاد را در Firestore ذخیره یا تکمیل کنید.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void syncMissingDemoProducts()}
                  className="px-4 py-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {busy ? 'در حال ثبت...' : 'همگام‌سازی موارد جدید'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void seedInitialMarketplace()}
                  className="px-4 py-2.5 rounded-lg bg-[#C81E3A] text-white text-xs font-medium hover:bg-[#A5162E] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {busy ? 'در حال ثبت...' : 'بارگذاری داده‌های اولیه'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
                <p className="text-xs text-neutral-500 mb-1">کل فروش ثبت‌شده</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatToman(totalRevenue)}
                </p>
              </div>
              <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
                <p className="text-xs text-neutral-500 mb-1">فروشگاه‌ها</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatNumberFa(stores.length)}
                </p>
              </div>
              <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
                <p className="text-xs text-neutral-500 mb-1">محصولات</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatNumberFa(products.length)}
                </p>
              </div>
              <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
                <p className="text-xs text-neutral-500 mb-1">ادمین‌های فعال</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatNumberFa(admins.filter((a) => a.status === 'active').length)}
                </p>
              </div>
            </div>

            <AdminPerformancePanel stores={stores} products={products} orders={orders} />

            <AdminHealthChecklist
              siteSettings={cms}
              stores={stores}
              products={products}
              orders={orders}
              settlements={settlements}
              applications={applications}
              onJump={(nextTab) => setTab(nextTab as AdminTab)}
            />

            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-white mb-4">
                مقایسه تعداد محصولات هر فروشگاه
              </h3>
              {storeChartData.length > 0 ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                    <BarChart data={storeChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="products" fill="#C81E3A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-neutral-500 py-8 text-center">
                  هنوز فروشگاهی در پایگاه داده ثبت نشده است. با دکمه «بارگذاری داده‌های اولیه» در بالا شروع کنید.
                </p>
              )}
            </div>

            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bot className="w-5 h-5 text-[#C81E3A]" />
                  <h3 className="text-sm font-bold">تحلیل هوشمند بازارچه (Gemini AI)</h3>
                </div>
                <button
                  disabled={busy}
                  onClick={() => void generateMarketInsight()}
                  className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer"
                >
                  {busy ? 'در حال تحلیل...' : 'تولید گزارش تحلیلی'}
                </button>
              </div>
              {aiInsight ? (
                <div className="text-sm text-neutral-700 dark:text-neutral-300 leading-7 whitespace-pre-line bg-neutral-50 dark:bg-neutral-900 p-4 rounded-xl">
                  {aiInsight}
                </div>
              ) : (
                <p className="text-xs text-neutral-500">
                  برای دریافت پیشنهادهای افزایش فروش و مدیریت فروشگاه‌ها روی دکمه بالا کلیک کنید.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 2. STORES & VENDOR APPLICATIONS */}
        {tab === 'stores' && (
          <div className="space-y-6">
            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-[#C81E3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    {stores.length === 0
                      ? 'هنوز فروشگاهی در پایگاه داده واقعی ثبت نشده است'
                      : 'بارگذاری و تکمیل فروشگاه‌ها و محصولات دمو'}
                  </h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    می‌توانید ۷ فروشگاه، ۶۰ محصول، بخش‌های شب یلدا و منطقه آزاد و کمپین‌های تخفیف را با یک کلیک ذخیره یا همگام‌سازی کنید.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void syncMissingDemoProducts()}
                  className="px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {busy ? 'در حال ثبت...' : 'همگام‌سازی موارد جدید'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void seedInitialMarketplace()}
                  className="brand-btn px-4 py-2.5 rounded-xl text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {busy ? 'در حال ثبت...' : 'بارگذاری داده‌های اولیه'}
                </button>
              </div>
            </div>
            {pendingApps > 0 && (
              <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  {formatNumberFa(pendingApps)} درخواست جدید ثبت‌نام فروشگاه در انتظار بررسی شماست.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('applications')}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer whitespace-nowrap"
                >
                  مشاهده درخواست‌های فروشگاه‌ها
                </button>
              </div>
            )}

            <form
              onSubmit={handleCreateStore}
              className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#C81E3A]" />
                  {editingStoreId ? 'ویرایش فروشگاه انتخاب‌شده' : 'افزودن فروشگاه جدید'}
                </h3>
                {editingStoreId && (
                  <button
                    type="button"
                    onClick={resetStoreForm}
                    className="text-xs text-neutral-500 hover:text-neutral-900 cursor-pointer"
                  >
                    انصراف از ویرایش
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="نام فروشگاه"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <select
                  value={newStoreCategory}
                  onChange={(e) => setNewStoreCategory(e.target.value)}
                  className="px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  {categoryNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  value={newStoreCity}
                  onChange={(e) => setNewStoreCity(e.target.value)}
                  placeholder="شهر"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  dir="ltr"
                  value={newStoreOwnerUid}
                  onChange={(e) => setNewStoreOwnerUid(e.target.value)}
                  disabled={Boolean(editingStoreId)}
                  placeholder="UID مالک فروشگاه"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-60"
                />
                <input
                  dir="ltr"
                  value={newStoreOwnerEmail}
                  onChange={(e) => setNewStoreOwnerEmail(e.target.value)}
                  placeholder="ایمیل مالک"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={newStoreCommission}
                  onChange={(e) => setNewStoreCommission(e.target.value)}
                  placeholder="نرخ کمیسیون (٪)"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ImageUploadField
                  label="لوگو فروشگاه"
                  value={newStoreLogoUrl}
                  onChange={setNewStoreLogoUrl}
                  preset="logo"
                  previewAspect="logo"
                  compact
                />
                <ImageUploadField
                  label="بنر فروشگاه"
                  value={newStoreBannerUrl}
                  onChange={setNewStoreBannerUrl}
                  preset="banner"
                  previewAspect="wide"
                  compact
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-lg bg-[#C81E3A] text-white text-xs font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
              >
                {editingStoreId ? 'ذخیره تغییرات فروشگاه' : 'ایجاد فروشگاه'}
              </button>
            </form>

            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">نام فروشگاه</th>
                    <th className="py-3 px-4 font-medium">دسته‌بندی</th>
                    <th className="py-3 px-4 font-medium">کمیسیون</th>
                    <th className="py-3 px-4 font-medium">وضعیت</th>
                    <th className="py-3 px-4 font-medium">کنترل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {stores.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <SafeImage
                            src={s.logoUrl}
                            alt={s.name}
                            className="w-9 h-9 rounded-lg object-cover bg-neutral-100 shrink-0"
                          />
                          <span className="font-semibold">{s.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-500">{s.category}</td>
                      <td className="py-3 px-4 tabular-nums">{formatNumberFa(s.commissionRate)}٪</td>
                      <td className="py-3 px-4 text-xs">
                        <span className={s.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                          {s.status === 'active' ? 'فعال' : 'معلق'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedProductStoreId(s.id);
                              setPStoreId(s.id);
                              setTab('products');
                            }}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                          >
                            محصولات ({formatNumberFa(products.filter((p) => p.storeId === s.id).length)})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrderStoreId(s.id);
                              setTab('orders');
                            }}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                          >
                            سفارش‌ها ({formatNumberFa(orders.filter((o) => o.storeIds.includes(s.id)).length)})
                          </button>
                          <button
                            onClick={() => {
                              setEditingStoreId(s.id);
                              setNewStoreName(s.name);
                              setNewStoreCategory(s.category);
                              setNewStoreCity(s.city || '');
                              setNewStoreOwnerUid(s.ownerUid);
                              setNewStoreOwnerEmail(s.ownerEmail || '');
                              setNewStoreCommission(String(s.commissionRate));
                              setNewStoreLogoUrl(s.logoUrl || '');
                              setNewStoreBannerUrl(s.bannerUrl || '');
                              contentTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            className="p-1 text-neutral-500 hover:text-[#C81E3A] cursor-pointer"
                            aria-label="ویرایش فروشگاه"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => void toggleStoreStatus(s)}
                            className="text-xs text-[#C81E3A] hover:underline cursor-pointer"
                          >
                            {s.status === 'active' ? 'تعلیق موقت' : 'فعال‌سازی'}
                          </button>
                          {confirmDeleteStoreId === s.id ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px]">
                              <button
                                disabled={busy}
                                onClick={() => void deleteStoreWithProducts(s)}
                                className="text-rose-600 font-bold hover:underline cursor-pointer"
                              >
                                تایید حذف
                              </button>
                              <button
                                onClick={() => setConfirmDeleteStoreId(null)}
                                className="text-neutral-500 hover:underline cursor-pointer"
                              >
                                لغو
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteStoreId(s.id)}
                              className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                              aria-label="حذف فروشگاه"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. ADMINS & STRICT VENDOR ALLOWLIST */}
        {tab === 'admins' && (
          <div className="space-y-6">
            {/* Primary: Pre-registered Vendor Store Managers (Gmail + Username + Password) */}
            <form
              onSubmit={handleCreateVendorInvite}
              className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-base font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#C81E3A]" />
                  ثبت مدیر مجاز فروشگاه (ورود اختصاصی /frooshandeghan)
                </h3>
                <p className="text-xs text-neutral-500 leading-6">
                  فقط جیمیل‌ها، نام‌های کاربری و رمزهای عبور ثبت‌شده در این بخش اجازه ورود به پنل فروشگاه را دارند. رمز عبور مستقیماً و رمزنگاری‌شده در Firebase Auth ثبت می‌شود و هرگز به‌صورت خام ذخیره نمی‌گردد.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder="نام و نام خانوادگی مدیر فروشگاه"
                  className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  required
                  type="email"
                  dir="ltr"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  placeholder="vendor@gmail.com"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  dir="ltr"
                  value={invUsername}
                  onChange={(e) => setInvUsername(e.target.value)}
                  placeholder="نام کاربری انگلیسی (اختیاری)"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  type="password"
                  dir="ltr"
                  value={invPassword}
                  onChange={(e) => setInvPassword(e.target.value)}
                  placeholder="رمز اولیه (حداقل ۸ حرف - اختیاری)"
                  className="px-3.5 py-2.5 text-xs text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <select
                  value={invVendorId || stores[0]?.id || ''}
                  onChange={(e) => setInvVendorId(e.target.value)}
                  className="px-3 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="brand-btn px-5 py-2.5 rounded-xl text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'در حال ثبت...' : 'افزودن به فهرست مجاز'}
                </button>
              </div>
            </form>

            {/* Allowlist Table */}
            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl overflow-x-auto">
              <div className="px-5 py-4 border-b border-neutral-200/70 dark:border-neutral-800/80 flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                  فهرست مدیران مجاز فروشگاه‌ها ({formatNumberFa(vendorInvites.length)})
                </h4>
                <span className="text-[11px] text-neutral-500">آدرس ورود: /frooshandeghan</span>
              </div>
              <table className="w-full text-sm text-right">
                <thead className="border-b border-neutral-200/70 dark:border-neutral-800/80 text-xs text-neutral-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">نام / جیمیل</th>
                    <th className="py-3 px-4 font-medium">نام کاربری</th>
                    <th className="py-3 px-4 font-medium">فروشگاه</th>
                    <th className="py-3 px-4 font-medium">وضعیت</th>
                    <th className="py-3 px-4 font-medium">مدیریت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                  {vendorInvites.map((inv) => {
                    const isEditing = editingInviteId === inv.id;
                    const linkedAdmin =
                      admins.find((a) => a.uid === inv.authUid) ||
                      admins.find((a) => a.email.toLowerCase() === inv.email.toLowerCase());
                    const linkedStore = stores.find((s) => s.id === inv.vendorId);
                    const linkedApp = applications.find(
                      (ap) =>
                        ap.assignedStoreId === inv.vendorId ||
                        ap.email.toLowerCase() === inv.email.toLowerCase()
                    );
                    const effMaxProd = linkedAdmin?.maxProducts ?? inv.maxProducts ?? 50;
                    const effMaxDisc = linkedAdmin?.maxDiscountPercent ?? inv.maxDiscountPercent ?? 50;
                    return (
                      <Fragment key={inv.id}>
                        <tr>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-xs text-neutral-900 dark:text-white">{inv.name}</p>
                            <p className="text-[11px] text-neutral-500 font-mono-tabular" dir="ltr">
                              {inv.email}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono-tabular text-neutral-600 dark:text-neutral-300" dir="ltr">
                            {inv.username ? `@${inv.username}` : 'فقط جیمیل'}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <p>{inv.storeName}</p>
                            <p className="text-[10px] text-neutral-500 tabular-nums mt-0.5">
                              سقف {formatNumberFa(effMaxProd)} کالا · تخفیف تا {formatNumberFa(effMaxDisc)}٪
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              onClick={() => void toggleInviteStatus(inv)}
                              className={`text-xs font-medium cursor-pointer ${
                                inv.status === 'active'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600'
                              }`}
                            >
                              {inv.status === 'active' ? 'فعال' : 'تعلیق موقت'}
                            </button>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingInviteId(isEditing ? null : inv.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                              >
                                <SlidersHorizontal className="w-3 h-3 text-[#C81E3A]" />
                                {isEditing ? 'بستن' : 'محدودیت‌ها و رمز'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void sendResetForEmail(inv.email)}
                                className="text-[11px] text-[#C81E3A] hover:underline whitespace-nowrap cursor-pointer"
                              >
                                ریست رمز
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void deleteVendorInvite(inv)}
                                className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                                aria-label="حذف از فهرست مجاز"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isEditing && (
                          <tr>
                            <td colSpan={5} className="p-0">
                              <AdminVendorLimitsEditor
                                invite={inv}
                                linkedAdmin={linkedAdmin}
                                linkedStore={linkedStore}
                                linkedApplication={linkedApp}
                                onSendPasswordReset={sendResetForEmail}
                                onFeedback={showFeedback}
                                onSaved={onRefresh}
                                onClose={() => setEditingInviteId(null)}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {vendorInvites.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-neutral-500">
                        هنوز مدیر فروشگاهی در فهرست مجاز ثبت نشده است. از فرم بالا اولین جیمیل و نام کاربری مجاز را تعریف کنید.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Secondary: Direct UID Admin Registry */}
            <form
              onSubmit={handleSaveAdmin}
              className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 space-y-4"
            >
              <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                افزودن پیشرفته ادمین با شناسه Firebase UID (مدیر ارشد یا فروشنده)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  required
                  dir="ltr"
                  value={newAdminUid}
                  onChange={(e) => setNewAdminUid(e.target.value)}
                  placeholder="Firebase UID کاربر"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  required
                  dir="ltr"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="ایمیل"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  required
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  placeholder="نام و نام خانوادگی"
                  className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <select
                  value={newAdminRole}
                  onChange={(e) => setNewAdminRole(e.target.value as 'super_admin' | 'vendor_admin')}
                  className="px-3 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                >
                  <option value="vendor_admin">ادمین فروشگاه</option>
                  <option value="super_admin">مدیر ارشد (کل سایت)</option>
                </select>
                {newAdminRole === 'vendor_admin' && (
                  <select
                    value={newAdminVendorId}
                    onChange={(e) => setNewAdminVendorId(e.target.value)}
                    className="px-3 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                ثبت مستقیم با UID
              </button>
            </form>

            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">نام / ایمیل</th>
                    <th className="py-3 px-4 font-medium">نقش</th>
                    <th className="py-3 px-4 font-medium">مجوزها</th>
                    <th className="py-3 px-4 font-medium">وضعیت</th>
                    <th className="py-3 px-4 font-medium">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {admins.map((m) => (
                    <tr key={m.uid}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-xs">{m.name}</p>
                        <p className="text-[11px] text-neutral-500 font-mono-tabular" dir="ltr">
                          {m.email}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {m.role === 'super_admin' ? 'مدیر ارشد' : 'ادمین فروشگاه'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {(
                            [
                              ['canManageProducts', 'محصولات'],
                              ['canManageOrders', 'سفارش'],
                              ['canUseAi', 'هوش مصنوعی'],
                              ['canManageBranding', 'برندینگ'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              onClick={() => void toggleAdminField(m, key)}
                              className={`px-2 py-0.5 rounded border cursor-pointer ${
                                m[key]
                                  ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                                  : 'border-neutral-300 dark:border-neutral-700 text-neutral-400'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          onClick={() => void toggleAdminField(m, 'status')}
                          className={`text-xs font-medium cursor-pointer ${
                            m.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600'
                          }`}
                        >
                          {m.status === 'active' ? 'فعال' : 'تعلیق‌شده'}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          onClick={() => void deleteAdmin(m.uid)}
                          className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                          aria-label="حذف ادمین"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {admins.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-neutral-500">
                        شما به عنوان مدیر اصلی پیش‌فرض فعال هستید. از فرم بالا می‌توانید ادمین‌های دیگر را اضافه کنید.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2b. DEDICATED VENDOR APPLICATIONS TAB */}
        {tab === 'applications' && (
          <AdminApplicationsTab
            applications={applications}
            busy={busy}
            onDecision={handleApplicationDecision}
            onFeedback={showFeedback}
            onRefresh={onRefresh}
          />
        )}

        {/* 2c. DYNAMIC CATEGORIES MANAGER TAB */}
        {tab === 'categories' && (
          <AdminCategoriesTab
            cms={cms}
            products={products}
            onCmsChange={setCms}
            onSaveSettings={saveSettingsOverride}
            onFeedback={showFeedback}
            onRefresh={onRefresh}
          />
        )}

        {/* 2d. CUSTOM PROMOTIONAL SECTIONS TAB */}
        {tab === 'sections' && (
          <AdminSectionsTab
            settings={cms}
            products={products}
            busy={busy}
            onSaveSettings={saveSettingsOverride}
          />
        )}

        {/* 4. ALL PRODUCTS */}
        {tab === 'products' && (
          <div className="space-y-6">
            <form
              onSubmit={async (e) => {
                if (editingProductId) {
                  e.preventDefault();
                  if (pTitle.trim().length < 2) {
                    showFeedback('نام محصول باید حداقل ۲ کاراکتر باشد.', 'error');
                    return;
                  }
                  if (!isValidRuleUrl(pImageUrl.trim())) {
                    showFeedback('تصویر محصول معتبر نیست.', 'error');
                    return;
                  }
                  setBusy(true);
                  try {
                    const targetStore = stores.find((s) => s.id === pStoreId);
                    const updateData: Record<string, unknown> = {
                      title: pTitle.trim().slice(0, 200),
                      brand: pBrand.trim().slice(0, 80),
                      category: pCategory,
                      ...(targetStore
                        ? {
                            storeId: targetStore.id,
                            storeName: targetStore.name,
                            ownerUid: targetStore.ownerUid,
                          }
                        : {}),
                      price: Math.max(0, Number(pPrice) || 0),
                      stock: Math.max(0, Math.floor(Number(pStock) || 0)),
                      imageUrl: pImageUrl.trim().slice(0, 200000),
                      galleryUrls: pGalleryUrls.slice(0, 4).map((u) => u.trim().slice(0, 130000)).filter(Boolean),
                      colors: pColors.slice(0, 12),
                      sizes: pSizes.slice(0, 12),
                      specs: pSpecs.slice(0, 20),
                      availabilityLabel: pAvailabilityLabel,
                      customLabels: pCustomLabels.slice(0, 4),
                      description: pDesc.trim().slice(0, 4000),
                      seoTitle: (pSeoTitle.trim() || pTitle.trim()).slice(0, 120),
                      seoDescription: (pSeoDescription.trim() || pDesc.trim()).slice(0, 320),
                      seoKeywords: pSeoKeywords.trim().slice(0, 240),
                      status: pStatus,
                      featured: pFeatured,
                      updatedAt: serverTimestamp(),
                    };
                    updateData.compareAtPrice =
                      pCompareAtPrice && Number(pCompareAtPrice) > 0
                        ? Math.max(0, Number(pCompareAtPrice) || 0)
                        : deleteField();
                    await updateDoc(doc(db, 'products', editingProductId), updateData);
                    resetProductForm();
                    showFeedback('اطلاعات، فروشگاه، تصاویر، رنگ‌بندی و سئوی محصول ویرایش شد.', 'success');
                    onRefresh();
                  } catch (err) {
                    showFeedback(formatAdminError(err, 'ویرایش محصول انجام نشد'), 'error');
                  } finally {
                    setBusy(false);
                  }
                  return;
                }
                await handleCreateProduct(e);
              }}
              className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold">
                  {editingProductId ? 'ویرایش محصول انتخاب‌شده' : 'افزودن محصول به هر فروشگاه'}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {cms.aiEnabled !== false && cms.aiModesCopyEnabled !== false && (
                    <button
                      type="button"
                      disabled={pAiBusy}
                      onClick={() => void generateProductCopyWithAi()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer disabled:opacity-50"
                    >
                      <Bot className="w-3.5 h-3.5 text-[#C81E3A]" />
                      تولید توضیح هوشمند
                    </button>
                  )}
                  {cms.aiEnabled !== false && cms.aiModesSeoEnabled !== false && (
                    <button
                      type="button"
                      disabled={pAiBusy}
                      onClick={() => void generateProductSeoWithAi()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer disabled:opacity-50"
                    >
                      <Bot className="w-3.5 h-3.5 text-[#C81E3A]" />
                      بهینه‌سازی سئو محصول
                    </button>
                  )}
                  {editingProductId && (
                    <button
                      type="button"
                      onClick={resetProductForm}
                      className="text-xs text-neutral-500 hover:text-neutral-900 cursor-pointer"
                    >
                      انصراف از ویرایش
                    </button>
                  )}
                </div>
              </div>
              <DigikalaImporterBox
                compact
                onImported={(imported: ImportedDigikalaProduct) => {
                  if (imported.title) setPTitle(imported.title.slice(0, 160));
                  if (imported.brand) setPBrand(imported.brand.slice(0, 80));
                  if (imported.category) {
                    const matched = categoryNames.find(
                      (c) => c === imported.category || imported.category.includes(c) || c.includes(imported.category)
                    );
                    if (matched) setPCategory(matched);
                  }
                  if (imported.price > 0) setPPrice(String(imported.price));
                  setPCompareAtPrice(
                    imported.compareAtPrice && imported.compareAtPrice > imported.price
                      ? String(imported.compareAtPrice)
                      : ''
                  );
                  if (imported.description) setPDesc(imported.description.slice(0, 4000));
                  if (imported.imageUrl) setPImageUrl(imported.imageUrl);
                  setPGalleryUrls((imported.galleryUrls || []).slice(0, 3));
                  if (imported.colors?.length) setPColors(imported.colors);
                  if (imported.specs?.length) setPSpecs(imported.specs);
                  setPStock(String(Math.max(0, Number(imported.stock) || 0)));
                  if (imported.availabilityLabel) setPAvailabilityLabel(imported.availabilityLabel);
                  showFeedback('اطلاعات محصول از دیجیکالا دریافت و در فرم وارد شد.', 'success');
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  placeholder="نام محصول"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <select
                  value={pStoreId}
                  onChange={(e) => setPStoreId(e.target.value)}
                  className="px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={pCategory}
                  onChange={(e) => setPCategory(e.target.value)}
                  className="px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  {categoryNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  required
                  type="number"
                  min={0}
                  value={pPrice}
                  onChange={(e) => setPPrice(e.target.value)}
                  placeholder="قیمت (تومان)"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={pCompareAtPrice}
                  onChange={(e) => setPCompareAtPrice(e.target.value)}
                  placeholder="قیمت قبل تخفیف (اختیاری)"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                />
                <input
                  required
                  type="number"
                  min={0}
                  value={pStock}
                  onChange={(e) => setPStock(e.target.value)}
                  placeholder="موجودی"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                />
                <input
                  value={pBrand}
                  onChange={(e) => setPBrand(e.target.value)}
                  placeholder="برند (اختیاری)"
                  className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 sm:col-span-3"
                />
                <select
                  value={pStatus}
                  onChange={(e) => setPStatus(e.target.value as 'published' | 'draft')}
                  aria-label="وضعیت انتشار محصول"
                  className="px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  <option value="published">منتشر شده (نمایش در سایت)</option>
                  <option value="draft">پیش‌نویس (فقط در پنل‌ها)</option>
                </select>
                <label className="inline-flex items-center gap-2 text-sm px-1 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={pFeatured}
                    onChange={(e) => setPFeatured(e.target.checked)}
                    className="w-4 h-4 accent-[#C81E3A]"
                  />
                  محصول ویژه (نمایش در بخش منتخب‌ها)
                </label>
              </div>

              <ImageUploadField
                label="تصویر اصلی محصول"
                value={pImageUrl}
                onChange={setPImageUrl}
                preset="product"
              />

              <textarea
                rows={3}
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="توضیحات معرفی محصول..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />

              <ProductVariantEditor
                availabilityLabel={pAvailabilityLabel}
                onAvailabilityChange={setPAvailabilityLabel}
                customLabels={pCustomLabels}
                onCustomLabelsChange={setPCustomLabels}
                colors={pColors}
                onColorsChange={setPColors}
                sizes={pSizes}
                onSizesChange={setPSizes}
                specs={pSpecs}
                onSpecsChange={setPSpecs}
                galleryUrls={pGalleryUrls}
                onGalleryUrlsChange={setPGalleryUrls}
              />

              <div className="border-t border-neutral-200 dark:border-neutral-800 pt-4 space-y-3">
                <p className="text-xs font-bold flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300">
                  <Globe className="w-3.5 h-3.5 text-[#C81E3A]" />
                  سئوی اختصاصی این محصول در گوگل
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={pSeoTitle}
                    onChange={(e) => setPSeoTitle(e.target.value)}
                    placeholder="عنوان سئو گوگل (حداکثر ۶۰ کاراکتر)"
                    maxLength={120}
                    className="px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <input
                    value={pSeoKeywords}
                    onChange={(e) => setPSeoKeywords(e.target.value)}
                    placeholder="کلمات کلیدی سئو (با ویرگول جدا کنید)"
                    maxLength={240}
                    className="px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <textarea
                    rows={2}
                    value={pSeoDescription}
                    onChange={(e) => setPSeoDescription(e.target.value)}
                    placeholder="توضیحات متا سئو برای نمایش در نتایج گوگل (حداکثر ۱۵۵ کاراکتر)..."
                    maxLength={320}
                    className="sm:col-span-2 px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="brand-btn px-5 py-2.5 rounded-lg text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {editingProductId ? 'ذخیره تغییرات محصول' : 'انتشار محصول'}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={selectedProductStoreId}
                  onChange={(e) => setSelectedProductStoreId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  <option value="all">همه فروشگاه‌ها ({formatNumberFa(products.length)})</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({formatNumberFa(products.filter((p) => p.storeId === s.id).length)})
                    </option>
                  ))}
                </select>
                <select
                  value={selectedProductCategory}
                  onChange={(e) => setSelectedProductCategory(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  <option value="all">همه دسته‌بندی‌ها</option>
                  {categoryNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={productStatusFilter}
                  onChange={(e) => setProductStatusFilter(e.target.value as 'all' | 'published' | 'draft')}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                >
                  <option value="all">همه وضعیت‌ها</option>
                  <option value="published">منتشر شده</option>
                  <option value="draft">پیش‌نویس</option>
                </select>
                <select
                  value={productStockFilter}
                  onChange={(e) => setProductStockFilter(e.target.value as 'all' | 'low' | 'out')}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  aria-label="فیلتر موجودی محصولات"
                >
                  <option value="all">همه موجودی‌ها</option>
                  <option value="low">موجودی کم (۵ یا کمتر)</option>
                  <option value="out">ناموجود</option>
                </select>
                <div className="relative w-52">
                  <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="جستجو در نام، برند یا فروشگاه..."
                    className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportProductsCsv(products)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  خروجی اکسل
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void syncMissingDemoProducts()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5 text-[#C81E3A]" />
                  همگام‌سازی ۷ فروشگاه و ۶۰ محصول دمو
                </button>
                {(selectedProductStoreId !== 'all' || selectedProductCategory !== 'all' || productStatusFilter !== 'all' || productStockFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProductStoreId('all');
                      setSelectedProductCategory('all');
                      setProductStatusFilter('all');
                      setProductStockFilter('all');
                    }}
                    className="text-xs text-[#C81E3A] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    پاک کردن فیلترها
                  </button>
                )}
              </div>
            </div>

            {/* Bulk Actions Executive Bar */}
            {selectedBulkIds.length > 0 && (
              <div className="bg-neutral-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-lg">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <span>{formatNumberFa(selectedBulkIds.length)} محصول انتخاب شده</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBulkIds([]);
                      setConfirmBulkDelete(false);
                    }}
                    className="text-neutral-300 hover:text-white underline cursor-pointer font-normal"
                  >
                    لغو انتخاب
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runBulkProductAction('publish')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    انتشار
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runBulkProductAction('draft')}
                    className="px-2.5 py-1.5 rounded-lg bg-neutral-700 hover:bg-neutral-600 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    پیش‌نویس
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runBulkProductAction('feature')}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    منتخب کردن
                  </button>
                  <div className="inline-flex items-center gap-1 bg-neutral-800 rounded-lg p-1">
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={bulkPercent}
                      onChange={(e) => setBulkPercent(e.target.value)}
                      className="w-12 px-1.5 py-0.5 text-xs bg-neutral-900 rounded text-center tabular-nums"
                      aria-label="درصد تغییر قیمت"
                    />
                    <span className="text-[11px] text-neutral-300">٪</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runBulkProductAction('price_down')}
                      className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-[11px] font-semibold cursor-pointer"
                    >
                      تخفیف
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runBulkProductAction('price_up')}
                      className="px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-600 text-[11px] font-semibold cursor-pointer"
                    >
                      افزایش
                    </button>
                  </div>
                  <div className="inline-flex items-center gap-1 bg-neutral-800 rounded-lg p-1">
                    <select
                      value={bulkCategory}
                      onChange={(e) => setBulkCategory(e.target.value)}
                      className="px-2 py-0.5 text-[11px] bg-neutral-900 rounded text-white"
                    >
                      <option value="">تغییر دسته...</option>
                      {categoryNames.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || !bulkCategory}
                      onClick={() => void runBulkProductAction('category')}
                      className="px-2 py-0.5 rounded bg-neutral-600 hover:bg-neutral-500 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                    >
                      اعمال
                    </button>
                  </div>
                  {confirmBulkDelete ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runBulkProductAction('delete')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold cursor-pointer"
                    >
                      تایید حذف نهایی
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmBulkDelete(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-700/80 hover:bg-rose-600 text-xs font-semibold cursor-pointer"
                    >
                      حذف گروهی
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="py-3 px-4 font-medium w-10">
                      <input
                        type="checkbox"
                        aria-label="انتخاب همه محصولات"
                        checked={products.length > 0 && selectedBulkIds.length === products.length}
                        onChange={(e) =>
                          setSelectedBulkIds(e.target.checked ? products.map((item) => item.id) : [])
                        }
                      />
                    </th>
                    <th className="py-3 px-4 font-medium">محصول</th>
                    <th className="py-3 px-4 font-medium">فروشگاه</th>
                    <th className="py-3 px-4 font-medium">قیمت و موجودی</th>
                    <th className="py-3 px-4 font-medium">وضعیت</th>
                    <th className="py-3 px-4 font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {(() => {
                    const filteredAdminProducts = products.filter((p) => {
                      if (selectedProductStoreId !== 'all' && p.storeId !== selectedProductStoreId) return false;
                      if (selectedProductCategory !== 'all' && p.category !== selectedProductCategory) return false;
                      if (productStatusFilter !== 'all' && p.status !== productStatusFilter) return false;
                      if (productStockFilter === 'low' && (p.stock > 5 || p.stock <= 0)) return false;
                      if (productStockFilter === 'out' && p.stock > 0) return false;
                      const q = productSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        p.title.toLowerCase().includes(q) ||
                        p.storeName.toLowerCase().includes(q) ||
                        p.category.toLowerCase().includes(q) ||
                        (p.brand || '').toLowerCase().includes(q)
                      );
                    });
                    if (filteredAdminProducts.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-xs text-neutral-500">
                            {products.length === 0
                              ? 'هنوز محصولی در پایگاه داده ثبت نشده است. از دکمه «افزودن محصولات دمو» یا فرم بالا شروع کنید.'
                              : 'محصولی مطابق فیلتر فروشگاه، دسته‌بندی، وضعیت انتشار یا موجودی یافت نشد.'}
                          </td>
                        </tr>
                      );
                    }
                    return filteredAdminProducts.map((p) => {
                    const effAvail = AVAILABILITY_LABELS[getEffectiveAvailability(p)];
                    const isChecked = selectedBulkIds.includes(p.id);
                    return (
                    <tr key={p.id} className={isChecked ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''}>
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          aria-label={`انتخاب ${p.title}`}
                          checked={isChecked}
                          onChange={(e) =>
                            setSelectedBulkIds((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                            )
                          }
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <SafeImage
                            src={p.imageUrl}
                            alt={p.title}
                            className="w-10 h-10 rounded-lg object-cover bg-neutral-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="font-medium line-clamp-1 max-w-xs block">{p.title}</span>
                            <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] text-neutral-500">
                              <span className={`rounded border px-1.5 py-0.2 font-bold ${effAvail.className}`}>
                                {effAvail.short}
                              </span>
                              {p.colors?.length ? <span>{formatNumberFa(p.colors.length)} رنگ</span> : null}
                              {p.sizes?.length ? <span>· {formatNumberFa(p.sizes.length)} سایز</span> : null}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-500">
                        <span className="block font-medium text-neutral-700 dark:text-neutral-300">{p.storeName}</span>
                        <span className="text-[10px]">{p.category}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap space-y-1">
                        <span className="block tabular-nums font-medium">{formatToman(p.price)}</span>
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
                          <button
                            type="button"
                            disabled={busy || p.stock <= 0}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await updateDoc(doc(db, 'products', p.id), {
                                  stock: Math.max(0, p.stock - 1),
                                  updatedAt: serverTimestamp(),
                                });
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر موجودی ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="w-5 h-5 rounded border border-neutral-300 dark:border-neutral-700 flex items-center justify-center hover:border-[#C81E3A] disabled:opacity-40 cursor-pointer"
                            aria-label="کاهش موجودی"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="tabular-nums min-w-[20px] text-center">{formatNumberFa(p.stock)}</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await updateDoc(doc(db, 'products', p.id), {
                                  stock: p.stock + 1,
                                  updatedAt: serverTimestamp(),
                                });
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر موجودی ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="w-5 h-5 rounded border border-neutral-300 dark:border-neutral-700 flex items-center justify-center hover:border-[#C81E3A] disabled:opacity-40 cursor-pointer"
                            aria-label="افزایش موجودی"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="flex flex-col items-start gap-1">
                          <button
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await updateDoc(doc(db, 'products', p.id), {
                                  status: p.status === 'published' ? 'draft' : 'published',
                                  updatedAt: serverTimestamp(),
                                });
                                showFeedback(
                                  `وضعیت «${p.title}» به ${p.status === 'published' ? 'پیش‌نویس' : 'منتشر شده'} تغییر یافت.`,
                                  'success'
                                );
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر وضعیت محصول ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className={`cursor-pointer font-medium disabled:opacity-50 ${
                              p.status === 'published'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {p.status === 'published' ? 'منتشر شده' : 'پیش‌نویس'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await updateDoc(doc(db, 'products', p.id), {
                                  featured: !p.featured,
                                  updatedAt: serverTimestamp(),
                                });
                                showFeedback(
                                  p.featured
                                    ? `«${p.title}» از محصولات ویژه خارج شد.`
                                    : `«${p.title}» به عنوان محصول ویژه علامت خورد.`,
                                  'success'
                                );
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر وضعیت ویژه ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className={`inline-flex items-center gap-1 text-[11px] cursor-pointer disabled:opacity-50 ${
                              p.featured ? 'text-amber-600 font-semibold' : 'text-neutral-400 hover:text-amber-600'
                            }`}
                          >
                            <Star className={`w-3 h-3 ${p.featured ? 'fill-amber-500 text-amber-500' : ''}`} />
                            {p.featured ? 'ویژه' : 'عادی'}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {confirmDeleteProductId === p.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await deleteDoc(doc(db, 'products', p.id));
                                  if (editingProductId === p.id) resetProductForm();
                                  setConfirmDeleteProductId(null);
                                  showFeedback(`محصول «${p.title}» حذف شد.`, 'success');
                                  onRefresh();
                                } catch (err) {
                                  showFeedback(formatAdminError(err, 'حذف محصول ناموفق بود'), 'error');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProductId(null)}
                              className="px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[10px] cursor-pointer"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => {
                                setEditingProductId(p.id);
                                setPTitle(p.title);
                                setPBrand(p.brand || '');
                                setPStoreId(p.storeId);
                                setPCategory(p.category);
                                setPPrice(String(p.price));
                                setPCompareAtPrice(p.compareAtPrice ? String(p.compareAtPrice) : '');
                                setPStock(String(p.stock));
                                setPImageUrl(p.imageUrl);
                                setPGalleryUrls(p.galleryUrls || []);
                                setPColors(p.colors || []);
                                setPSizes(p.sizes || []);
                                setPSpecs(p.specs || []);
                                setPAvailabilityLabel(p.availabilityLabel || (p.stock > 0 ? 'in_stock' : 'out_of_stock'));
                                setPCustomLabels(p.customLabels || []);
                                setPDesc(p.description);
                                setPSeoTitle(p.seoTitle || '');
                                setPSeoDescription(p.seoDescription || '');
                                setPSeoKeywords(p.seoKeywords || '');
                                setPStatus(p.status === 'draft' ? 'draft' : 'published');
                                setPFeatured(Boolean(p.featured));
                                contentTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }}
                              className="p-1 text-neutral-500 hover:text-[#C81E3A] cursor-pointer"
                              aria-label="ویرایش محصول"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => setConfirmDeleteProductId(p.id)}
                              className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                              aria-label="حذف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'campaigns' && (
          <AdminCampaignsTab
            campaigns={cms.campaigns || []}
            products={products}
            stores={stores}
            categories={resolveCategories(cms)}
            promoTickerEnabled={cms.promoTickerEnabled !== false}
            promoTickerText={cms.promoTickerText || ''}
            busy={busy}
            onChange={(campaigns: PromotionCampaign[]) => setCms((prev) => ({ ...prev, campaigns }))}
            onChangeTicker={(patch) => setCms((prev) => ({ ...prev, ...patch }))}
            onSave={() => void saveBrandingSettings()}
          />
        )}

        {/* 5. ALL ORDERS (WITH DEDICATED PER-STORE FILTER & BREAKDOWN) */}
        {tab === 'orders' && (() => {
          const filteredAdminOrders = orders.filter((o) => {
            if (selectedOrderStoreId !== 'all' && !o.storeIds.includes(selectedOrderStoreId)) return false;
            if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
            const q = orderSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              o.trackingCode.toLowerCase().includes(q) ||
              o.customerName.toLowerCase().includes(q) ||
              o.customerPhone.toLowerCase().includes(q)
            );
          }).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          const orderCounts = {
            pending: orders.filter((order) => order.status === 'pending').length,
            processing: orders.filter((order) => order.status === 'processing').length,
            shipped: orders.filter((order) => order.status === 'shipped').length,
            delivered: orders.filter((order) => order.status === 'delivered').length,
            cancelled: orders.filter((order) => order.status === 'cancelled').length,
          };
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 no-print">
                {([
                  { id: 'pending', label: 'در انتظار تایید', value: orderCounts.pending, tone: 'text-amber-600' },
                  { id: 'processing', label: 'در حال آماده‌سازی', value: orderCounts.processing, tone: 'text-blue-600' },
                  { id: 'shipped', label: 'ارسال‌شده', value: orderCounts.shipped, tone: 'text-indigo-600' },
                  { id: 'delivered', label: 'تحویل‌شده', value: orderCounts.delivered, tone: 'text-emerald-600' },
                  { id: 'cancelled', label: 'لغوشده', value: orderCounts.cancelled, tone: 'text-rose-600' },
                ] as const).map((item) => (
                  <button key={item.id} type="button" onClick={() => setOrderStatusFilter(orderStatusFilter === item.id ? 'all' : item.id)} className={`rounded-xl border p-3 text-right transition-colors ${orderStatusFilter === item.id ? 'border-[#C81E3A] bg-[#C81E3A]/5' : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#12151B]'}`}>
                    <span className="block text-[10px] text-neutral-500">{item.label}</span>
                    <strong className={`mt-1 block text-lg tabular-nums ${item.tone}`}>{formatNumberFa(item.value)}</strong>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={selectedOrderStoreId}
                    onChange={(e) => setSelectedOrderStoreId(e.target.value)}
                    className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="all">همه فروشگاه‌ها ({formatNumberFa(orders.length)})</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({formatNumberFa(orders.filter((o) => o.storeIds.includes(s.id)).length)})
                      </option>
                    ))}
                  </select>
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value as 'all' | Order['status'])}
                    className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="all">همه وضعیت‌ها</option>
                    <option value="pending">در انتظار تایید</option>
                    <option value="processing">آماده‌سازی</option>
                    <option value="shipped">ارسال شده</option>
                    <option value="delivered">تحویل شده</option>
                    <option value="cancelled">لغو شده</option>
                  </select>
                  <div className="relative w-56">
                    <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="کد پیگیری، خریدار یا موبایل..."
                      className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                </div>
                {selectedOrderStoreId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedOrderStoreId('all')}
                    className="text-xs text-[#C81E3A] hover:underline cursor-pointer"
                  >
                    نمایش سفارش‌های همه فروشگاه‌ها
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {filteredAdminOrders.map((o) => {
                  const relevantItems =
                    selectedOrderStoreId === 'all'
                      ? o.items
                      : o.items.filter((it) => it.storeId === selectedOrderStoreId);
                  const relevantTotal = relevantItems.reduce((s, it) => s + it.price * it.quantity, 0);
                  const isExpanded = expandedOrderId === o.id;
                  return (
                    <div
                      key={o.id}
                      className={`bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-3 ${
                        isExpanded ? 'print-only-slip' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tabular font-bold text-neutral-900 dark:text-white">
                              {o.trackingCode}
                            </span>
                            <span className="text-neutral-400">·</span>
                            <span className="font-semibold">{o.customerName}</span>
                            <span className="text-neutral-500 font-mono-tabular" dir="ltr">
                              {o.customerPhone}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-500">
                            {selectedOrderStoreId === 'all' ? 'مبلغ کل سفارش: ' : 'سهم فروشگاه انتخاب‌شده: '}
                            <strong className="text-neutral-900 dark:text-white tabular-nums">
                              {formatToman(selectedOrderStoreId === 'all' ? o.totalAmount : relevantTotal)}
                            </strong>
                            {' · '}
                            {formatNumberFa(relevantItems.reduce((s, it) => s + it.quantity, 0))} قلم کالا
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 no-print">
                          <select
                            value={o.paymentStatus}
                            disabled={busy}
                            onChange={async (e) => {
                              setBusy(true);
                              try {
                                await updateDoc(doc(db, 'orders', o.id), {
                                  paymentStatus: e.target.value,
                                  updatedAt: serverTimestamp(),
                                });
                                showFeedback(`وضعیت پرداخت سفارش ${o.trackingCode} بروزرسانی شد.`, 'success');
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر وضعیت پرداخت ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          >
                            <option value="pending">پرداخت: در انتظار</option>
                            <option value="paid">پرداخت‌شده</option>
                            <option value="failed">ناموفق</option>
                          </select>
                          <select
                            value={o.status}
                            disabled={busy}
                            onChange={async (e) => {
                              setBusy(true);
                              try {
                                const nextStatus = e.target.value as Order['status'];
                                await updateDoc(doc(db, 'orders', o.id), {
                                  status: nextStatus,
                                  updatedAt: serverTimestamp(),
                                });
                                if (nextStatus === 'shipped' && integrationConfig.smsOrderShipped && o.customerPhone) {
                                  void sendOrderSms(
                                    { siteSettings, integrationConfig },
                                    o.customerPhone,
                                    `سفارش شما با کد پیگیری ${o.trackingCode} ارسال شد. ${siteSettings.siteName || 'بازارآرا'}`
                                  );
                                }
                                showFeedback(`وضعیت ارسال سفارش ${o.trackingCode} بروزرسانی شد.`, 'success');
                                onRefresh();
                              } catch (err) {
                                showFeedback(formatAdminError(err, 'تغییر وضعیت سفارش ناموفق بود'), 'error');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className={`text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 ${ORDER_STATUS_LABELS[o.status]?.color || ''}`}
                          >
                            <option value="pending">در انتظار تایید</option>
                            <option value="processing">آماده‌سازی</option>
                            <option value="shipped">ارسال شده</option>
                            <option value="delivered">تحویل شده</option>
                            <option value="cancelled">لغو شده</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                            className="text-xs px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                          >
                            {isExpanded ? 'بستن جزئیات' : 'اقلام و آدرس'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedOrderId(o.id);
                              setTimeout(() => window.print(), 120);
                            }}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            چاپ
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-3 space-y-3">
                          <div className="space-y-2">
                            {relevantItems.map((it, idx) => (
                              <div key={`${it.productId}-${idx}`} className="flex items-center justify-between gap-3 text-xs">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <SafeImage
                                    src={it.imageUrl}
                                    alt={it.title}
                                    className="w-9 h-9 rounded-lg object-cover bg-neutral-100 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium line-clamp-1">{it.title}</p>
                                    <p className="text-[11px] text-neutral-500">
                                      فروشگاه: {it.storeName} · تعداد: {formatNumberFa(it.quantity)}
                                      {it.selectedColor ? ` · رنگ: ${it.selectedColor}` : ''}
                                      {it.selectedSize ? ` · سایز: ${it.selectedSize}` : ''}
                                    </p>
                                  </div>
                                </div>
                                <span className="tabular-nums font-medium shrink-0">
                                  {formatToman(it.price * it.quantity)}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-900/60 rounded-xl p-3">
                            <p>
                              <strong>آدرس ارسال:</strong> {o.shippingAddress}
                            </p>
                            <p>
                              <strong>کد پستی:</strong>{' '}
                              <span className="font-mono-tabular">{o.postalCode || 'ثبت نشده'}</span>
                              {' · '}
                              <strong>روش پرداخت:</strong> {o.paymentMethod === 'cod' ? 'پرداخت در محل' : 'درگاه بانکی'}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredAdminOrders.length === 0 && (
                  <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl py-12 text-center text-xs text-neutral-500">
                    سفارشی مطابق فیلتر انتخابی یافت نشد.
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* 6. DYNAMIC BRANDING, IMAGES, BANNERS, FAVICON, OPENGRAPH & ENAMAD */}
        {tab === 'branding' && (
          <form onSubmit={saveBrandingSettings} className="space-y-6">
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold">هویت بصری، تصاویر، بنرها و فاوآیکن</h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    تمام تغییرات این بخش پس از ذخیره، بلافاصله روی صفحه اصلی فروشگاه و پیش‌نمایش لینک سایت اعمال می‌شوند.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void generateSiteSeoWithAi()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-[#C81E3A]" />
                  بهینه‌سازی سئو با هوش مصنوعی
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">نام سایت / برند</label>
                  <input
                    required
                    value={cms.siteName}
                    onChange={(e) => setCms({ ...cms, siteName: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">رنگ مکمل (Liquid Glass Gradient)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={cms.secondaryColor || '#2563EB'}
                      onChange={(e) => setCms({ ...cms, secondaryColor: e.target.value })}
                      className="w-11 h-10 rounded cursor-pointer border border-neutral-300 dark:border-neutral-700"
                    />
                    <input
                      dir="ltr"
                      value={cms.secondaryColor || '#2563EB'}
                      onChange={(e) => setCms({ ...cms, secondaryColor: e.target.value })}
                      className="flex-1 px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cms.glassEffectEnabled !== false}
                      onChange={(e) => setCms({ ...cms, glassEffectEnabled: e.target.checked })}
                      className="w-4 h-4 accent-[#C81E3A]"
                    />
                    فعال‌سازی افکت شیشه‌ای مدرن (Liquid Glass)
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">رنگ اصلی برند</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={cms.primaryColor || '#C81E3A'}
                      onChange={(e) => setCms({ ...cms, primaryColor: e.target.value })}
                      className="w-11 h-10 rounded cursor-pointer border border-neutral-300 dark:border-neutral-700"
                    />
                    <input
                      dir="ltr"
                      value={cms.primaryColor || '#C81E3A'}
                      onChange={(e) => setCms({ ...cms, primaryColor: e.target.value })}
                      className="flex-1 px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">لینک تلگرام (اختیاری)</label>
                  <input
                    dir="ltr"
                    value={cms.socialTelegram || ''}
                    onChange={(e) => setCms({ ...cms, socialTelegram: e.target.value })}
                    placeholder="https://t.me/..."
                    className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">لینک اینستاگرام (اختیاری)</label>
                  <input
                    dir="ltr"
                    value={cms.socialInstagram || ''}
                    onChange={(e) => setCms({ ...cms, socialInstagram: e.target.value })}
                    placeholder="https://instagram.com/..."
                    className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">تیتر اصلی بنر صفحه اول</label>
                  <input
                    value={cms.heroTitle || ''}
                    onChange={(e) => setCms({ ...cms, heroTitle: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">توضیح بنر اصلی</label>
                  <textarea
                    rows={2}
                    value={cms.heroSubtitle || ''}
                    onChange={(e) => setCms({ ...cms, heroSubtitle: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <ImageUploadField
                    label="تصویر بنر اصلی صفحه اول"
                    value={cms.heroBannerUrl || ''}
                    onChange={(url) => setCms({ ...cms, heroBannerUrl: url })}
                    preset="banner"
                    previewAspect="wide"
                  />
                </div>
                <div>
                  <ImageUploadField
                    label="آیکن فاوآیکن (تب مرورگر و موبایل)"
                    value={cms.faviconUrl || ''}
                    onChange={(url) => setCms({ ...cms, faviconUrl: url })}
                    preset="favicon"
                    previewAspect="logo"
                  />
                </div>
                <div>
                  <ImageUploadField
                    label="تصویر لوگوی سفارشی (اختیاری)"
                    value={cms.logoUrl || ''}
                    onChange={(url) => setCms({ ...cms, logoUrl: url })}
                    preset="logo"
                    previewAspect="logo"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">متن دکمه بنر اصلی</label>
                  <input
                    value={cms.heroCtaText || ''}
                    onChange={(e) => setCms({ ...cms, heroCtaText: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>
              </div>
            </div>

            {/* SEO & Link Preview Card */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#C81E3A]" />
                سئو گوگل و پیش‌نمایش لینک در شبکه‌های اجتماعی (OpenGraph)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">عنوان سئو (Title)</label>
                    <input
                      value={cms.seoTitle || ''}
                      onChange={(e) => setCms({ ...cms, seoTitle: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">توضیحات متا (Meta Description)</label>
                    <textarea
                      rows={2}
                      value={cms.seoDescription || ''}
                      onChange={(e) => setCms({ ...cms, seoDescription: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">کلمات کلیدی صفحه اصلی (Keywords)</label>
                    <input
                      value={cms.seoKeywords || ''}
                      maxLength={240}
                      onChange={(e) => setCms({ ...cms, seoKeywords: e.target.value })}
                      placeholder="خرید آنلاین، بازار چندفروشندگی، ..."
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">آدرس اصلی سایت (Canonical URL)</label>
                    <input
                      dir="ltr"
                      value={cms.canonicalUrl || ''}
                      onChange={(e) => setCms({ ...cms, canonicalUrl: e.target.value })}
                      placeholder="https://yourdomain.ir"
                      maxLength={300}
                      className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">کد تایید مالکیت Google Search Console</label>
                    <input dir="ltr" value={cms.googleSiteVerification || ''} onChange={(e) => setCms({ ...cms, googleSiteVerification: e.target.value.trim() })} placeholder="شناسه meta verification از Search Console" maxLength={200} className="w-full px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900" />
                    <p className="mt-1 text-[10px] leading-5 text-neutral-500">فقط مقدار content را وارد کنید؛ پس از ذخیره، تگ تأیید در HTML صفحه اصلی قرار می‌گیرد. سپس مالکیت را در Search Console تأیید کنید.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">عنوان پیش‌نمایش لینک (OG Title)</label>
                    <input
                      value={cms.ogTitle || ''}
                      onChange={(e) => setCms({ ...cms, ogTitle: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">توضیح پیش‌نمایش لینک (OG Description)</label>
                    <textarea
                      rows={2}
                      value={cms.ogDescription || ''}
                      onChange={(e) => setCms({ ...cms, ogDescription: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                  </div>
                  <ImageUploadField
                    label="تصویر پیش‌نمایش لینک سایت (OG Image — ابعاد ۱۲۰۰×۶۳۰)"
                    value={cms.ogImageUrl || ''}
                    onChange={(url) => setCms({ ...cms, ogImageUrl: url })}
                    preset="og"
                    previewAspect="wide"
                    hint="برای بهترین نمایش در تلگرام، واتساپ و ایتا، یک تصویر افقی ۱۲۰۰×۶۳۰ بارگذاری کنید یا لینک مستقیم HTTPS وارد نمایید."
                  />
                  {(cms.ogImageUrl || '').startsWith('data:') && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-3 py-2 leading-5">
                      توجه: ربات‌های تلگرام و واتساپ معمولاً تصاویر با لینک مستقیم HTTPS را سریع‌تر و مطمئن‌تر نمایش می‌دهند؛ برای پیش‌فرض سایت فایل <span dir="ltr" className="font-mono-tabular">/og-preview.jpg</span> همیشه فعال است.
                    </p>
                  )}
                </div>

                {/* Live Preview */}
                <div className="space-y-4">
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden bg-neutral-50 dark:bg-neutral-900">
                    <div className="aspect-[1200/630] w-full bg-neutral-200 dark:bg-neutral-800">
                      <SafeImage
                        src={cms.ogImageUrl || '/og-preview.jpg'}
                        alt="پیش‌نمایش تصویر لینک"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-1">
                      <p className="text-[11px] text-neutral-500 font-mono-tabular" dir="ltr">
                        {cms.canonicalUrl || window.location.host}
                      </p>
                      <p className="text-sm font-bold text-neutral-900 dark:text-white line-clamp-1">
                        {cms.ogTitle || cms.seoTitle || cms.siteName}
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2">
                        {cms.ogDescription || cms.seoDescription}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-500 leading-5">
                    پیش‌نمایش زنده نحوه نمایش لینک سایت شما هنگام اشتراک‌گذاری در تلگرام، واتساپ، ایتا، اینستاگرام و نتایج گوگل.
                  </p>
                </div>
              </div>
            </div>

            {/* Per-Section & Per-Category SEO Manager */}
            <AdminSeoManager
              settings={cms}
              integrationConfig={integ}
              onChange={setCms}
              onFeedback={showFeedback}
            />

            {/* Enamad, Samandehi & Footer */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-6">
              <div>
                <h3 className="text-base font-bold">اینماد، نشان ملی (ساماندهی) و اطلاعات تماس</h3>
                <p className="text-xs text-neutral-500 mt-1">
                  می‌توانید کد، لینک استعلام و تصویر رسمی اینماد و نشان ملی را مستقیم وارد کنید یا کد HTML دریافتی از سامانه را در کادر استخراج ایمن قرار دهید.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Enamad dedicated card */}
                <div className="border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/15 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-blue-900 dark:text-blue-300">نماد اعتماد الکترونیکی (اینماد)</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cms.enamadEnabled !== false}
                        onChange={(e) => setCms({ ...cms, enamadEnabled: e.target.checked })}
                      />
                      فعال در فوتر
                    </label>
                  </div>
                  <input
                    value={cms.enamadCode || ''}
                    onChange={(e) => setCms({ ...cms, enamadCode: e.target.value })}
                    placeholder="کد تایید یا شناسه اینماد"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <input
                    dir="ltr"
                    value={cms.enamadVerifyUrl || ''}
                    onChange={(e) => setCms({ ...cms, enamadVerifyUrl: e.target.value })}
                    placeholder="https://trustseal.enamad.ir/?id=...&Code=..."
                    className="w-full px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <ImageUploadField
                    label="تصویر/لوگوی رسمی اینماد"
                    value={cms.enamadLogoUrl || ''}
                    onChange={(url) => setCms({ ...cms, enamadLogoUrl: url })}
                    preset="logo"
                    previewAspect="logo"
                    compact
                  />
                  <div className="space-y-1.5">
                    <textarea
                      dir="ltr"
                      rows={2}
                      value={enamadSnippet}
                      onChange={(e) => setEnamadSnippet(e.target.value)}
                      placeholder="اختیاری: کد HTML رسمی دریافتی از اینماد را اینجا پیست کنید تا لینک و لوگو ایمن استخراج شوند..."
                      className="w-full px-3 py-2 text-[11px] text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseTrustSealEmbed(enamadSnippet);
                        if (!parsed.verifyUrl && !parsed.logoUrl && !parsed.code) {
                          showFeedback('لینک یا تصویر معتبر HTTPS داخل کد اینماد پیدا نشد.', 'error');
                          return;
                        }
                        setCms({
                          ...cms,
                          enamadVerifyUrl: parsed.verifyUrl || cms.enamadVerifyUrl || '',
                          enamadLogoUrl: parsed.logoUrl || cms.enamadLogoUrl || '',
                          enamadCode: parsed.code || cms.enamadCode || '',
                        });
                        setEnamadSnippet('');
                        showFeedback('لینک، لوگو و کد اینماد به‌صورت ایمن استخراج و جایگذاری شد. برای ثبت نهایی ذخیره را بزنید.', 'success');
                      }}
                      className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-blue-700 text-white hover:bg-blue-800 cursor-pointer"
                    >
                      استخراج ایمن لینک و کد اینماد
                    </button>
                  </div>
                </div>

                {/* Samandehi dedicated card */}
                <div className="border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-emerald-900 dark:text-emerald-300">نشان ملی ثبت (ساماندهی)</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cms.samandehiEnabled !== false}
                        onChange={(e) => setCms({ ...cms, samandehiEnabled: e.target.checked })}
                      />
                      فعال در فوتر
                    </label>
                  </div>
                  <input
                    value={cms.samandehiCode || ''}
                    onChange={(e) => setCms({ ...cms, samandehiCode: e.target.value })}
                    placeholder="کد یا متن نشان ملی ساماندهی"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <input
                    dir="ltr"
                    value={cms.samandehiVerifyUrl || ''}
                    onChange={(e) => setCms({ ...cms, samandehiVerifyUrl: e.target.value })}
                    placeholder="https://logo.samandehi.ir/Verify.aspx?id=..."
                    className="w-full px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <ImageUploadField
                    label="تصویر/لوگوی رسمی نشان ملی"
                    value={cms.samandehiLogoUrl || ''}
                    onChange={(url) => setCms({ ...cms, samandehiLogoUrl: url })}
                    preset="logo"
                    previewAspect="logo"
                    compact
                  />
                  <div className="space-y-1.5">
                    <textarea
                      dir="ltr"
                      rows={2}
                      value={samandehiSnippet}
                      onChange={(e) => setSamandehiSnippet(e.target.value)}
                      placeholder="اختیاری: کد HTML رسمی دریافتی از ساماندهی را اینجا پیست کنید تا لینک و لوگو ایمن استخراج شوند..."
                      className="w-full px-3 py-2 text-[11px] text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseTrustSealEmbed(samandehiSnippet);
                        if (!parsed.verifyUrl && !parsed.logoUrl && !parsed.code) {
                          showFeedback('لینک یا تصویر معتبر HTTPS داخل کد نشان ملی پیدا نشد.', 'error');
                          return;
                        }
                        setCms({
                          ...cms,
                          samandehiVerifyUrl: parsed.verifyUrl || cms.samandehiVerifyUrl || '',
                          samandehiLogoUrl: parsed.logoUrl || cms.samandehiLogoUrl || '',
                          samandehiCode: parsed.code || cms.samandehiCode || '',
                        });
                        setSamandehiSnippet('');
                        showFeedback('لینک، لوگو و کد نشان ملی به‌صورت ایمن استخراج و جایگذاری شد. برای ثبت نهایی ذخیره را بزنید.', 'success');
                      }}
                      className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      استخراج ایمن لینک و کد نشان ملی
                    </button>
                  </div>
                </div>
              </div>

              {/* Golden-on-Black Footer Signature Control + Live Preview */}
              <div className="rounded-2xl border border-amber-500/40 bg-[#08080A] p-5 space-y-4 text-white">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-amber-300">امضای طلایی اختصاصی پایین سایت (پس‌زمینه مشکی)</h4>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      متن و لینک کلیک‌پذیر امضای پایین سایت را مستقیماً از اینجا مدیریت کنید.
                    </p>
                  </div>
                  <div dir="ltr" className="alpha-signature-badge inline-flex items-center justify-center rounded-full px-6 py-2">
                    <span className="alpha-signature-text text-xs md:text-sm font-semibold tracking-wide select-none">
                      {(cms.footerSignatureText || '').trim() || '𝑫𝒆𝒔𝒊𝒈𝒏𝒆𝒅 & 𝑫𝒆𝒗𝒆𝒍𝒐𝒑𝒆𝒅 𝒃𝒚 𝑨𝒍𝒑𝒉𝒂'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    dir="ltr"
                    value={cms.footerSignatureText || ''}
                    onChange={(e) => setCms({ ...cms, footerSignatureText: e.target.value })}
                    placeholder="𝑫𝒆𝒔𝒊𝒈𝒏𝒆𝒅 & 𝑫𝒆𝒗𝒆𝒍𝒐𝒑𝒆𝒅 𝒃𝒚 𝑨𝒍𝒑𝒉𝒂"
                    maxLength={120}
                    className="px-3.5 py-2 text-xs text-left rounded-lg border border-neutral-700 bg-neutral-900 text-amber-200 placeholder:text-neutral-500"
                  />
                  <input
                    dir="ltr"
                    value={cms.footerSignatureUrl || ''}
                    onChange={(e) => setCms({ ...cms, footerSignatureUrl: e.target.value })}
                    placeholder="https://your-portfolio.example (لینک اختیاری امضا)"
                    maxLength={300}
                    className="px-3.5 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-700 bg-neutral-900 text-white placeholder:text-neutral-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  dir="ltr"
                  value={cms.contactPhone || ''}
                  onChange={(e) => setCms({ ...cms, contactPhone: e.target.value })}
                  placeholder="تلفن پشتیبانی"
                  className="px-3.5 py-2 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  dir="ltr"
                  value={cms.contactEmail || ''}
                  onChange={(e) => setCms({ ...cms, contactEmail: e.target.value })}
                  placeholder="ایمیل پشتیبانی"
                  className="px-3.5 py-2 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.catalogTitle || ''}
                  onChange={(e) => setCms({ ...cms, catalogTitle: e.target.value })}
                  placeholder="تیتر بخش محصولات صفحه اصلی"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.secondaryBannerTitle || ''}
                  onChange={(e) => setCms({ ...cms, secondaryBannerTitle: e.target.value })}
                  placeholder="تیتر بنر دوم (فروشنده شوید)"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.secondaryBannerCtaText || ''}
                  onChange={(e) => setCms({ ...cms, secondaryBannerCtaText: e.target.value })}
                  placeholder="متن دکمه بنر دوم"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <div className="sm:col-span-2">
                  <ImageUploadField
                    label="تصویر بنر دوم (فروشنده شوید)"
                    value={cms.secondaryBannerUrl || ''}
                    onChange={(url) => setCms({ ...cms, secondaryBannerUrl: url })}
                    preset="banner"
                    previewAspect="wide"
                  />
                </div>
                <input
                  value={cms.navProductsLabel || ''}
                  onChange={(e) => setCms({ ...cms, navProductsLabel: e.target.value })}
                  placeholder="عنوان منوی محصولات"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.navStoresLabel || ''}
                  onChange={(e) => setCms({ ...cms, navStoresLabel: e.target.value })}
                  placeholder="عنوان منوی فروشگاه‌ها"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.navSellLabel || ''}
                  onChange={(e) => setCms({ ...cms, navSellLabel: e.target.value })}
                  placeholder="عنوان منوی فروشنده شوید"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  value={cms.navAiLabel || ''}
                  onChange={(e) => setCms({ ...cms, navAiLabel: e.target.value })}
                  placeholder="عنوان منوی دستیار هوشمند"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <input
                  type="number"
                  min={0}
                  value={cms.freeShippingThreshold ?? 1500000}
                  onChange={(e) => setCms({ ...cms, freeShippingThreshold: Number(e.target.value) })}
                  placeholder="حداقل خرید ارسال رایگان (تومان)"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                />
                <input
                  value={cms.footerCopyright || ''}
                  onChange={(e) => setCms({ ...cms, footerCopyright: e.target.value })}
                  placeholder="متن کپی‌رایت فوتر"
                  className="px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
              <textarea
                rows={2}
                value={cms.footerAbout || ''}
                onChange={(e) => setCms({ ...cms, footerAbout: e.target.value })}
                placeholder="متن درباره ما در فوتر"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
              <textarea
                rows={2}
                value={cms.secondaryBannerSubtitle || ''}
                onChange={(e) => setCms({ ...cms, secondaryBannerSubtitle: e.target.value })}
                placeholder="توضیح بنر دوم (همکاری فروشندگان)"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-6 py-3 rounded-lg bg-[#C81E3A] text-white text-sm font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'در حال ذخیره...' : 'ذخیره همه تغییرات ظاهر و سئو'}
              </button>
            </div>
          </form>
        )}

        {/* 6b. MODULES ON/OFF */}
        {tab === 'modules' && (
          <AdminModulesTab
            cms={cms}
            setCms={setCms}
            integ={integ}
            setInteg={setInteg}
            storesCount={stores.length}
            busy={busy}
            saveStatus={modulesSaveStatus}
            onSaveAll={() => void saveModulesSettings()}
            onApplyCommissionAll={(rate) => void applyCommissionToAllStores(rate)}
          />
        )}

        {/* 6c. AI GOVERNANCE & MULTI-PROVIDER API */}
        {tab === 'ai' && (
          <AdminAiControlTab
            cms={cms}
            setCms={setCms}
            integ={integ}
            setInteg={setInteg}
            envStatus={envStatus}
            busy={busy}
            onSaveAll={() => void saveModulesSettings()}
            onTestProvider={() => void testActiveAiProvider()}
          />
        )}

        {/* 1b. ACCOUNTING & FINANCIAL REPORTS */}
        {tab === 'accounting' && (
          <AdminAccountingTab
            stores={stores}
            orders={orders}
            settlements={settlements}
            currentUserUid={currentUserUid}
            onRefresh={onRefresh}
            setFeedback={showFeedback}
          />
        )}

        {/* 6d. SECURITY, PASSWORDS & PORTAL URLS */}
        {tab === 'security' && (
          <AdminSecurityTab
            cms={cms}
            setCms={setCms}
            admins={admins}
            currentUserEmail={currentUserEmail}
            busy={busy}
            onSaveAll={() => void saveModulesSettings()}
            setFeedback={showFeedback}
          />
        )}

        {/* 8. INDEPENDENT BACKEND, DATABASE SYNC & HOSTING */}
        {tab === 'hosting' && (
          <AdminBackendSyncTab
            siteSettings={cms}
            stores={stores}
            products={products}
            orders={orders}
            applications={applications}
            vendorInvites={vendorInvites}
            vendorHandles={vendorHandles}
            settlements={settlements}
            admins={admins}
          />
        )}

        {/* 7. INTEGRATIONS: PAYMENT, SMS, TELEGRAM BOT */}
        {tab === 'integrations' && (
          <form onSubmit={saveIntegrationConfig} className="space-y-6">
            {/* Live server secret readiness overview (booleans only) */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-3">وضعیت اتصال کلیدهای امن سرور (Settings &gt; Secrets)</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {[
                  { label: 'هوش مصنوعی (Gemini)', ok: envStatus?.gemini, envName: 'GEMINI_API_KEY' },
                  { label: 'ربات تلگرام', ok: envStatus?.telegram, envName: 'TELEGRAM_BOT_TOKEN' },
                  { label: 'درگاه زرین‌پال', ok: envStatus?.zarinpal, envName: 'ZARINPAL_MERCHANT_ID' },
                  { label: 'پیامک کاوه‌نگار', ok: envStatus?.kavenegar, envName: 'KAVENEGAR_API_KEY' },
                ].map((item) => (
                  <div
                    key={item.envName}
                    className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 space-y-1"
                  >
                    <p className="font-semibold text-neutral-900 dark:text-white">{item.label}</p>
                    <p className="font-mono-tabular text-[11px] text-neutral-500" dir="ltr">
                      {item.envName}
                    </p>
                    <p className={item.ok ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                      {item.ok ? 'متصل روی سرور' : 'منتظر افزودن در Secrets'}
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-neutral-500 mt-3 leading-5">
                برای حفظ امنیت کامل، کلیدهای محرمانه API در مرورگر یا دیتابیس عمومی ذخیره نمی‌شوند و فقط از طریق متغیرهای محیطی سرور در بخش Settings &gt; Secrets خوانده می‌شوند.
              </p>
            </div>

            {/* Payment */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-bold">درگاه پرداخت آنلاین</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <select
                    value="zarinpal"
                    onChange={() => setInteg({ ...integ, paymentProvider: 'zarinpal' })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="zarinpal">زرین‌پال (ZarinPal)</option>
                  </select>
                  <p className="text-[11px] text-neutral-500 leading-5">
                    در حال حاضر فقط درگاه زرین‌پال روی سرور فعال است. کلید امن آن ZARINPAL_MERCHANT_ID است.
                  </p>
                </div>
                <input
                  dir="ltr"
                  value={integ.paymentCallbackUrl || ''}
                  onChange={(e) => setInteg({ ...integ, paymentCallbackUrl: e.target.value })}
                  placeholder="آدرس بازگشت (Callback URL)"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
              </div>
              <div className="flex flex-wrap gap-6 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(integ.paymentSandbox)}
                    onChange={(e) => setInteg({ ...integ, paymentSandbox: e.target.checked })}
                  />
                  حالت آزمایشی (Sandbox)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={integ.codEnabled !== false}
                    onChange={(e) => setInteg({ ...integ, codEnabled: e.target.checked })}
                  />
                  فعال‌سازی پرداخت در محل
                </label>
              </div>
            </div>

            {/* SMS */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-bold flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#C81E3A]" /> سرویس پیامکی
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <select
                    value="kavenegar"
                    onChange={() => setInteg({ ...integ, smsProvider: 'kavenegar' })}
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="kavenegar">کاوه‌نگار</option>
                  </select>
                  <p className="text-[11px] text-neutral-500 leading-5">
                    در حال حاضر فقط سرویس کاوه‌نگار روی سرور فعال است. کلید امن آن KAVENEGAR_API_KEY است.
                  </p>
                </div>
                <input
                  dir="ltr"
                  value={integ.smsSenderLine || ''}
                  onChange={(e) => setInteg({ ...integ, smsSenderLine: e.target.value })}
                  placeholder="شماره خط ارسال (1000...)"
                  className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    value={testSmsPhone}
                    onChange={(e) => setTestSmsPhone(e.target.value)}
                    placeholder="شماره تست"
                    className="flex-1 min-w-0 px-3 py-2 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void testSmsSend()}
                    className="px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs shrink-0 hover:border-[#C81E3A] cursor-pointer"
                  >
                    تست
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-6 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(integ.smsOrderConfirmation)}
                    onChange={(e) => setInteg({ ...integ, smsOrderConfirmation: e.target.checked })}
                  />
                  ارسال پیامک ثبت سفارش
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(integ.smsOrderShipped)}
                    onChange={(e) => setInteg({ ...integ, smsOrderShipped: e.target.checked })}
                  />
                  ارسال پیامک هنگام ارسال بسته
                </label>
              </div>
            </div>

            {/* Telegram Bot */}
            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Send className="w-4 h-4 text-[#C81E3A]" /> ربات تلگرام مدیریت
              </h3>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  dir="ltr"
                  value={integ.telegramAdminChatId || ''}
                  onChange={(e) => setInteg({ ...integ, telegramAdminChatId: e.target.value })}
                  placeholder="Telegram Admin Chat ID (مثال: 123456789 یا @channel)"
                  className="flex-1 px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void testTelegramBot()}
                  className="px-4 py-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                >
                  ارسال پیام تست تلگرام
                </button>
              </div>
              <div className="flex flex-wrap gap-6 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(integ.telegramNotifyNewOrder)}
                    onChange={(e) => setInteg({ ...integ, telegramNotifyNewOrder: e.target.checked })}
                  />
                  اطلاع‌رسانی سفارش جدید
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(integ.telegramNotifyNewVendor)}
                    onChange={(e) => setInteg({ ...integ, telegramNotifyNewVendor: e.target.checked })}
                  />
                  اطلاع‌رسانی درخواست فروشنده جدید
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-6 py-3 rounded-lg bg-[#C81E3A] text-white text-sm font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'در حال ذخیره...' : 'ذخیره تنظیمات اتصال'}
            </button>
          </form>
        )}
      </div>

      <AdminCommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        navItems={navItems}
        stores={stores}
        products={products}
        onNavigate={(nextTab, q) => {
          setTab(nextTab as AdminTab);
          if (q) setProductSearch(q);
        }}
      />
    </div>
  );
}
