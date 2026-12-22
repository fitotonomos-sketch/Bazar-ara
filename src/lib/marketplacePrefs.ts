import type { Product, PromotionCampaign } from '../types';
import { getProductPricing } from './promotions';

export const WISHLIST_STORAGE_KEY = 'bazarara_wishlist_v1';
export const RECENT_STORAGE_KEY = 'bazarara_recent_v1';
export const CATALOG_VIEW_STORAGE_KEY = 'bazarara_catalog_view_v1';

export function parseIdList(raw: string | null | undefined, max = 60): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= max) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function loadIdList(key: string, max = 60): string[] {
  if (typeof window === 'undefined') return [];
  try {
    return parseIdList(window.localStorage.getItem(key), max);
  } catch {
    return [];
  }
}

export function saveIdList(key: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

export function toggleIdInList(ids: string[], id: string, max = 60): string[] {
  const trimmed = id.trim();
  if (!trimmed) return ids;
  if (ids.includes(trimmed)) {
    return ids.filter((item) => item !== trimmed);
  }
  return [trimmed, ...ids].slice(0, max);
}

export function pushRecentId(ids: string[], id: string, max = 10): string[] {
  const trimmed = id.trim();
  if (!trimmed) return ids;
  return [trimmed, ...ids.filter((item) => item !== trimmed)].slice(0, max);
}

export function extractUniqueBrands(products: Product[]): string[] {
  const seen = new Set<string>();
  for (const p of products) {
    const brand = (p.brand || '').trim();
    if (brand) seen.add(brand);
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b, 'fa'));
}

export interface StoreOffer {
  product: Product;
  finalPrice: number;
  originalPrice: number;
  discountPercent: number;
  matchType: 'same_brand' | 'same_category';
}

/**
 * Finds real alternative offers from other stores in the loaded catalog.
 * Prefers same-brand alternatives in the same category, then same-category alternatives.
 */
export function findRelatedStoreOffers(
  current: Product,
  allProducts: Product[],
  campaigns: PromotionCampaign[] = [],
  max = 4
): StoreOffer[] {
  const currentBrand = (current.brand || '').trim().toLowerCase();
  const candidates: StoreOffer[] = [];

  for (const p of allProducts) {
    if (p.id === current.id || p.storeId === current.storeId) continue;
    if (p.status !== 'published') continue;
    if (p.category !== current.category) continue;

    const pBrand = (p.brand || '').trim().toLowerCase();
    const isSameBrand = Boolean(currentBrand && pBrand && currentBrand === pBrand);
    const pricing = getProductPricing(p, campaigns);
    candidates.push({
      product: p,
      finalPrice: pricing.finalPrice,
      originalPrice: pricing.originalPrice,
      discountPercent: pricing.discountPercent,
      matchType: isSameBrand ? 'same_brand' : 'same_category',
    });
  }

  candidates.sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === 'same_brand' ? -1 : 1;
    }
    const priceDiff = a.finalPrice - b.finalPrice;
    if (priceDiff !== 0) return priceDiff;
    return (b.product.rating || 0) - (a.product.rating || 0);
  });

  return candidates.slice(0, max);
}
