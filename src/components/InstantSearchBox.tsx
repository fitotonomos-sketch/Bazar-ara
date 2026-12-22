import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Tag, X } from 'lucide-react';
import type { Product, PromotionCampaign } from '../types';
import { searchProducts } from '../lib/search';
import { getProductPricing } from '../lib/promotions';
import { formatToman } from '../lib/format';
import { SafeImage } from './SafeImage';

interface InstantSearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  products: Product[];
  campaigns: PromotionCampaign[];
  onSelectProduct: (product: Product) => void;
  onSelectBrand: (brand: string) => void;
}

export function InstantSearchBox({
  value,
  onChange,
  products,
  campaigns,
  onSelectProduct,
  onSelectBrand,
}: InstantSearchBoxProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const trimmed = value.trim();
  const quickMatches = useMemo(() => {
    if (!trimmed) return [];
    return searchProducts(products, trimmed).slice(0, 5);
  }, [products, trimmed]);

  const matchedBrands = useMemo(() => {
    if (!trimmed) return [];
    const seen = new Set<string>();
    for (const p of quickMatches) {
      const b = (p.brand || '').trim();
      if (b) seen.add(b);
    }
    return Array.from(seen).slice(0, 4);
  }, [quickMatches, trimmed]);

  const showDropdown = open && trimmed.length > 0;

  return (
    <div ref={wrapperRef} className="relative w-full md:w-96">
      <Search className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="جستجوی نام کالا، برند یا فروشگاه..."
        aria-label="جستجوی محصولات"
        className="w-full pr-10 pl-10 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#12151B] focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            setOpen(false);
          }}
          aria-label="پاک‌کردن جستجو"
          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {showDropdown && (
        <div className="absolute right-0 left-0 top-[calc(100%+6px)] z-30 rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#12151B] shadow-2xl overflow-hidden">
          {quickMatches.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-neutral-500">
              نتیجه‌ای برای «{trimmed}» پیدا نشد.
            </div>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {matchedBrands.length > 0 && (
                <div className="px-3 py-2.5 flex flex-wrap items-center gap-1.5 bg-neutral-50/80 dark:bg-neutral-900/50">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-500 ml-1">
                    <Tag className="w-3 h-3" />
                    برندها:
                  </span>
                  {matchedBrands.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => {
                        onSelectBrand(brand);
                        setOpen(false);
                      }}
                      className="min-h-[28px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] font-medium text-neutral-700 dark:text-neutral-200 hover:border-[#C81E3A] hover:text-[#C81E3A] cursor-pointer"
                    >
                      {brand}
                    </button>
                  ))}
                </div>
              )}

              <div className="py-1">
                {quickMatches.map((product) => {
                  const pricing = getProductPricing(product, campaigns);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => {
                        onSelectProduct(product);
                        setOpen(false);
                      }}
                      className="w-full px-3 py-2 flex items-center gap-3 text-right hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
                    >
                      <div className="w-11 h-11 rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800 shrink-0">
                        <SafeImage
                          src={product.imageUrl}
                          alt={product.title}
                          width={44}
                          height={44}
                          sizes="44px"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                          {product.title}
                        </p>
                        <p className="text-[11px] text-neutral-500 truncate mt-0.5">
                          {product.storeName} · {product.category}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-[#C81E3A] tabular-nums shrink-0">
                        {formatToman(pricing.finalPrice)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
