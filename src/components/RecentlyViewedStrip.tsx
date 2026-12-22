import { Clock, Trash2 } from 'lucide-react';
import type { Product, PromotionCampaign } from '../types';
import { getProductPricing } from '../lib/promotions';
import { formatNumberFa, formatToman } from '../lib/format';
import { SafeImage } from './SafeImage';

interface RecentlyViewedStripProps {
  products: Product[];
  campaigns: PromotionCampaign[];
  onSelectProduct: (product: Product) => void;
  onClearHistory: () => void;
}

export function RecentlyViewedStrip({
  products,
  campaigns,
  onSelectProduct,
  onClearHistory,
}: RecentlyViewedStripProps) {
  if (products.length === 0) return null;

  return (
    <section
      aria-label="بازدیدهای اخیر شما"
      className="max-w-7xl mx-auto px-4 md:px-6 pb-12 content-auto"
    >
      <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-5 md:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                بازدیدهای اخیر شما
              </h2>
              <p className="text-[11px] text-neutral-500">
                دسترسی سریع به {formatNumberFa(products.length)} کالایی که اخیراً بررسی کردید
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClearHistory}
            className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            پاک‌کردن تاریخچه
          </button>
        </div>

        <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
          {products.map((product) => {
            const pricing = getProductPricing(product, campaigns);
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => onSelectProduct(product)}
                className="group w-44 sm:w-48 shrink-0 text-right rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white/85 dark:bg-neutral-900/75 overflow-hidden hover:border-[#C81E3A]/50 transition-all cursor-pointer flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                  <SafeImage
                    src={product.imageUrl}
                    alt={product.title}
                    width={240}
                    height={180}
                    sizes="192px"
                    className="w-full h-full object-cover card-image-zoom"
                  />
                  {pricing.discountPercent > 0 && (
                    <span className="absolute right-2 top-2 rounded-md bg-[#C81E3A] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                      {formatNumberFa(pricing.discountPercent)}٪-
                    </span>
                  )}
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
                  <p className="text-xs font-semibold text-neutral-900 dark:text-white line-clamp-2 leading-5">
                    {product.title}
                  </p>
                  <p className="text-xs font-bold text-[#C81E3A] tabular-nums">
                    {formatToman(pricing.finalPrice)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
