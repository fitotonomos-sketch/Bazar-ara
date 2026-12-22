import type { Product } from '../types';

const ARABIC_CHAR_MAP: Record<string, string> = {
  '\u064a': '\u06cc', // ي -> ی
  '\u0649': '\u06cc', // ى -> ی
  '\u0643': '\u06a9', // ك -> ک
  '\u0629': '\u0647', // ة -> ه
  '\u06c0': '\u0647', // ۀ -> ه
  '\u0624': '\u0648', // ؤ -> و
  '\u0626': '\u06cc', // ئ -> ی
  '\u0623': '\u0627', // أ -> ا
  '\u0625': '\u0627', // إ -> ا
  '\u0622': '\u0627', // آ -> ا
  '\u0671': '\u0627', // ٱ -> ا
  '\u06f0': '0', '\u06f1': '1', '\u06f2': '2', '\u06f3': '3', '\u06f4': '4',
  '\u06f5': '5', '\u06f6': '6', '\u06f7': '7', '\u06f8': '8', '\u06f9': '9',
  '\u0660': '0', '\u0661': '1', '\u0662': '2', '\u0663': '3', '\u0664': '4',
  '\u0665': '5', '\u0666': '6', '\u0667': '7', '\u0668': '8', '\u0669': '9',
};

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const ZWNJ_RE = /[\u200c\u200d\u200e\u200f]+/g;
const PUNCT_RE = /[^\p{L}\p{N}\s]+/gu;

/**
 * Normalizes Persian, Arabic, and Latin text for accurate marketplace search.
 * Converts Arabic letter variants (ي/ك/ة/أ/إ/آ), Persian/Arabic digits, ZWNJ, and diacritics.
 */
export function normalizeSearchText(raw: string | undefined | null): string {
  if (!raw) return '';
  let out = '';
  const lower = String(raw).toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i];
    out += ARABIC_CHAR_MAP[ch] ?? ch;
  }
  return out
    .replace(DIACRITICS_RE, '')
    .replace(ZWNJ_RE, ' ')
    .replace(PUNCT_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchQuery(rawQuery: string): string[] {
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) return [];
  return Array.from(new Set(normalized.split(' ').filter((t) => t.length > 0))).slice(0, 8);
}

/**
 * Bounded Damerau-Levenshtein check: returns true if a and b differ by at most 1 edit.
 */
export function isWithinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;
  if (lenA < 4 || lenB < 4) return false;

  if (lenA === lenB) {
    let diffs = 0;
    let firstDiff = -1;
    let secondDiff = -1;
    for (let i = 0; i < lenA; i += 1) {
      if (a[i] !== b[i]) {
        diffs += 1;
        if (diffs === 1) firstDiff = i;
        else if (diffs === 2) secondDiff = i;
        else return false;
      }
    }
    if (diffs === 1) return true;
    return (
      diffs === 2 &&
      secondDiff === firstDiff + 1 &&
      a[firstDiff] === b[secondDiff] &&
      a[secondDiff] === b[firstDiff]
    );
  }

  const longer = lenA > lenB ? a : b;
  const shorter = lenA > lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < longer.length && j < shorter.length) {
    if (longer[i] === shorter[j]) {
      i += 1;
      j += 1;
    } else if (!skipped) {
      skipped = true;
      i += 1;
    } else {
      return false;
    }
  }
  return true;
}

export interface SearchScoreResult {
  matched: boolean;
  score: number;
}

function tokenMatchesField(token: string, normalizedField: string, fieldTokens: string[]): number {
  if (!normalizedField) return 0;
  if (normalizedField.includes(token)) {
    if (fieldTokens.includes(token)) return 1.0;
    return 0.78;
  }
  if (token.length >= 4) {
    for (const ft of fieldTokens) {
      if (isWithinOneEdit(token, ft)) return 0.55;
    }
  }
  return 0;
}

export function scoreProductMatch(product: Product, queryTokens: string[]): SearchScoreResult {
  if (queryTokens.length === 0) return { matched: true, score: 0 };

  const titleNorm = normalizeSearchText(product.title);
  const brandNorm = normalizeSearchText(product.brand);
  const categoryNorm = normalizeSearchText(product.category);
  const storeNorm = normalizeSearchText(product.storeName);
  const descNorm = normalizeSearchText(product.description);
  const specsNorm = normalizeSearchText(
    (product.specs || []).map((s) => `${s.title} ${s.value}`).join(' ')
  );
  const skuNorm = normalizeSearchText(product.id);

  const titleWords = titleNorm ? titleNorm.split(' ') : [];
  const brandWords = brandNorm ? brandNorm.split(' ') : [];
  const categoryWords = categoryNorm ? categoryNorm.split(' ') : [];
  const storeWords = storeNorm ? storeNorm.split(' ') : [];
  const descWords = descNorm ? descNorm.split(' ') : [];
  const specsWords = specsNorm ? specsNorm.split(' ') : [];

  let totalScore = 0;
  for (const token of queryTokens) {
    const titleHit = tokenMatchesField(token, titleNorm, titleWords) * 10;
    const brandHit = tokenMatchesField(token, brandNorm, brandWords) * 6;
    const catHit = tokenMatchesField(token, categoryNorm, categoryWords) * 5;
    const storeHit = tokenMatchesField(token, storeNorm, storeWords) * 4;
    const specsHit = tokenMatchesField(token, specsNorm, specsWords) * 3;
    const descHit = tokenMatchesField(token, descNorm, descWords) * 2;
    const skuHit = skuNorm && skuNorm.includes(token) ? 7 : 0;

    const best = Math.max(titleHit, brandHit, catHit, storeHit, specsHit, descHit, skuHit);
    if (best <= 0) return { matched: false, score: 0 };
    totalScore += best;
  }

  // Slight boost for featured and high-rated in-stock items during relevance sort
  if (product.featured) totalScore += 1.2;
  if (product.stock > 0) totalScore += 0.6;
  totalScore += Math.min(1, (product.rating || 0) / 10);

  return { matched: true, score: totalScore };
}

export function searchProducts(products: Product[], rawQuery: string): Product[] {
  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return products;
  const scored: { product: Product; score: number }[] = [];
  for (const product of products) {
    const res = scoreProductMatch(product, tokens);
    if (res.matched) {
      scored.push({ product, score: res.score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.product);
}
