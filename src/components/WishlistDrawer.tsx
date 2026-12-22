import { useEffect } from 'react';
import { Heart, ShoppingCart, Trash2, X } from 'lucide-react';
import type { Product, PromotionCampaign } from '../types';
import { getProductPricing } from '../lib/promotions';
import {
  AVAILABILITY_LABELS,
  formatNumberFa,
  formatToman,
  getEffectiveAvailability,
  isProductOrderable,
} from '../lib/format';
import { SafeImage } from './SafeImage';

interface WishlistDrawerProps {
  open: boolean;
  products: Product[];
  campaigns: PromotionCampaign[];
  onClose: () => void;
  onRemove: (productId: string) => void;
  onClearAll: () => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
}

export function WishlistDrawer({
  open,
  products,
  campaigns,
  onClose,
  onRemove,
  onClearAll,
  onSelectProduct,
  onAddToCart,
}: WishlistDrawerProps) {
  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-start" role="dialog" aria-modal="true" aria-label="لیست علاقه‌مندی‌ها">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 w-full max-w-md h-full bg-white dark:bg-[#0F1218] border-l border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col smooth-enter">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-[#C81E3A] flex items-center justify-center">
              <Heart className="w-4 h-4 fill-[#C81E3A]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                لیست علاقه‌مندی‌ها
              </h2>
              <p className="text-[11px] text-neutral-500 tabular-nums">
                {formatNumberFa(products.length)} کالای ذخیره‌شده
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {products.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                پاک‌کردن همه
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن لیست علاقه‌مندی‌ها"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {products.length === 0 ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400">
                <Heart className="w-7 h-7" />
              </div>
              <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                هنوز کالایی ذخیره نکرده‌اید
              </p>
              <p className="text-xs text-neutral-500 leading-6 max-w-xs">
                روی آیکون قلب در کارت هر محصول بزنید تا کالاهای محبوبتان را برای مقایسه و خرید سریع اینجا نگه دارید.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="brand-btn mt-1 px-5 py-2.5 rounded-xl text-white text-xs font-semibold cursor-pointer"
              >
                بازگشت به محصولات
              </button>
            </div>
          ) : (
            products.map((product) => {
              const pricing = getProductPricing(product, campaigns);
              const effAvail = getEffectiveAvailability(product);
              const availMeta = AVAILABILITY_LABELS[effAvail];
              const orderable = isProductOrderable(product);
              const hasVariants = Boolean(
                (product.colors && product.colors.length > 0) ||
                  (product.sizes && product.sizes.length > 0)
              );

              return (
                <div
                  key={product.id}
                  className="flex gap-3 p-3 rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProduct(product);
                      onClose();
                    }}
                    className="w-20 h-20 rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0 cursor-pointer"
                    aria-label={`مشاهده ${product.title}`}
                  >
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.title}
                      width={80}
                      height={80}
                      sizes="80px"
                      className="w-full h-full object-cover"
                    />
                  </button>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProduct(product);
                          onClose();
                        }}
                        className="text-right text-xs font-bold text-neutral-900 dark:text-white line-clamp-2 hover:text-[#C81E3A] cursor-pointer"
                      >
                        {product.title}
                      </button>
                      <p className="text-[11px] text-neutral-500 mt-0.5 truncate">
                        {product.storeName} · {availMeta.short}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-bold text-neutral-900 dark:text-white tabular-nums">
                        {formatToman(pricing.finalPrice)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!orderable}
                          onClick={() => {
                            if (hasVariants) {
                              onSelectProduct(product);
                              onClose();
                            } else {
                              onAddToCart(product);
                            }
                          }}
                          className="brand-btn min-h-[32px] px-2.5 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          {hasVariants ? 'انتخاب' : 'خرید'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(product.id)}
                          aria-label={`حذف ${product.title} از علاقه‌مندی‌ها`}
                          className="w-8 h-8 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-rose-600 hover:border-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
