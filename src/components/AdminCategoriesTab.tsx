import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Coffee,
  Headphones,
  Home,
  Keyboard,
  Laptop,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Speaker,
  Tag,
  Trash2,
  Watch,
  X,
  type LucideIcon,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  CATEGORY_ICON_KEYS,
  DEFAULT_SITE_CATEGORIES,
  formatNumberFa,
  makeSafeId,
  resolveCategories,
} from '../lib/format';
import type { Product, SiteCategory, SiteSettings } from '../types';

const ICON_OPTIONS: Record<string, { label: string; Icon: LucideIcon }> = {
  smartphone: { label: 'موبایل', Icon: Smartphone },
  laptop: { label: 'لپ‌تاپ', Icon: Laptop },
  headphones: { label: 'هدفون', Icon: Headphones },
  watch: { label: 'ساعت', Icon: Watch },
  coffee: { label: 'خانه/قهوه', Icon: Coffee },
  bag: { label: 'کیف/مد', Icon: ShoppingBag },
  camera: { label: 'دوربین', Icon: Camera },
  speaker: { label: 'اسپیکر', Icon: Speaker },
  keyboard: { label: 'کیبورد', Icon: Keyboard },
  sparkles: { label: 'ویژه', Icon: Sparkles },
  home: { label: 'منزل', Icon: Home },
  tag: { label: 'برچسب', Icon: Tag },
};

interface AdminCategoriesTabProps {
  cms: SiteSettings;
  products: Product[];
  onCmsChange: (next: SiteSettings) => void;
  onSaveSettings: (overrideCms: SiteSettings) => Promise<boolean>;
  onFeedback: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => void;
}

export function AdminCategoriesTab({
  cms,
  products,
  onCmsChange,
  onSaveSettings,
  onFeedback,
  onRefresh,
}: AdminCategoriesTabProps) {
  const categories = resolveCategories(cms);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconKey, setIconKey] = useState<string>('tag');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setIconKey('tag');
  };

  const countProductsIn = (catName: string) =>
    products.filter((p) => p.category === catName).length;

  const persistCategories = async (
    nextList: SiteCategory[],
    extraSeo?: SiteSettings['categorySeo'],
    successMsg?: string
  ) => {
    const nextCms: SiteSettings = {
      ...cms,
      categories: nextList,
      ...(extraSeo ? { categorySeo: extraSeo } : {}),
    };
    onCmsChange(nextCms);
    setBusy(true);
    try {
      const ok = await onSaveSettings(nextCms);
      if (ok && successMsg) onFeedback(successMsg, 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 60);
    const cleanDesc = description.trim().slice(0, 120);
    if (cleanName.length < 2) {
      onFeedback('نام دسته‌بندی باید حداقل ۲ کاراکتر باشد.', 'error');
      return;
    }

    const duplicate = categories.find(
      (c) => c.name === cleanName && c.id !== editingId
    );
    if (duplicate) {
      onFeedback('دسته‌بندی دیگری با همین نام وجود دارد.', 'error');
      return;
    }

    if (editingId) {
      const prevCat = categories.find((c) => c.id === editingId);
      if (!prevCat) return;
      const oldName = prevCat.name;
      const nextList = categories.map((c) =>
        c.id === editingId
          ? { ...c, name: cleanName, description: cleanDesc, iconKey }
          : c
      );
      const nextSeo = { ...(cms.categorySeo || {}) };
      if (oldName !== cleanName && nextSeo[oldName]) {
        nextSeo[cleanName] = nextSeo[oldName];
        delete nextSeo[oldName];
      }

      // If category was renamed, automatically update matching products in Firestore
      const affectedProducts =
        oldName !== cleanName ? products.filter((p) => p.category === oldName) : [];

      setBusy(true);
      try {
        // Firestore allows at most 500 writes per batch; update products in chunks of 400.
        for (let i = 0; i < affectedProducts.length; i += 400) {
          const batch = writeBatch(db);
          for (const p of affectedProducts.slice(i, i + 400)) {
            batch.update(doc(db, 'products', p.id), {
              category: cleanName,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        const nextCms: SiteSettings = {
          ...cms,
          categories: nextList,
          categorySeo: nextSeo,
        };
        onCmsChange(nextCms);
        const ok = await onSaveSettings(nextCms);
        if (ok) {
          resetForm();
          onFeedback(
            affectedProducts.length > 0
              ? `دسته‌بندی «${cleanName}» ویرایش و ${formatNumberFa(affectedProducts.length)} محصول مرتبط بروزرسانی شدند.`
              : `دسته‌بندی «${cleanName}» با موفقیت ویرایش شد.`,
            'success'
          );
        }
        if (affectedProducts.length > 0) onRefresh();
      } catch {
        onFeedback('ویرایش دسته‌بندی یا محصولات مرتبط ناموفق بود.', 'error');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (categories.length >= 24) {
      onFeedback('حداکثر ۲۴ دسته‌بندی قابل تعریف است.', 'error');
      return;
    }

    const nextList: SiteCategory[] = [
      ...categories,
      {
        id: makeSafeId('cat'),
        name: cleanName,
        description: cleanDesc,
        iconKey,
      },
    ];
    await persistCategories(
      nextList,
      undefined,
      `دسته‌بندی «${cleanName}» ایجاد و در سایت فعال شد.`
    );
    resetForm();
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= categories.length) return;
    const nextList = [...categories];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(target, 0, moved);
    await persistCategories(nextList, undefined, 'ترتیب دسته‌بندی‌ها ذخیره شد.');
  };

  const handleDelete = async (cat: SiteCategory) => {
    if (categories.length <= 1) {
      onFeedback('حداقل یک دسته‌بندی باید در سایت باقی بماند.', 'error');
      return;
    }
    const nextList = categories.filter((c) => c.id !== cat.id);
    const nextSeo = { ...(cms.categorySeo || {}) };
    delete nextSeo[cat.name];
    setConfirmDeleteId(null);
    if (editingId === cat.id) resetForm();
    await persistCategories(
      nextList,
      nextSeo,
      `دسته‌بندی «${cat.name}» حذف شد.`
    );
  };

  const handleResetDefaults = async () => {
    resetForm();
    await persistCategories(
      DEFAULT_SITE_CATEGORIES,
      undefined,
      'دسته‌بندی‌های پیش‌فرض بازارآرا بازیابی شدند.'
    );
  };

  return (
    <div className="space-y-6">
      {/* Add / Edit Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-[#C81E3A]" />
              {editingId ? 'ویرایش دسته‌بندی انتخاب‌شده' : 'افزودن دسته‌بندی جدید'}
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              هر دسته‌بندی جدید بلافاصله در ویترین سایت، فیلترها، فرم محصولات، فروشندگان و بخش سئو نمایش داده می‌شود.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              انصراف
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="نام دسته‌بندی (مثلاً: لوازم گیمینگ)"
            className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
          <input
            maxLength={120}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="توضیح کوتاه زیر نام (مثلاً: کنسول، موس و مانیتور)"
            className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
            انتخاب آیکن دسته‌بندی
          </p>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_ICON_KEYS.map((key) => {
              const meta = ICON_OPTIONS[key];
              const Icon = meta.Icon;
              const selected = iconKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIconKey(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                      : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-[#C81E3A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="submit"
            disabled={busy}
            className="brand-btn inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'ذخیره تغییرات دسته‌بندی' : 'افزودن و ذخیره دسته‌بندی'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResetDefaults()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs text-neutral-600 dark:text-neutral-300 hover:border-[#C81E3A] cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            بازیابی پیش‌فرض‌ها
          </button>
        </div>
      </form>

      {/* Categories Table */}
      <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-x-auto">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h4 className="text-sm font-bold">
            فهرست دسته‌بندی‌های فعال ({formatNumberFa(categories.length)})
          </h4>
          <span className="text-xs text-neutral-500">حداکثر ۲۴ دسته‌بندی</span>
        </div>

        <table className="w-full text-sm text-right">
          <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
            <tr>
              <th className="py-3 px-4 font-medium">ترتیب</th>
              <th className="py-3 px-4 font-medium">نام دسته‌بندی</th>
              <th className="py-3 px-4 font-medium">توضیح کوتاه</th>
              <th className="py-3 px-4 font-medium">محصولات</th>
              <th className="py-3 px-4 font-medium">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {categories.map((cat, idx) => {
              const Icon = ICON_OPTIONS[cat.iconKey || 'tag']?.Icon || Tag;
              const pCount = countProductsIn(cat.name);
              const confirming = confirmDeleteId === cat.id;
              return (
                <tr key={cat.id}>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        onClick={() => void handleMove(idx, -1)}
                        className="p-1 rounded-lg border border-neutral-200 dark:border-neutral-700 disabled:opacity-30 cursor-pointer"
                        aria-label="انتقال به بالا"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === categories.length - 1}
                        onClick={() => void handleMove(idx, 1)}
                        className="p-1 rounded-lg border border-neutral-200 dark:border-neutral-700 disabled:opacity-30 cursor-pointer"
                        aria-label="انتقال به پایین"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-[#C81E3A]" />
                      </div>
                      <span className="font-bold text-neutral-900 dark:text-white">
                        {cat.name}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-500 max-w-xs">
                    {cat.description || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs tabular-nums">
                    {formatNumberFa(pCount)} کالا
                  </td>
                  <td className="py-3 px-4">
                    {confirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(cat)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          حذف شود
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[11px] cursor-pointer"
                        >
                          لغو
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(cat.id);
                            setName(cat.name);
                            setDescription(cat.description || '');
                            setIconKey(cat.iconKey || 'tag');
                          }}
                          className="p-1.5 text-neutral-500 hover:text-[#C81E3A] cursor-pointer"
                          aria-label="ویرایش دسته‌بندی"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || categories.length <= 1}
                          onClick={() => setConfirmDeleteId(cat.id)}
                          className="p-1.5 text-neutral-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                          aria-label="حذف دسته‌بندی"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
