export function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object') {
    const obj = value as { seconds?: number; nanoseconds?: number; toMillis?: () => number; toDate?: () => Date };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate().getTime();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1_000_000);
    }
  }
  return 0;
}

export function formatToman(amount: number): string {
  return `${new Intl.NumberFormat('fa-IR').format(Math.round(amount))} تومان`;
}

export function formatNumberFa(value: number): string {
  return new Intl.NumberFormat('fa-IR').format(value);
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function slugifyAscii(text: string, fallbackPrefix = 'item'): string {
  const cleaned = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned.length >= 2) return cleaned.slice(0, 80);
  return `${fallbackPrefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isSafeImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/src/') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
}

export function isValidRuleUrl(val: string): boolean {
  const v = val.trim();
  if (v === '') return true;
  if (v.startsWith('https://') || v.startsWith('http://') || v.startsWith('data:image/')) return true;
  return v.startsWith('/') && !v.startsWith('//');
}

export function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safely parses official Enamad / Samandehi HTML embed snippets using DOMParser
 * to extract strictly validated HTTP(S) anchor href, image src, and optional code id.
 * Never executes scripts or injects raw HTML.
 */
export function parseTrustSealEmbed(snippet: string): {
  verifyUrl?: string;
  logoUrl?: string;
  code?: string;
} {
  const raw = snippet.trim();
  if (!raw) return {};

  // Plain URL pasted directly
  if (isSafeHttpUrl(raw) && !raw.includes('<')) {
    return { verifyUrl: raw };
  }

  let verifyUrl = '';
  let logoUrl = '';
  let code = '';

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(raw, 'text/html');
    const anchor = doc.querySelector('a[href]');
    const img = doc.querySelector('img[src]');

    const rawHref = anchor?.getAttribute('href')?.trim() || '';
    if (isSafeHttpUrl(rawHref)) {
      verifyUrl = rawHref;
    }

    const rawSrc = img?.getAttribute('src')?.trim() || '';
    if (isSafeHttpUrl(rawSrc) || (rawSrc.startsWith('/') && !rawSrc.startsWith('//'))) {
      logoUrl = rawSrc;
    }

    const imgId = img?.getAttribute('id')?.trim() || img?.getAttribute('code')?.trim() || '';
    const codeMatch = raw.match(/code=([a-zA-Z0-9_\-]+)/i);
    code = imgId || (codeMatch ? codeMatch[1] : '');
  } catch {
    return {};
  }

  return {
    verifyUrl: verifyUrl || undefined,
    logoUrl: logoUrl || undefined,
    code: code ? code.slice(0, 120) : undefined,
  };
}

export function getDiscountPercent(price: number, compareAtPrice?: number): number {
  if (!compareAtPrice || compareAtPrice <= price) return 0;
  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}

export function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export const ORDER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: 'در انتظار تایید', color: 'text-amber-700 dark:text-amber-400' },
  processing: { label: 'در حال آماده‌سازی', color: 'text-blue-700 dark:text-blue-400' },
  shipped: { label: 'ارسال شده', color: 'text-indigo-700 dark:text-indigo-400' },
  delivered: { label: 'تحویل داده شده', color: 'text-emerald-700 dark:text-emerald-400' },
  cancelled: { label: 'لغو شده', color: 'text-rose-700 dark:text-rose-400' },
};

export const AVAILABILITY_LABELS: Record<
  'in_stock' | 'out_of_stock' | 'coming_soon' | 'preorder',
  { label: string; short: string; className: string; orderable: boolean }
> = {
  in_stock: {
    label: 'موجود در انبار',
    short: 'موجود',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    orderable: true,
  },
  preorder: {
    label: 'پیش‌فروش',
    short: 'پیش‌فروش',
    className: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    orderable: true,
  },
  coming_soon: {
    label: 'به‌زودی عرضه می‌شود',
    short: 'به‌زودی',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    orderable: false,
  },
  out_of_stock: {
    label: 'ناموجود',
    short: 'ناموجود',
    className: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
    orderable: false,
  },
};

export function getEffectiveAvailability(product: {
  stock: number;
  availabilityLabel?: 'in_stock' | 'out_of_stock' | 'coming_soon' | 'preorder';
}): 'in_stock' | 'out_of_stock' | 'coming_soon' | 'preorder' {
  if (product.availabilityLabel === 'out_of_stock') return 'out_of_stock';
  if (product.availabilityLabel === 'coming_soon') return 'coming_soon';
  if (product.availabilityLabel === 'preorder') return product.stock > 0 ? 'preorder' : 'out_of_stock';
  return product.stock > 0 ? 'in_stock' : 'out_of_stock';
}

export function isProductOrderable(product: {
  stock: number;
  availabilityLabel?: 'in_stock' | 'out_of_stock' | 'coming_soon' | 'preorder';
}): boolean {
  const status = getEffectiveAvailability(product);
  return AVAILABILITY_LABELS[status].orderable && product.stock > 0;
}

export function getCartItemKey(item: {
  product: { id: string };
  selectedColor?: string;
  selectedSize?: string;
}): string {
  return `${item.product.id}__${item.selectedColor || ''}__${item.selectedSize || ''}`;
}

export const STORE_CATEGORIES = [
  'کالای دیجیتال',
  'لپ‌تاپ و کامپیوتر',
  'صوتی و هدفون',
  'ساعت و گجت پوشیدنی',
  'خانه و آشپزخانه',
  'مد و اکسسوری',
];

export const CATEGORY_ICON_KEYS = [
  'smartphone',
  'laptop',
  'headphones',
  'watch',
  'coffee',
  'bag',
  'camera',
  'speaker',
  'keyboard',
  'sparkles',
  'tag',
  'home',
] as const;

export const DEFAULT_SITE_CATEGORIES = [
  {
    id: 'cat-digital',
    name: 'کالای دیجیتال',
    description: 'پرچم‌داران، دوربین و گجت‌های اصلی',
    iconKey: 'smartphone',
  },
  {
    id: 'cat-laptop',
    name: 'لپ‌تاپ و کامپیوتر',
    description: 'مهندسی، اداری و لوازم جانبی',
    iconKey: 'laptop',
  },
  {
    id: 'cat-audio',
    name: 'صوتی و هدفون',
    description: 'هدفون، ایرپاد و اسپیکر',
    iconKey: 'headphones',
  },
  {
    id: 'cat-watch',
    name: 'ساعت و گجت پوشیدنی',
    description: 'ساعت هوشمند و مچ‌بند',
    iconKey: 'watch',
  },
  {
    id: 'cat-home',
    name: 'خانه و آشپزخانه',
    description: 'لوازم مدرن منزل و قهوه',
    iconKey: 'coffee',
  },
  {
    id: 'cat-fashion',
    name: 'مد و اکسسوری',
    description: 'کیف چرم، کفش و استایل روزمره',
    iconKey: 'bag',
  },
];

export function resolveCategories(settings?: {
  categories?: { id: string; name: string; description?: string; iconKey?: string }[];
}): { id: string; name: string; description?: string; iconKey?: string }[] {
  const list = settings?.categories;
  if (Array.isArray(list) && list.length > 0) {
    const cleaned = list
      .filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0)
      .map((c, idx) => ({
        id: (c.id || `cat-${idx}`).trim(),
        name: c.name.trim(),
        description: c.description?.trim() || '',
        iconKey: c.iconKey?.trim() || 'tag',
      }));
    if (cleaned.length > 0) return cleaned;
  }
  return DEFAULT_SITE_CATEGORIES;
}

export function resolveCategoryNames(settings?: {
  categories?: { id: string; name: string; description?: string; iconKey?: string }[];
}): string[] {
  return resolveCategories(settings).map((c) => c.name);
}

