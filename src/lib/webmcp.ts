import type { Product, SiteSettings, Store } from '../types';
import { MARKETPLACE_FAQS } from '../data/faq';
import { resolveCategoryNames } from './format';
import { getProductPricing } from './promotions';
import { searchProducts } from './search';

export interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

interface ModelContextLike {
  registerTool?: (tool: WebMcpToolDefinition) => void | (() => void);
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: { tools: WebMcpToolDefinition[] }) => void;
}

export interface WebMcpContextData {
  products: Product[];
  stores: Store[];
  siteSettings: SiteSettings;
}

function toPublicProductSummary(product: Product, settings: SiteSettings) {
  const pricing = getProductPricing(product, settings.campaigns || []);
  return {
    id: product.id,
    title: product.title,
    brand: product.brand || undefined,
    category: product.category,
    storeName: product.storeName,
    priceToman: pricing.finalPrice,
    originalPriceToman: pricing.originalPrice,
    discountPercent: pricing.discountPercent,
    inStock: product.stock > 0 && product.availabilityLabel !== 'out_of_stock',
    rating: product.rating,
    url: `/?product=${encodeURIComponent(product.id)}`,
  };
}

/**
 * Builds read-only, public-only WebMCP tool definitions for Agentic Browsing.
 * Strictly excludes any admin, vendor, or private customer/order operations.
 */
export function buildPublicWebMcpTools(getData: () => WebMcpContextData): WebMcpToolDefinition[] {
  return [
    {
      name: 'search_products',
      description: 'Search published products in BazarAra by Persian/English keywords, optional category, and optional maximum price in Toman.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keywords in Persian or English.' },
          category: { type: 'string', description: 'Optional category name filter.' },
          maxPriceToman: { type: 'number', description: 'Optional maximum price in Toman.' },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Maximum results (default 10).' },
        },
      },
      execute: async (args) => {
        const { products, siteSettings } = getData();
        const published = products.filter((p) => p.status === 'published');
        const category = typeof args.category === 'string' ? args.category.trim() : '';
        const maxPrice = typeof args.maxPriceToman === 'number' && Number.isFinite(args.maxPriceToman)
          ? args.maxPriceToman
          : null;
        const limit = Math.min(20, Math.max(1, Number(args.limit) || 10));
        const query = typeof args.query === 'string' ? args.query.trim() : '';

        let results = query ? searchProducts(published, query) : published;
        if (category && category !== 'همه') {
          results = results.filter((p) => p.category === category);
        }
        if (maxPrice !== null && maxPrice > 0) {
          results = results.filter((p) => getProductPricing(p, siteSettings.campaigns || []).finalPrice <= maxPrice);
        }
        return {
          totalMatches: results.length,
          products: results.slice(0, limit).map((p) => toPublicProductSummary(p, siteSettings)),
        };
      },
    },
    {
      name: 'get_product_details',
      description: 'Fetch public details, pricing, stock availability, colors, sizes, and specifications for a single published product by ID.',
      inputSchema: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'The product identifier.' },
        },
        required: ['productId'],
      },
      execute: async (args) => {
        const { products, siteSettings } = getData();
        const productId = typeof args.productId === 'string' ? args.productId.trim() : '';
        const product = products.find((p) => p.status === 'published' && p.id === productId);
        if (!product) {
          return { found: false, error: 'Product not found in published catalog.' };
        }
        return {
          found: true,
          product: {
            ...toPublicProductSummary(product, siteSettings),
            description: product.description,
            colors: (product.colors || []).map((c) => c.name),
            sizes: product.sizes || [],
            specs: product.specs || [],
          },
        };
      },
    },
    {
      name: 'list_stores',
      description: 'List active verified seller stores on BazarAra with city, category, and rating.',
      inputSchema: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'Optional city filter.' },
        },
      },
      execute: async (args) => {
        const { stores } = getData();
        const city = typeof args.city === 'string' ? args.city.trim() : '';
        const active = stores
          .filter((s) => s.status === 'active')
          .filter((s) => !city || (s.city || '').includes(city))
          .map((s) => ({
            id: s.id,
            name: s.name,
            city: s.city,
            category: s.category,
            rating: s.rating,
            description: s.description,
          }));
        return { count: active.length, stores: active };
      },
    },
    {
      name: 'list_categories',
      description: 'List public product categories and published product counts per category.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const { products, siteSettings } = getData();
        const names = resolveCategoryNames(siteSettings);
        const counts = new Map<string, number>();
        for (const p of products) {
          if (p.status === 'published') counts.set(p.category, (counts.get(p.category) || 0) + 1);
        }
        return {
          categories: names.map((name) => ({
            name,
            productCount: counts.get(name) || 0,
            url: `/?category=${encodeURIComponent(name)}`,
          })),
        };
      },
    },
    {
      name: 'compare_products',
      description: 'Compare 2 to 4 published products side by side on price, availability, rating, and key specifications.',
      inputSchema: {
        type: 'object',
        properties: {
          productIds: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 4,
            description: 'Array of 2 to 4 product IDs to compare.',
          },
        },
        required: ['productIds'],
      },
      execute: async (args) => {
        const { products, siteSettings } = getData();
        const ids = Array.isArray(args.productIds)
          ? args.productIds.filter((id): id is string => typeof id === 'string').slice(0, 4)
          : [];
        const matched = ids
          .map((id) => products.find((p) => p.status === 'published' && p.id === id))
          .filter((p): p is Product => Boolean(p));
        return {
          count: matched.length,
          comparison: matched.map((p) => ({
            ...toPublicProductSummary(p, siteSettings),
            specs: p.specs || [],
          })),
        };
      },
    },
    {
      name: 'get_shipping_policy',
      description: 'Return current public shipping policy, free shipping threshold in Toman, and return/warranty overview.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const { siteSettings } = getData();
        return {
          siteName: siteSettings.siteName || 'بازارآرا',
          freeShippingThresholdToman: siteSettings.freeShippingThreshold ?? 1500000,
          coverage: 'سراسر ایران (areaServed: IR)',
          paymentEnabled: siteSettings.paymentEnabled !== false,
          returnsPolicy: 'امکان بررسی و بازگشت کالا بر اساس شرایط اصالت و سلامت فیزیکی مطابق قوانین فروشگاه.',
        };
      },
    },
    {
      name: 'get_public_faq',
      description: 'Return frequently asked public questions and answers about shopping, shipping, and selling on BazarAra.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        return {
          faqs: MARKETPLACE_FAQS.map((item) => ({
            question: item.question,
            answer: item.answer,
          })),
        };
      },
    },
  ];
}

export function registerPublicWebMcp(getData: () => WebMcpContextData): () => void {
  if (typeof navigator === 'undefined') return () => {};
  const modelContext = (navigator as unknown as { modelContext?: ModelContextLike }).modelContext;
  if (!modelContext) return () => {};

  const tools = buildPublicWebMcpTools(getData);
  const cleanups: Array<() => void> = [];

  try {
    if (typeof modelContext.provideContext === 'function') {
      modelContext.provideContext({ tools });
      return () => {};
    }
    if (typeof modelContext.registerTool === 'function') {
      for (const tool of tools) {
        const res = modelContext.registerTool(tool);
        if (typeof res === 'function') cleanups.push(res);
      }
      return () => {
        for (const fn of cleanups) {
          try {
            fn();
          } catch {
            // ignore cleanup errors
          }
        }
        if (typeof modelContext.unregisterTool === 'function') {
          for (const tool of tools) {
            try {
              modelContext.unregisterTool(tool.name);
            } catch {
              // ignore cleanup errors
            }
          }
        }
      };
    }
  } catch {
    // WebMCP is progressive enhancement; never break rendering
  }
  return () => {};
}
