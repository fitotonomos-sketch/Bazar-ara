import { useMemo } from 'react';
import {
  Camera,
  Coffee,
  Headphones,
  Home,
  Keyboard,
  Laptop,
  LayoutGrid,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Speaker,
  Tag,
  Watch,
  type LucideIcon,
} from 'lucide-react';
import { formatNumberFa, resolveCategories } from '../lib/format';
import type { Product, SiteSettings } from '../types';

interface CategoryShowcaseProps {
  products: Product[];
  selectedCategory: string;
  siteSettings: SiteSettings;
  onSelectCategory: (category: string) => void;
}

const ICON_BY_KEY: Record<string, LucideIcon> = {
  smartphone: Smartphone,
  laptop: Laptop,
  headphones: Headphones,
  watch: Watch,
  coffee: Coffee,
  bag: ShoppingBag,
  camera: Camera,
  speaker: Speaker,
  keyboard: Keyboard,
  sparkles: Sparkles,
  home: Home,
  tag: Tag,
};

const TINT_BY_INDEX = [
  { gradient: 'from-rose-500/15 via-pink-500/5 to-transparent', iconColor: 'text-rose-600 dark:text-rose-400' },
  { gradient: 'from-blue-500/15 via-indigo-500/5 to-transparent', iconColor: 'text-blue-600 dark:text-blue-400' },
  { gradient: 'from-violet-500/15 via-purple-500/5 to-transparent', iconColor: 'text-violet-600 dark:text-violet-400' },
  { gradient: 'from-amber-500/15 via-orange-500/5 to-transparent', iconColor: 'text-amber-600 dark:text-amber-400' },
  { gradient: 'from-emerald-500/15 via-teal-500/5 to-transparent', iconColor: 'text-emerald-600 dark:text-emerald-400' },
  { gradient: 'from-cyan-500/15 via-sky-500/5 to-transparent', iconColor: 'text-cyan-600 dark:text-cyan-400' },
];

export function CategoryShowcase({
  products,
  selectedCategory,
  siteSettings,
  onSelectCategory,
}: CategoryShowcaseProps) {
  const categories = useMemo(() => resolveCategories(siteSettings), [siteSettings]);
  const counts = useMemo(() => {
    const next = new Map<string, number>();
    for (const product of products) {
      next.set(product.category, (next.get(product.category) || 0) + 1);
    }
    return next;
  }, [products]);

  const activeSeoDesc =
    selectedCategory !== 'همه'
      ? siteSettings.categorySeo?.[selectedCategory]?.description
      : undefined;

  const handlePick = (cat: string) => {
    onSelectCategory(cat);
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section
      id="categories"
      aria-label="دسته‌بندی‌های فروشگاه"
      className="max-w-7xl mx-auto px-4 md:px-6 pt-2 pb-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <LayoutGrid className="w-5 h-5" style={{ color: 'var(--brand-primary)' }} />
            دسته‌بندی‌های محبوب
          </h2>
          <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {activeSeoDesc || 'سریع‌ترین مسیر برای رسیدن به کالاهای اصل و مقایسه‌شده در هر بخش'}
          </p>
        </div>
        {selectedCategory !== 'همه' && (
          <button
            type="button"
            onClick={() => handlePick('همه')}
            className="text-xs font-semibold text-[#C81E3A] hover:underline cursor-pointer"
          >
            نمایش همه دسته‌ها ({formatNumberFa(products.length)} کالا)
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {categories.map((cat, idx) => {
          const tint = TINT_BY_INDEX[idx % TINT_BY_INDEX.length];
          const Icon = ICON_BY_KEY[cat.iconKey || 'tag'] || Tag;
          const isActive = selectedCategory === cat.name;
          const count = counts.get(cat.name) || 0;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => handlePick(cat.name)}
              aria-pressed={isActive}
              className={`group relative overflow-hidden text-right rounded-2xl p-4 border card-interactive cursor-pointer transition-all ${
                isActive
                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white shadow-lg'
                  : 'glass-surface border-white/70 dark:border-neutral-800/80 text-neutral-900 dark:text-white hover:border-[#C81E3A]/45'
              }`}
            >
              {!isActive && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${tint.gradient} opacity-75 group-hover:opacity-100 transition-opacity`}
                />
              )}
              <div className="relative z-10 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 ${
                      isActive
                        ? 'bg-white/15 dark:bg-neutral-900/10'
                        : 'bg-white/85 dark:bg-neutral-900/80 shadow-sm'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 ${
                        isActive ? 'text-white dark:text-neutral-900' : tint.iconColor
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-mono-tabular ${
                      isActive
                        ? 'text-white/80 dark:text-neutral-700'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {formatNumberFa(count)} کالا
                  </span>
                </div>
                <div>
                  <h3 className="text-xs md:text-[13px] font-bold leading-snug line-clamp-1">
                    {cat.name}
                  </h3>
                  <p
                    className={`text-[11px] mt-1 line-clamp-1 ${
                      isActive
                        ? 'text-white/75 dark:text-neutral-600'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {cat.description || 'محصولات منتخب'}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
