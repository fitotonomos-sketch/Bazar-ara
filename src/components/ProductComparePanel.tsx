import { Check, GitCompareArrows, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Product, PromotionCampaign } from '../types';
import { getProductPricing } from '../lib/promotions';
import { resolveCampaignTheme } from '../lib/campaignThemes';
import { formatToman, formatNumberFa } from '../lib/format';
import { SafeImage } from './SafeImage';

interface ProductComparePanelProps {
  products: Product[];
  campaigns?: PromotionCampaign[];
  onRemove: (productId: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function ProductComparePanel({ products, campaigns = [], onRemove, onClear, onClose }: ProductComparePanelProps) {
  if (!products.length) return null;
  const rows: { label: string; value: (product: Product) => ReactNode }[] = [
    { label: 'قیمت نهایی', value: (product) => { const pricing = getProductPricing(product, campaigns); const campaignTheme = pricing.campaign ? resolveCampaignTheme(pricing.campaign) : null; return <div className="space-y-0.5">{pricing.finalPrice < pricing.originalPrice && <span className="block text-[10px] text-neutral-400 line-through">{formatToman(pricing.originalPrice)}</span>}<strong>{formatToman(pricing.finalPrice)}</strong>{pricing.campaign?.bannerText && <span style={campaignTheme?.noteStyle} className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">{pricing.campaign.bannerText}</span>}</div>; } },
    { label: 'فروشگاه', value: (product) => product.storeName || '—' },
    { label: 'دسته‌بندی', value: (product) => product.category || '—' },
    { label: 'برند', value: (product) => product.brand || '—' },
    { label: 'امتیاز', value: (product) => product.rating ? `${formatNumberFa(Number(product.rating.toFixed(1)))} از ۵` : 'ثبت نشده' },
    { label: 'موجودی', value: (product) => product.stock > 0 ? `${formatNumberFa(product.stock)} عدد` : 'ناموجود' },
    { label: 'رنگ‌ها', value: (product) => product.colors?.map((item) => item.name).join('، ') || '—' },
    { label: 'سایزها', value: (product) => product.sizes?.join('، ') || '—' },
    { label: 'مشخصات', value: (product) => product.specs?.slice(0, 4).map((item) => `${item.title}: ${item.value}`).join(' · ') || '—' },
    { label: 'توضیحات', value: (product) => <span className="line-clamp-4 leading-6">{product.description || '—'}</span> },
  ];
  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/50 p-2 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="مقایسه محصولات">
      <div className="flex max-h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-[#11151c]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800 sm:px-5">
          <div className="flex items-center gap-2"><GitCompareArrows className="h-5 w-5 text-[#C81E3A]" /><div><h3 className="text-sm font-bold">مقایسهٔ محصولات</h3><p className="text-[10px] text-neutral-500">{formatNumberFa(products.length)} محصول از نظر قیمت، فروشنده، مشخصات و موجودی</p></div></div>
          <div className="flex items-center gap-2"><button type="button" onClick={onClear} className="rounded-lg px-3 py-2 text-[11px] text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30">پاک‌کردن همه</button><button type="button" onClick={onClose} aria-label="بستن پنجره مقایسه" className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"><X className="h-4 w-4" /></button></div>
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[660px] table-fixed border-separate border-spacing-0 text-right text-xs">
            <thead className="sticky top-0 z-10 bg-neutral-50 dark:bg-neutral-900">
              <tr><th className="w-28 border-b border-l border-neutral-200 p-3 text-neutral-500 dark:border-neutral-800">مشخصه</th>{products.map((product) => <th key={product.id} className="border-b border-l border-neutral-200 p-3 align-top dark:border-neutral-800"><div className="space-y-2"><div className="relative mx-auto h-20 w-20 overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800"><SafeImage src={product.imageUrl} alt={product.title} className="h-full w-full object-cover" /></div><p className="line-clamp-2 min-h-8 font-bold text-neutral-900 dark:text-white">{product.title}</p><button type="button" onClick={() => onRemove(product.id)} className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-600"><X className="h-3 w-3" />حذف از مقایسه</button></div></th>)}</tr>
            </thead>
            <tbody>{rows.map((row) => <tr key={row.label}><th className="sticky right-0 border-b border-l border-neutral-100 bg-neutral-50 p-3 align-top font-semibold text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">{row.label}</th>{products.map((product) => <td key={product.id} className="border-b border-l border-neutral-100 p-3 align-top leading-6 text-neutral-700 dark:border-neutral-800 dark:text-neutral-300">{row.value(product)}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <div className="flex items-center gap-2 border-t border-neutral-200 px-4 py-2.5 text-[10px] text-neutral-500 dark:border-neutral-800"><Check className="h-3.5 w-3.5 text-emerald-600" /> حداکثر ۴ کالا را می‌توانید هم‌زمان مقایسه کنید.</div>
      </div>
    </div>
  );
}
