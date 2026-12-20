import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarClock, Copy, Megaphone, Pencil, Plus, Save, Tag, Trash2, X } from 'lucide-react';
import type { Product, PromotionCampaign, SiteCategory, Store } from '../types';
import { formatNumberFa, formatToman, makeSafeId } from '../lib/format';
import { isCampaignActive } from '../lib/promotions';

interface AdminCampaignsTabProps {
  campaigns: PromotionCampaign[];
  products: Product[];
  stores: Store[];
  categories: SiteCategory[];
  busy?: boolean;
  onChange: (next: PromotionCampaign[]) => void;
  onSave: () => void;
}

const emptyCampaign = (): PromotionCampaign => ({
  id: makeSafeId('cmp'), name: '', type: 'percentage', value: 10, scope: 'all', active: true,
  startsAt: '', endsAt: '', couponCode: '', minimumOrderAmount: 0, usageLimit: 0,
  usedCount: 0, productIds: [],
});

export function AdminCampaignsTab({ campaigns, products, stores, categories, busy, onChange, onSave }: AdminCampaignsTabProps) {
  const [draft, setDraft] = useState<PromotionCampaign | null>(null);
  const [productIdsText, setProductIdsText] = useState('');
  const sorted = useMemo(() => [...campaigns].sort((a, b) => Number(b.active) - Number(a.active)), [campaigns]);

  const startNew = () => { setDraft(emptyCampaign()); setProductIdsText(''); };
  const edit = (campaign: PromotionCampaign) => {
    setDraft({ ...campaign });
    setProductIdsText((campaign.productIds || []).join(', '));
  };
  const saveDraft = () => {
    if (!draft || draft.name.trim().length < 3) return;
    if (!Number.isFinite(Number(draft.value)) || Number(draft.value) <= 0) return;
    if (draft.scope === 'category' && !draft.category) return;
    if (draft.scope === 'store' && !draft.storeId) return;
    const selectedIds = productIdsText.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 100);
    if (draft.scope === 'products' && selectedIds.length === 0) return;
    if (draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)) return;
    const next: PromotionCampaign = {
      ...draft,
      name: draft.name.trim().slice(0, 100),
      value: draft.type === 'percentage' ? Math.min(90, Math.max(1, Number(draft.value))) : Math.max(1, Number(draft.value)),
      couponCode: draft.couponCode?.trim().toLocaleUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32) || '',
      minimumOrderAmount: Math.max(0, Number(draft.minimumOrderAmount) || 0),
      usageLimit: Math.max(0, Math.floor(Number(draft.usageLimit) || 0)),
      productIds: selectedIds,
      updatedAt: new Date().toISOString(),
    };
    const exists = campaigns.some((item) => item.id === next.id);
    onChange(exists ? campaigns.map((item) => item.id === next.id ? next : item) : [next, ...campaigns].slice(0, 50));
    setDraft(null);
  };
  const remove = (id: string) => onChange(campaigns.filter((item) => item.id !== id));
  const copyCode = async (code: string) => { try { await navigator.clipboard.writeText(code); } catch { /* clipboard can be unavailable */ } };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#12151B]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold"><Megaphone className="h-4 w-4 text-[#C81E3A]" /> تخفیف‌ها و کمپین‌های تبلیغاتی</h3>
            <p className="mt-1 text-xs leading-6 text-neutral-500">کمپین درصدی یا مبلغ ثابت، محدود به کل فروشگاه، دسته، فروشنده یا محصولات مشخص؛ با بازهٔ زمانی و کد تخفیف اختیاری.</p>
          </div>
          <button type="button" onClick={startNew} className="inline-flex items-center gap-1.5 rounded-xl bg-[#C81E3A] px-4 py-2.5 text-xs font-semibold text-white"><Plus className="h-4 w-4" /> کمپین جدید</button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Summary label="کل کمپین‌ها" value={campaigns.length} />
          <Summary label="فعال و معتبر" value={campaigns.filter((campaign) => isCampaignActive(campaign)).length} />
          <Summary label="دارای کد تخفیف" value={campaigns.filter((item) => Boolean(item.couponCode)).length} />
          <Summary label="محصولات منتشرشده" value={products.filter((item) => item.status === 'published').length} />
        </div>
      </section>

      {draft && (
        <section className="rounded-2xl border border-[#C81E3A]/30 bg-white p-5 dark:bg-[#12151B]">
          <div className="mb-4 flex items-center justify-between gap-2"><h4 className="font-bold text-sm">{campaigns.some((item) => item.id === draft.id) ? 'ویرایش کمپین' : 'ساخت کمپین تازه'}</h4><button type="button" onClick={() => setDraft(null)} aria-label="بستن" className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"><X className="h-4 w-4" /></button></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="نام کمپین"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={100} placeholder="مثلاً جشنواره پایان فصل" className={inputClass} /></Field>
            <Field label="توضیح کمپین"><input value={draft.description || ''} onChange={(e) => setDraft({ ...draft, description: e.target.value.slice(0, 220) })} maxLength={220} placeholder="هدف یا پیام کمپین برای تیم فروش" className={inputClass} /></Field>
            <Field label="نوع تخفیف"><select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as PromotionCampaign['type'] })} className={inputClass}><option value="percentage">درصدی</option><option value="fixed">مبلغ ثابت (تومان)</option></select></Field>
            <Field label={draft.type === 'percentage' ? 'درصد تخفیف (۱ تا ۹۰)' : 'مبلغ تخفیف (تومان)'}><input type="number" min="1" max={draft.type === 'percentage' ? 90 : undefined} value={draft.value} onChange={(e) => setDraft({ ...draft, value: Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="محدوده اجرا"><select value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value as PromotionCampaign['scope'] })} className={inputClass}><option value="all">همه محصولات</option><option value="category">یک دسته‌بندی</option><option value="store">یک فروشگاه</option><option value="products">محصولات انتخابی</option></select></Field>
            {draft.scope === 'category' && <Field label="دسته‌بندی"><select value={draft.category || ''} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={inputClass}><option value="">انتخاب دسته</option>{categories.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></Field>}
            {draft.scope === 'store' && <Field label="فروشگاه"><select value={draft.storeId || ''} onChange={(e) => setDraft({ ...draft, storeId: e.target.value })} className={inputClass}><option value="">انتخاب فروشگاه</option>{stores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
            {draft.scope === 'products' && <Field label="شناسه محصولات (با ویرگول جدا شود)" wide><input dir="ltr" value={productIdsText} onChange={(e) => setProductIdsText(e.target.value)} placeholder={products.slice(0, 2).map((item) => item.id).join(', ')} className={`${inputClass} text-left font-mono`} /><span className="text-[10px] text-neutral-500">برای نمونه: {products.slice(0, 3).map((item) => item.id).join('، ')}</span></Field>}
            <Field label="کد تخفیف اختیاری"><input dir="ltr" value={draft.couponCode || ''} onChange={(e) => setDraft({ ...draft, couponCode: e.target.value.toLocaleUpperCase() })} maxLength={32} placeholder="BAZARARA20" className={`${inputClass} text-left font-mono`} /></Field>
            <Field label="حداقل مبلغ سبد (تومان)"><input type="number" min="0" value={draft.minimumOrderAmount || 0} onChange={(e) => setDraft({ ...draft, minimumOrderAmount: Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="سقف استفاده (۰ = نامحدود)"><input type="number" min="0" value={draft.usageLimit || 0} onChange={(e) => setDraft({ ...draft, usageLimit: Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="شروع کمپین"><input type="datetime-local" value={draft.startsAt || ''} onChange={(e) => setDraft({ ...draft, startsAt: e.target.value })} className={inputClass} /></Field>
            <Field label="پایان کمپین"><input type="datetime-local" value={draft.endsAt || ''} onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })} className={inputClass} /></Field>
            <Field label="متن کوتاه بنر"><input value={draft.bannerText || ''} onChange={(e) => setDraft({ ...draft, bannerText: e.target.value })} maxLength={70} placeholder="فرصت محدود خرید با تخفیف ویژه" className={inputClass} /></Field>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-neutral-200 px-3 text-xs dark:border-neutral-700"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} className="accent-[#C81E3A]" /> فعال‌سازی کمپین</label>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setDraft(null)} className="rounded-xl border border-neutral-300 px-4 py-2.5 text-xs dark:border-neutral-700">انصراف</button><button type="button" onClick={saveDraft} disabled={draft.name.trim().length < 3 || Number(draft.value) <= 0 || (draft.scope === 'category' && !draft.category) || (draft.scope === 'store' && !draft.storeId) || (draft.scope === 'products' && !productIdsText.trim()) || Boolean(draft.startsAt && draft.endsAt && Date.parse(draft.endsAt) <= Date.parse(draft.startsAt))} className="inline-flex items-center gap-1.5 rounded-xl bg-[#C81E3A] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" /> ثبت کمپین</button></div>
        </section>
      )}

      <section className="space-y-3">
        {sorted.map((campaign) => {
          const active = isCampaignActive(campaign);
          const scopeLabel = campaign.scope === 'all' ? 'همه محصولات' : campaign.scope === 'category' ? campaign.category || 'دسته انتخاب نشده' : campaign.scope === 'store' ? stores.find((item) => item.id === campaign.storeId)?.name || 'فروشگاه انتخاب نشده' : `${formatNumberFa(campaign.productIds?.length || 0)} محصول`;
          return <article key={campaign.id} className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#12151B] sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="font-bold text-sm text-neutral-900 dark:text-white">{campaign.name}</h4><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'}`}>{active ? 'فعال' : campaign.active ? 'زمان‌بندی‌شده/منقضی' : 'غیرفعال'}</span></div><p className="mt-1 text-xs text-neutral-500">{scopeLabel} · {campaign.type === 'percentage' ? `${formatNumberFa(campaign.value)}٪ تخفیف` : `${formatToman(campaign.value)} تخفیف`}</p><div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-neutral-500">{campaign.couponCode && <button type="button" onClick={() => void copyCode(campaign.couponCode || '')} className="inline-flex items-center gap-1 font-mono font-bold text-[#C81E3A]"><Tag className="h-3 w-3" />{campaign.couponCode}<Copy className="h-3 w-3" /></button>}<span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" />{campaign.endsAt ? `پایان: ${new Date(campaign.endsAt).toLocaleString('fa-IR')}` : 'بدون تاریخ پایان'}</span>{campaign.usageLimit ? <span>مصرف: {formatNumberFa(campaign.usedCount || 0)} / {formatNumberFa(campaign.usageLimit)}</span> : <span>سقف استفاده نامحدود</span>}</div></div><div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => edit(campaign)} aria-label="ویرایش کمپین" className="rounded-lg border border-neutral-200 p-2 hover:border-[#C81E3A] dark:border-neutral-700"><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => remove(campaign.id)} aria-label="حذف کمپین" className="rounded-lg border border-neutral-200 p-2 text-rose-600 hover:border-rose-400 dark:border-neutral-700"><Trash2 className="h-4 w-4" /></button></div></div></article>;
        })}
        {!sorted.length && <div className="rounded-2xl border border-dashed border-neutral-300 p-10 text-center text-xs text-neutral-500 dark:border-neutral-700">هنوز کمپینی ثبت نشده است. با ساخت اولین کمپین، می‌توانید تخفیف را برای کل کاتالوگ یا محصولات مشخص فعال کنید.</div>}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"><p className="text-xs text-neutral-500">تغییرات این صفحه در تنظیمات سایت ذخیره می‌شوند و با بک‌اند مستقل قابل همگام‌سازی هستند.</p><button type="button" onClick={onSave} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#C81E3A] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"><Save className="h-4 w-4" />{busy ? 'در حال ذخیره...' : 'ذخیره کمپین‌ها'}</button></div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) { return <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800"><p className="text-[10px] text-neutral-500">{label}</p><p className="mt-1 text-lg font-bold tabular-nums">{formatNumberFa(value)}</p></div>; }
function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={`flex min-w-0 flex-col gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-400 ${wide ? 'sm:col-span-2 xl:col-span-3' : ''}`}>{label}{children}</label>; }
const inputClass = 'w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-xs text-neutral-900 outline-none focus:border-[#C81E3A] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white';
