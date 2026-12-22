import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowLeft, Clock, Eye, ShoppingBag, Star } from 'lucide-react';
import {
  formatNumberFa,
  formatToman,
  getDiscountPercent,
  isProductOrderable,
  isSafeHttpUrl,
} from '../lib/format';
import { getProductPricing } from '../lib/promotions';
import { resolveCampaignTheme } from '../lib/campaignThemes';
import { useRevealOnScroll } from '../lib/useRevealOnScroll';
import type { CustomSection, CustomSectionTheme, Product, PromotionCampaign } from '../types';
import { SafeImage } from './SafeImage';

interface CustomSectionsRendererProps {
  sections?: CustomSection[];
  products: Product[];
  campaigns?: PromotionCampaign[];
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onFilterCategory: (category: string) => void;
  onOpenStores: () => void;
}

const THEME_STYLES: Record<
  CustomSectionTheme,
  {
    wrapper: string;
    isDark: boolean;
    kicker: string;
    title: string;
    subtitle: string;
    ctaBtn: string;
    card: string;
    cardTitle: string;
    cardMeta: string;
    cardPrice: string;
    timerBox: string;
  }
> = {
  obsidian: {
    wrapper: 'luxury-obsidian-surface text-white',
    isDark: true,
    kicker: 'text-[#F3D078]',
    title: 'text-white',
    subtitle: 'text-neutral-300',
    ctaBtn:
      'bg-gradient-to-l from-[#D4AF37] to-[#F3D078] text-neutral-950 hover:opacity-95 shadow-lg shadow-black/30',
    card: 'bg-white/[0.06] border border-white/10 hover:border-[#D4AF37]/55 hover:bg-white/[0.09] backdrop-blur-md',
    cardTitle: 'text-white',
    cardMeta: 'text-neutral-300',
    cardPrice: 'text-[#F3D078]',
    timerBox: 'bg-white/10 border border-white/15 text-white',
  },
  crimson: {
    wrapper:
      'bg-gradient-to-br from-[#6D0D20] via-[#9E1630] to-[#3B0813] text-white border border-rose-400/20 shadow-2xl shadow-rose-950/25',
    isDark: true,
    kicker: 'text-rose-200',
    title: 'text-white',
    subtitle: 'text-rose-100/90',
    ctaBtn: 'bg-white text-[#8C1129] hover:bg-rose-50',
    card: 'bg-white/[0.1] border border-white/15 hover:border-rose-200/50 hover:bg-white/[0.15] backdrop-blur-md',
    cardTitle: 'text-white',
    cardMeta: 'text-rose-100/80',
    cardPrice: 'text-white',
    timerBox: 'bg-black/25 border border-white/15 text-white',
  },
  emerald: {
    wrapper:
      'bg-gradient-to-br from-[#06382E] via-[#0A5344] to-[#05241E] text-white border border-emerald-400/20 shadow-2xl shadow-emerald-950/25',
    isDark: true,
    kicker: 'text-emerald-200',
    title: 'text-white',
    subtitle: 'text-emerald-100/90',
    ctaBtn: 'bg-white text-[#064236] hover:bg-emerald-50',
    card: 'bg-white/[0.08] border border-white/15 hover:border-emerald-300/50 hover:bg-white/[0.13] backdrop-blur-md',
    cardTitle: 'text-white',
    cardMeta: 'text-emerald-100/80',
    cardPrice: 'text-emerald-200',
    timerBox: 'bg-black/25 border border-white/15 text-white',
  },
  sapphire: {
    wrapper:
      'bg-gradient-to-br from-[#0D2149] via-[#133575] to-[#091632] text-white border border-blue-300/20 shadow-2xl shadow-blue-950/25',
    isDark: true,
    kicker: 'text-sky-200',
    title: 'text-white',
    subtitle: 'text-blue-100/90',
    ctaBtn: 'bg-white text-[#0E2859] hover:bg-blue-50',
    card: 'bg-white/[0.08] border border-white/15 hover:border-sky-300/50 hover:bg-white/[0.13] backdrop-blur-md',
    cardTitle: 'text-white',
    cardMeta: 'text-blue-100/80',
    cardPrice: 'text-sky-200',
    timerBox: 'bg-black/25 border border-white/15 text-white',
  },
  amber: {
    wrapper:
      'bg-gradient-to-br from-[#4D2E05] via-[#7A4B0C] to-[#2B1903] text-white border border-amber-300/25 shadow-2xl shadow-amber-950/25',
    isDark: true,
    kicker: 'text-amber-200',
    title: 'text-white',
    subtitle: 'text-amber-100/90',
    ctaBtn: 'bg-amber-200 text-amber-950 hover:bg-amber-100',
    card: 'bg-white/[0.08] border border-white/15 hover:border-amber-300/50 hover:bg-white/[0.13] backdrop-blur-md',
    cardTitle: 'text-white',
    cardMeta: 'text-amber-100/80',
    cardPrice: 'text-amber-200',
    timerBox: 'bg-black/25 border border-white/15 text-white',
  },
  glass: {
    wrapper:
      'glass-surface border border-white/80 dark:border-neutral-800/80 text-neutral-900 dark:text-white',
    isDark: false,
    kicker: 'text-[#C81E3A]',
    title: 'text-neutral-900 dark:text-white',
    subtitle: 'text-neutral-600 dark:text-neutral-300',
    ctaBtn: 'brand-btn text-white',
    card: 'bg-white/90 dark:bg-neutral-900/75 border border-neutral-200/80 dark:border-neutral-800 hover:border-[#C81E3A]/45',
    cardTitle: 'text-neutral-900 dark:text-white',
    cardMeta: 'text-neutral-500 dark:text-neutral-400',
    cardPrice: 'text-neutral-900 dark:text-white',
    timerBox:
      'bg-neutral-900/90 dark:bg-white/10 text-white border border-neutral-800 dark:border-white/15',
  },
};

function CountdownPill({ targetIso, boxClass }: { targetIso?: string; boxClass: string }) {
  const [now, setNow] = useState(() => Date.now());

  const targetMs = targetIso ? Date.parse(targetIso) : NaN;
  const valid = Number.isFinite(targetMs) && targetMs > now;

  useEffect(() => {
    if (!Number.isFinite(targetMs) || targetMs <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [targetMs]);

  if (!valid) return null;

  const diffSec = Math.max(0, Math.floor((targetMs - now) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  return (
    <div className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium ${boxClass}`}>
      <Clock className="w-3.5 h-3.5 shrink-0 opacity-85" />
      <span className="font-mono-tabular tracking-wide" dir="ltr">
        {days > 0 ? `${days}d ` : ''}
        {String(hours).padStart(2, '0')}:{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
      </span>
    </div>
  );
}

function selectSectionProducts(section: CustomSection, allProducts: Product[]): Product[] {
  const published = allProducts.filter((p) => p.status !== 'draft');
  if (section.filterMode === 'manual') {
    const ids = section.productIds || [];
    const byId = new Map(published.map((p) => [p.id, p]));
    const picked = ids.map((id) => byId.get(id)).filter(Boolean) as Product[];
    return picked.length > 0 ? picked.slice(0, 10) : published.slice(0, 10);
  }
  if (section.filterMode === 'category' && section.category) {
    return published.filter((p) => p.category === section.category).slice(0, 10);
  }
  if (section.filterMode === 'discount') {
    const min = section.minDiscount ?? 1;
    return published
      .filter((p) => getDiscountPercent(p.price, p.compareAtPrice) >= min)
      .sort(
        (a, b) =>
          getDiscountPercent(b.price, b.compareAtPrice) -
          getDiscountPercent(a.price, a.compareAtPrice)
      )
      .slice(0, 10);
  }
  if (section.filterMode === 'label' && section.labelKeyword?.trim()) {
    const kw = section.labelKeyword.trim().toLowerCase();
    return published
      .filter(
        (p) =>
          (p.customLabels || []).some((l) => l.toLowerCase().includes(kw)) ||
          p.title.toLowerCase().includes(kw) ||
          p.description.toLowerCase().includes(kw)
      )
      .slice(0, 10);
  }
  return [...published]
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.rating - a.rating)
    .slice(0, 10);
}

function CustomSectionCard({
  section,
  products,
  campaigns,
  onSelectProduct,
  onAddToCart,
  onFilterCategory,
  onOpenStores,
}: {
  section: CustomSection;
  products: Product[];
  campaigns: PromotionCampaign[];
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onFilterCategory: (category: string) => void;
  onOpenStores: () => void;
}) {
  const { ref, isVisible } = useRevealOnScroll<HTMLElement>({ rootMargin: '100px 0px', threshold: 0.05 });
  const theme = THEME_STYLES[section.theme] || THEME_STYLES.obsidian;
  const items = selectSectionProducts(section, products);
  if (items.length === 0) return null;

  const visibleItems = items.slice(0, 5);

  const handleCta = () => {
    if (section.ctaCategory) {
      onFilterCategory(section.ctaCategory);
      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (section.ctaUrl && isSafeHttpUrl(section.ctaUrl)) {
      window.location.assign(section.ctaUrl);
      return;
    }
    if (section.filterMode === 'category' && section.category) {
      onFilterCategory(section.category);
      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (section.id.includes('free-zone') || section.ctaText?.includes('فروشگاه')) {
      onOpenStores();
      return;
    }
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section
      ref={ref}
      aria-label={section.title}
      className={`max-w-7xl mx-auto px-4 md:px-6 content-auto section-reveal ${isVisible ? 'is-visible' : ''}`}
    >
      <div className={`rounded-3xl p-6 md:p-8 lg:p-10 space-y-7 overflow-hidden section-surface-hover ${theme.wrapper}`}>
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            {section.badge && (
              <p className={`text-xs font-semibold tracking-wide ${theme.kicker}`}>
                {section.badge}
                {section.filterMode === 'category' && section.category
                  ? ` · ${section.category}`
                  : ''}
              </p>
            )}
            <h2 className={`text-2xl md:text-3xl font-bold leading-snug text-balance ${theme.title}`}>
              {section.title}
            </h2>
            {section.subtitle && (
              <p className={`text-xs md:text-sm leading-7 ${theme.subtitle}`}>
                {section.subtitle}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <CountdownPill targetIso={section.countdownEnd} boxClass={theme.timerBox} />
            {section.ctaText && (
              <button
                type="button"
                onClick={handleCta}
                className={`group/cta inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 active:scale-[0.98] cursor-pointer whitespace-nowrap ${theme.ctaBtn}`}
              >
                <span>{section.ctaText}</span>
                <ArrowLeft className="w-4 h-4 transition-transform duration-200 group-hover/cta:-translate-x-1" />
              </button>
            )}
          </div>
        </div>

        {theme.isDark && <div className="luxury-gold-rule" aria-hidden="true" />}

        {/* Body layouts */}
        <div className="space-y-5">
          {section.layout === 'banner_grid' && section.bannerUrl && (
            <div className="group rounded-2xl overflow-hidden h-44 sm:h-56 md:h-64 w-full relative border border-white/15 hover-sheen">
              <SafeImage
                src={section.bannerUrl}
                alt={section.title}
                width={1200}
                height={320}
                sizes="(max-width: 1280px) 100vw, 1200px"
                className="w-full h-full object-cover card-image-zoom"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
            </div>
          )}

          <div
            className={`${
              section.layout === 'spotlight'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4'
                : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4'
            }`}
          >
            {visibleItems.map((product, idx) => {
              const pricing = getProductPricing(product, campaigns);
              const discount = pricing.discountPercent;
              const campaignTheme = pricing.campaign ? resolveCampaignTheme(pricing.campaign) : null;
              const orderable = isProductOrderable(product);
              const hasVariants = Boolean(
                (product.colors && product.colors.length > 0) ||
                  (product.sizes && product.sizes.length > 0)
              );
              const cardStyle: CSSProperties = {
                ['--stagger-delay' as string]: `${Math.min(idx, 9) * 45}ms`,
              };

              return (
                <article
                  key={product.id}
                  style={cardStyle}
                  className={`group section-card-reveal rounded-2xl overflow-hidden flex flex-col transition-[transform,border-color,background-color,box-shadow] duration-250 ease-out hover:-translate-y-1 hover:shadow-xl hover:shadow-black/20 active:translate-y-0 active:scale-[0.99] ${theme.card}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProduct(product)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-neutral-100/10 cursor-pointer hover-sheen"
                  >
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.title}
                      width={400}
                      height={300}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 33vw, 20vw"
                      className="w-full h-full object-cover card-image-zoom"
                    />
                    {discount > 0 && (
                      <span
                        style={campaignTheme?.badgeStyle}
                        className="absolute right-2.5 top-2.5 rounded-lg bg-[#C81E3A] text-white px-2 py-0.5 text-[11px] font-bold shadow tabular-nums transition-transform duration-200 group-hover:scale-105"
                      >
                        {formatNumberFa(discount)}٪-
                      </span>
                    )}
                  </button>

                  <div className="p-4 flex-1 flex flex-col gap-2">
                    <div className={`flex items-center justify-between text-[11px] ${theme.cardMeta}`}>
                      <span className="truncate">{product.storeName}</span>
                      <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                        {product.rating.toFixed(1)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className={`min-h-[28px] py-0.5 text-right text-sm font-bold leading-snug line-clamp-2 transition-opacity duration-200 hover:opacity-85 cursor-pointer ${theme.cardTitle}`}
                    >
                      {product.title}
                    </button>

                    <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                      <div>
                        {pricing.originalPrice > pricing.finalPrice && discount > 0 && (
                          <span className={`block text-[10px] line-through tabular-nums opacity-65 ${theme.cardMeta}`}>
                            {formatToman(pricing.originalPrice)}
                          </span>
                        )}
                        <span className={`text-sm font-bold tabular-nums ${theme.cardPrice}`}>
                          {formatToman(pricing.finalPrice)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product)}
                          aria-label={`جزئیات ${product.title}`}
                          className={`w-9 h-9 flex items-center justify-center rounded-xl border transition-all duration-200 active:scale-95 cursor-pointer ${
                            theme.isDark
                              ? 'border-white/20 text-white hover:bg-white/15'
                              : 'border-neutral-300 text-neutral-700 hover:border-[#C81E3A]'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!orderable}
                          onClick={() =>
                            hasVariants ? onSelectProduct(product) : onAddToCart(product)
                          }
                          aria-label={`افزودن ${product.title}`}
                          className={`w-9 h-9 flex items-center justify-center rounded-xl transition-all duration-200 hover:scale-105 active:scale-95 disabled:opacity-40 cursor-pointer ${theme.ctaBtn}`}
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export function CustomSectionsRenderer({
  sections,
  products,
  campaigns = [],
  onSelectProduct,
  onAddToCart,
  onFilterCategory,
  onOpenStores,
}: CustomSectionsRendererProps) {
  const activeSections = (sections || [])
    .filter((s) => s && s.active && s.title?.trim())
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  if (activeSections.length === 0) return null;

  return (
    <div className="space-y-8 pb-8">
      {activeSections.map((section) => (
        <CustomSectionCard
          key={section.id}
          section={section}
          products={products}
          campaigns={campaigns}
          onSelectProduct={onSelectProduct}
          onAddToCart={onAddToCart}
          onFilterCategory={onFilterCategory}
          onOpenStores={onOpenStores}
        />
      ))}
    </div>
  );
}
