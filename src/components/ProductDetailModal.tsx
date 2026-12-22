import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  ListChecks,
  Palette,
  Ruler,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store as StoreIcon,
  Truck,
  X,
} from 'lucide-react';
import type { Product, PromotionCampaign } from '../types';
import { getProductPricing } from '../lib/promotions';
import { resolveCampaignTheme } from '../lib/campaignThemes';
import { findRelatedStoreOffers } from '../lib/marketplacePrefs';
import {
  AVAILABILITY_LABELS,
  formatNumberFa,
  formatToman,
  getEffectiveAvailability,
  isProductOrderable,
} from '../lib/format';
import { SafeImage } from './SafeImage';

interface ProductDetailModalProps {
  product: Product | null;
  campaigns: PromotionCampaign[];
  allProducts?: Product[];
  isWishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  onSelectProduct?: (product: Product) => void;
  onClose: () => void;
  onAddToCart: (product: Product, options?: { selectedColor?: string; selectedSize?: string }) => void;
}

export function ProductDetailModal({
  product,
  campaigns,
  allProducts = [],
  isWishlisted = false,
  onToggleWishlist,
  onSelectProduct,
  onClose,
  onAddToCart,
}: ProductDetailModalProps) {
  const [copied, setCopied] = useState(false);
  const [activeImage, setActiveImage] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedSize, setSelectedSize] = useState('');

  useEffect(() => {
    if (!product) return;
    setActiveImage(product.imageUrl);
    setSelectedColor(product.colors?.[0]?.name || '');
    setSelectedSize(product.sizes?.[0] || '');
    setCopied(false);
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [product, onClose]);

  if (!product) return null;

  const pricing = getProductPricing(product, campaigns);
  const discount = pricing.discountPercent;
  const campaignTheme = pricing.campaign ? resolveCampaignTheme(pricing.campaign) : null;
  const effectiveAvailability = getEffectiveAvailability(product);
  const availabilityMeta = AVAILABILITY_LABELS[effectiveAvailability];
  const orderable = isProductOrderable(product);

  const gallery = [product.imageUrl, ...(product.galleryUrls || [])].filter(
    (url, idx, arr) => Boolean(url) && arr.indexOf(url) === idx
  );

  const handleCopyLink = async () => {
    try {
      const shareUrl = `${window.location.origin}/?product=${encodeURIComponent(product.id)}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/55 backdrop-blur-[4px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-5xl glass-surface rounded-3xl border border-white/70 dark:border-neutral-800/80 overflow-hidden max-h-[92vh] flex flex-col smooth-enter shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 px-5 sm:px-6 py-3.5 border-b border-neutral-200/70 dark:border-neutral-800/80">
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 min-w-0">
            <span className="truncate">{product.category}</span>
            {product.brand && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-neutral-700 dark:text-neutral-300">{product.brand}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleWishlist && (
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                aria-pressed={isWishlisted}
                aria-label={isWishlisted ? 'حذف از علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها'}
                className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors ${
                  isWishlisted
                    ? 'border-[#C81E3A] bg-rose-50 text-[#C81E3A] dark:bg-rose-950/35'
                    : 'border-neutral-300/80 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-[#C81E3A]'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-[#C81E3A]' : ''}`} />
                <span className="hidden sm:inline">{isWishlisted ? 'ذخیره‌شده' : 'علاقه‌مندی'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-300/80 dark:border-neutral-700 text-[11px] font-medium text-neutral-600 dark:text-neutral-300 hover:border-[#C81E3A] cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'کپی شد' : 'کپی لینک'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="بستن جزئیات محصول"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 sm:p-6 md:p-8 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-7 md:gap-9 items-start">
            {/* Image gallery */}
            <div className="space-y-3">
              <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                <SafeImage
                  src={activeImage || product.imageUrl}
                  alt={product.title}
                  className="w-full h-full object-cover"
                  priority
                />
                {discount > 0 && (
                  <span className="absolute right-3 top-3 rounded-lg bg-[#C81E3A] px-2.5 py-1 text-xs font-bold text-white shadow tabular-nums">
                    {formatNumberFa(discount)}٪ تخفیف
                  </span>
                )}
              </div>

              {gallery.length > 1 && (
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {gallery.map((imgUrl, idx) => {
                    const isSelected = (activeImage || product.imageUrl) === imgUrl;
                    return (
                      <button
                        key={`${idx}-${imgUrl.slice(0, 24)}`}
                        type="button"
                        onClick={() => setActiveImage(imgUrl)}
                        className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition cursor-pointer ${
                          isSelected
                            ? 'border-[#C81E3A] ring-2 ring-rose-100'
                            : 'border-neutral-200/80 dark:border-neutral-700 opacity-75 hover:opacity-100'
                        }`}
                        aria-label={`تصویر ${idx + 1}`}
                      >
                        <SafeImage src={imgUrl} alt={`${product.title} ${idx + 1}`} className="h-full w-full object-cover" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Info & selectors */}
            <div className="flex flex-col space-y-5">
              <div className="space-y-2.5">
                {/* Availability & custom labels */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${availabilityMeta.className}`}
                  >
                    {availabilityMeta.label}
                  </span>
                  {(product.customLabels || []).map((lbl) => (
                    <span
                      key={lbl}
                      className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white dark:bg-white dark:text-slate-900"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>

                <h2 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-white leading-snug">
                  {product.title}
                </h2>

                <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                    <span className="tabular-nums font-semibold">{product.rating.toFixed(1)}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <StoreIcon className="w-3.5 h-3.5" />
                    فروشنده:{' '}
                    <strong className="text-neutral-900 dark:text-neutral-100">{product.storeName}</strong>
                  </span>
                </div>
              </div>

              <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-8 whitespace-pre-line">
                {product.description}
              </p>

              {/* Color selector */}
              {product.colors && product.colors.length > 0 && (
                <div className="space-y-2 border-t border-neutral-200/70 dark:border-neutral-800/80 pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-800 dark:text-neutral-200">
                    <Palette className="w-3.5 h-3.5 text-[#C81E3A]" />
                    <span>رنگ:</span>
                    <span className="text-neutral-600 dark:text-neutral-300">{selectedColor}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {product.colors.map((c) => {
                      const active = selectedColor === c.name;
                      return (
                        <button
                          key={`${c.name}-${c.hex}`}
                          type="button"
                          onClick={() => setSelectedColor(c.name)}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'border-[#C81E3A] bg-rose-50/70 text-neutral-900 ring-2 ring-rose-100 dark:bg-rose-950/40 dark:text-white'
                              : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                          }`}
                        >
                          <span
                            className="h-4 w-4 rounded-full border border-black/15 shrink-0"
                            style={{ backgroundColor: c.hex }}
                          />
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Size selector */}
              {product.sizes && product.sizes.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-800 dark:text-neutral-200">
                    <Ruler className="w-3.5 h-3.5 text-[#C81E3A]" />
                    <span>سایز / اندازه:</span>
                    <span className="text-neutral-600 dark:text-neutral-300">{selectedSize}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {product.sizes.map((size) => {
                      const active = selectedSize === size;
                      return (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setSelectedSize(size)}
                          className={`min-w-[48px] rounded-xl border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                              : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                          }`}
                        >
                          {size}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="border-t border-b border-neutral-200/70 dark:border-neutral-800/80 py-3.5 space-y-2 text-xs text-neutral-600 dark:text-neutral-400">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>ضمانت اصالت و سلامت فیزیکی کالا</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-neutral-500 shrink-0" />
                  <span>ارسال سریع به سراسر کشور با امکان پیگیری پیامکی</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {orderable
                      ? `${availabilityMeta.label} (${formatNumberFa(product.stock)} عدد در انبار فروشنده)`
                      : availabilityMeta.label}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  {pricing.originalPrice > pricing.finalPrice && discount > 0 && (
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="line-through text-neutral-400 tabular-nums">
                        {formatToman(pricing.originalPrice)}
                      </span>
                      <span
                        style={campaignTheme?.noteStyle}
                        className="text-[#C81E3A] font-bold tabular-nums"
                      >
                        {formatNumberFa(discount)}٪ تخفیف
                      </span>
                    </div>
                  )}
                  <p className="text-2xl font-bold text-neutral-900 dark:text-white tabular-nums">
                    {formatToman(pricing.finalPrice)}
                  </p>
                  {pricing.campaign?.bannerText && (
                    <p
                      style={campaignTheme?.noteStyle}
                      className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
                    >
                      {pricing.campaign.bannerText}
                    </p>
                  )}
                </div>

                <button
                  disabled={!orderable}
                  onClick={() => {
                    onAddToCart(product, {
                      selectedColor: product.colors?.length ? selectedColor : undefined,
                      selectedSize: product.sizes?.length ? selectedSize : undefined,
                    });
                    onClose();
                  }}
                  className="brand-btn w-full py-3.5 px-6 rounded-xl text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  {orderable
                    ? effectiveAvailability === 'preorder'
                      ? 'ثبت پیش‌سفارش محصول'
                      : 'افزودن به سبد خرید'
                    : availabilityMeta.label}
                </button>
              </div>
            </div>
          </div>

          {/* Structured specs table */}
          {product.specs && product.specs.length > 0 && (
            <div className="border-t border-neutral-200/80 dark:border-neutral-800 pt-6 space-y-3">
              <div className="flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-[#C81E3A]" />
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  مشخصات و جزئیات کامل محصول
                </h3>
              </div>
              <div className="overflow-hidden rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white/80 dark:bg-neutral-900/70 divide-y divide-neutral-200/70 dark:divide-neutral-800">
                {product.specs.map((row, idx) => (
                  <div
                    key={`${row.title}-${idx}`}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4 px-4 py-3 text-xs sm:text-sm"
                  >
                    <div className="font-bold text-neutral-600 dark:text-neutral-400">{row.title}</div>
                    <div className="sm:col-span-2 text-neutral-900 dark:text-neutral-100 leading-relaxed">
                      {row.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Alternative real store offers from the catalog */}
          {(() => {
            const offers = findRelatedStoreOffers(product, allProducts, campaigns, 4);
            if (offers.length === 0 || !onSelectProduct) return null;
            return (
              <div className="border-t border-neutral-200/80 dark:border-neutral-800 pt-6 space-y-3">
                <div className="flex items-center gap-2">
                  <StoreIcon className="w-4 h-4 text-[#C81E3A]" />
                  <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                    سایر پیشنهادهای فروشگاه‌ها
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {offers.map((offer) => (
                    <button
                      key={offer.product.id}
                      type="button"
                      onClick={() => onSelectProduct(offer.product)}
                      className="flex items-center gap-3 p-3 rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white/75 dark:bg-neutral-900/60 hover:border-[#C81E3A]/60 text-right transition-colors cursor-pointer"
                    >
                      <div className="w-14 h-14 rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0">
                        <SafeImage
                          src={offer.product.imageUrl}
                          alt={offer.product.title}
                          width={56}
                          height={56}
                          sizes="56px"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                          {offer.product.title}
                        </p>
                        <p className="text-[11px] text-neutral-500 mt-0.5 flex items-center gap-1.5">
                          <span className="truncate">{offer.product.storeName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
                            <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                            {offer.product.rating.toFixed(1)}
                          </span>
                        </p>
                        <p className="text-xs font-bold text-[#C81E3A] tabular-nums mt-1">
                          {formatToman(offer.finalPrice)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
