import { useState } from 'react';
import { Layers, Palette, Plus, Ruler, Tag, Trash2, X } from 'lucide-react';
import type { ProductAvailabilityLabel, ProductColor, ProductSpec } from '../types';
import { ImageUploadField } from './ImageUploadField';

const QUICK_LABELS = ['پیشنهاد ویژه', 'ارسال فوری', 'جدید', 'گارانتی اصالت', 'پرفروش', 'تعداد محدود'];
const QUICK_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '۳۸', '۳۹', '۴۰', '۴۱', '۴۲', '۴۳', 'تک‌سایز'];

interface ProductVariantEditorProps {
  availabilityLabel: ProductAvailabilityLabel;
  onAvailabilityChange: (v: ProductAvailabilityLabel) => void;
  customLabels: string[];
  onCustomLabelsChange: (v: string[]) => void;
  colors: ProductColor[];
  onColorsChange: (v: ProductColor[]) => void;
  sizes: string[];
  onSizesChange: (v: string[]) => void;
  specs: ProductSpec[];
  onSpecsChange: (v: ProductSpec[]) => void;
  galleryUrls: string[];
  onGalleryUrlsChange: (v: string[]) => void;
}

export function ProductVariantEditor({
  availabilityLabel,
  onAvailabilityChange,
  customLabels,
  onCustomLabelsChange,
  colors,
  onColorsChange,
  sizes,
  onSizesChange,
  specs,
  onSpecsChange,
  galleryUrls,
  onGalleryUrlsChange,
}: ProductVariantEditorProps) {
  const [labelDraft, setLabelDraft] = useState('');
  const [colorName, setColorName] = useState('');
  const [colorHex, setColorHex] = useState('#111827');
  const [sizeDraft, setSizeDraft] = useState('');
  const [specTitle, setSpecTitle] = useState('');
  const [specValue, setSpecValue] = useState('');
  const [galleryDraft, setGalleryDraft] = useState('');

  const addLabel = (raw: string) => {
    const clean = raw.trim().slice(0, 28);
    if (!clean || customLabels.length >= 4 || customLabels.includes(clean)) return;
    onCustomLabelsChange([...customLabels, clean]);
    setLabelDraft('');
  };

  const addColor = () => {
    const name = colorName.trim().slice(0, 28);
    if (!name || colors.length >= 12) return;
    if (colors.some((c) => c.name === name && c.hex.toLowerCase() === colorHex.toLowerCase())) return;
    onColorsChange([...colors, { name, hex: colorHex }]);
    setColorName('');
  };

  const addSize = (raw: string) => {
    const clean = raw.trim().slice(0, 20);
    if (!clean || sizes.length >= 12 || sizes.includes(clean)) return;
    onSizesChange([...sizes, clean]);
    setSizeDraft('');
  };

  const addSpec = () => {
    const title = specTitle.trim().slice(0, 60);
    const value = specValue.trim().slice(0, 240);
    if (!title || !value || specs.length >= 20) return;
    onSpecsChange([...specs, { title, value }]);
    setSpecTitle('');
    setSpecValue('');
  };

  const addGalleryImage = (url: string) => {
    const clean = url.trim();
    if (!clean || galleryUrls.length >= 4 || galleryUrls.includes(clean)) return;
    onGalleryUrlsChange([...galleryUrls, clean]);
    setGalleryDraft('');
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4">
      <div className="flex items-center gap-2 border-b border-slate-200/80 pb-2.5">
        <Layers className="h-4 w-4 text-rose-600" />
        <h4 className="text-sm font-black text-slate-900">
          برچسب وضعیت، رنگ‌بندی، سایز، مشخصات دقیق و گالری محصول
        </h4>
      </div>

      {/* Availability & Custom Labels */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-700">برچسب وضعیت موجودی</label>
          <select
            value={availabilityLabel}
            onChange={(e) => onAvailabilityChange(e.target.value as ProductAvailabilityLabel)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
          >
            <option value="in_stock">موجود (آماده فروش)</option>
            <option value="out_of_stock">ناموجود (عدم امکان سفارش)</option>
            <option value="coming_soon">به‌زودی (نمایش بدون خرید)</option>
            <option value="preorder">پیش‌فروش (ثبت سفارش)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Tag className="h-3.5 w-3.5 text-rose-600" />
            برچسب‌های سفارشی (حداکثر ۴ مورد)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addLabel(labelDraft);
                }
              }}
              placeholder="مثلاً: ارسال فوری"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
            />
            <button
              type="button"
              onClick={() => addLabel(labelDraft)}
              disabled={customLabels.length >= 4}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-600 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              افزودن
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {QUICK_LABELS.filter((q) => !customLabels.includes(q)).slice(0, 5).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => addLabel(q)}
                disabled={customLabels.length >= 4}
                className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-40"
              >
                + {q}
              </button>
            ))}
          </div>
          {customLabels.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {customLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-bold text-white"
                >
                  {lbl}
                  <button
                    type="button"
                    onClick={() => onCustomLabelsChange(customLabels.filter((l) => l !== lbl))}
                    className="text-white/70 hover:text-rose-300"
                    aria-label={`حذف ${lbl}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Colors */}
      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Palette className="h-3.5 w-3.5 text-rose-600" />
          رنگ‌بندی اختیاری (در صورت وجود — حداکثر ۱۲ رنگ)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="color"
            value={colorHex}
            onChange={(e) => setColorHex(e.target.value)}
            className="h-9 w-12 cursor-pointer rounded-xl border border-slate-200 bg-white p-0.5"
            aria-label="انتخاب کد رنگ"
          />
          <input
            type="text"
            value={colorName}
            onChange={(e) => setColorName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addColor();
              }
            }}
            placeholder="نام رنگ (مثلاً: مشکی مات، سرمه‌ای)"
            className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
          />
          <button
            type="button"
            onClick={addColor}
            disabled={colors.length >= 12}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-600 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            افزودن رنگ
          </button>
        </div>
        {colors.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {colors.map((c, idx) => (
              <span
                key={`${c.name}-${c.hex}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-black/15"
                  style={{ backgroundColor: c.hex }}
                />
                {c.name}
                <button
                  type="button"
                  onClick={() => onColorsChange(colors.filter((_, i) => i !== idx))}
                  className="text-slate-400 hover:text-rose-600"
                  aria-label={`حذف رنگ ${c.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Sizes */}
      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Ruler className="h-3.5 w-3.5 text-rose-600" />
          سایز / اندازه اختیاری (در صورت وجود — حداکثر ۱۲ مورد)
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={sizeDraft}
            onChange={(e) => setSizeDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addSize(sizeDraft);
              }
            }}
            placeholder="مثلاً: L، ۴۲، ۵۰×۷۰ سانتی‌متر یا ۲۵۶GB"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500"
          />
          <button
            type="button"
            onClick={() => addSize(sizeDraft)}
            disabled={sizes.length >= 12}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-600 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            افزودن
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_SIZES.filter((s) => !sizes.includes(s)).slice(0, 8).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addSize(s)}
              disabled={sizes.length >= 12}
              className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-40"
            >
              + {s}
            </button>
          ))}
        </div>
        {sizes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {sizes.map((s) => (
              <span
                key={s}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800"
              >
                {s}
                <button
                  type="button"
                  onClick={() => onSizesChange(sizes.filter((x) => x !== s))}
                  className="text-slate-400 hover:text-rose-600"
                  aria-label={`حذف سایز ${s}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Structured Specs */}
      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <label className="text-xs font-bold text-slate-700">
          جزئیات و مشخصات با عنوان و توضیحات (حداکثر ۲۰ ردیف)
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={specTitle}
            onChange={(e) => setSpecTitle(e.target.value)}
            placeholder="عنوان (مثلاً: جنس بدنه)"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500 sm:col-span-4"
          />
          <input
            type="text"
            value={specValue}
            onChange={(e) => setSpecValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addSpec();
              }
            }}
            placeholder="توضیح یا مقدار (مثلاً: آلومینیوم آنادایزشده ضدخش)"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500 sm:col-span-6"
          />
          <button
            type="button"
            onClick={addSpec}
            disabled={specs.length >= 20}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-600 disabled:opacity-40 sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            درج
          </button>
        </div>
        {specs.length > 0 && (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {specs.map((row, idx) => (
              <div
                key={`${row.title}-${idx}`}
                className="flex items-start justify-between gap-3 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 grid grid-cols-1 gap-1 sm:grid-cols-3">
                  <span className="font-bold text-slate-700">{row.title}</span>
                  <span className="text-slate-600 sm:col-span-2">{row.value}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSpecsChange(specs.filter((_, i) => i !== idx))}
                  className="shrink-0 text-slate-400 hover:text-rose-600"
                  aria-label={`حذف ${row.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Extra Gallery Images */}
      <div className="space-y-2 border-t border-slate-200/70 pt-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-slate-700">
            گالری تصاویر اضافی محصول ({galleryUrls.length}/۴)
          </label>
        </div>
        {galleryUrls.length > 0 && (
          <div className="flex flex-wrap gap-2.5">
            {galleryUrls.map((url, idx) => (
              <div
                key={`${idx}-${url.slice(0, 24)}`}
                className="relative h-20 w-20 overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <img src={url} alt={`گالری ${idx + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => onGalleryUrlsChange(galleryUrls.filter((_, i) => i !== idx))}
                  className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow"
                  aria-label="حذف تصویر گالری"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        {galleryUrls.length < 4 && (
          <ImageUploadField
            label="افزودن تصویر به گالری"
            value={galleryDraft}
            onChange={(url) => {
              if (url) {
                addGalleryImage(url);
              } else {
                setGalleryDraft('');
              }
            }}
            preset="gallery"
            compact
            hint="تصویر با سیستم داخلی فشرده شده و به گالری اضافه می‌شود."
          />
        )}
      </div>
    </div>
  );
}
