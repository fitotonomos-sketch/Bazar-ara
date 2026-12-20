import type { Product, SiteSettings, Store } from '../types';

const CACHE_KEY = 'bazarara_swr_v1';
const MAX_CACHE_AGE_MS = 1000 * 60 * 60 * 24; // 24h SWR window

interface CachedStorefront {
  savedAt: number;
  siteSettings?: SiteSettings;
  stores?: Store[];
  products?: Product[];
}

function stripHeavyDataUrls<T>(input: T): T {
  // Keep small SVGs/icons, drop huge inline base64 blobs from localStorage cache to avoid quota errors
  return JSON.parse(
    JSON.stringify(input, (_key, val) => {
      if (typeof val === 'string' && val.startsWith('data:image/') && val.length > 60_000) {
        return '';
      }
      return val;
    })
  ) as T;
}

export function readStorefrontCache(): CachedStorefront | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedStorefront;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > MAX_CACHE_AGE_MS) {
      window.localStorage.removeItem(CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeStorefrontCache(partial: Omit<CachedStorefront, 'savedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = readStorefrontCache() || { savedAt: Date.now() };
    const next: CachedStorefront = {
      savedAt: Date.now(),
      siteSettings: partial.siteSettings ?? prev.siteSettings,
      stores: partial.stores ?? prev.stores,
      products: partial.products ?? prev.products,
    };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(stripHeavyDataUrls(next)));
  } catch {
    // Gracefully ignore storage quota / privacy mode errors
  }
}

export function clearStorefrontCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    // ignore
  }
}
