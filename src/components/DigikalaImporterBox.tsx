import { useState } from 'react';
import { CheckCircle2, Download, Link2, Loader2, AlertCircle } from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { ProductAvailabilityLabel, ProductColor, ProductSpec } from '../types';

export interface ImportedDigikalaProduct {
  productId: string;
  sourceUrl: string;
  title: string;
  brand: string;
  category: string;
  price: number;
  compareAtPrice?: number;
  description: string;
  imageUrl: string;
  galleryUrls: string[];
  colors: ProductColor[];
  specs: ProductSpec[];
  stock: number;
  rating: number;
  availabilityLabel: ProductAvailabilityLabel;
}

interface DigikalaImporterBoxProps {
  onImported: (product: ImportedDigikalaProduct) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function DigikalaImporterBox({
  onImported,
  disabled = false,
  compact = false,
}: DigikalaImporterBoxProps) {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleImport = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError('لینک محصول یا شناسه dkp دیجیکالا را وارد کنید.');
      setSuccessMsg('');
      return;
    }

    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await fetch(apiUrl('/api/vendors/import-digikala'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const rawText = await res.text();
      let payload: { ok?: boolean; product?: ImportedDigikalaProduct; error?: string } = {};
      try {
        payload = JSON.parse(rawText) as typeof payload;
      } catch {
        payload = { error: `پاسخ نامعتبر از سرور (کد ${res.status})` };
      }

      if (!res.ok || !payload.product) {
        setError(payload.error || 'استخراج اطلاعات محصول از دیجیکالا انجام نشد.');
        return;
      }

      onImported(payload.product);
      setSuccessMsg(
        `اطلاعات «${payload.product.title.slice(0, 60)}${payload.product.title.length > 60 ? '...' : ''}» با موفقیت در فرم وارد شد.`
      );
    } catch {
      setError('برقراری ارتباط با سرویس استخراج اطلاعات ناموفق بود.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/50 ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-2.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-neutral-900 dark:text-white">
          <Link2 className="w-4 h-4 text-[#C81E3A] shrink-0" />
          <span>دریافت خودکار اطلاعات محصول از دیجیکالا</span>
        </div>
        <span className="text-[10px] text-neutral-500">
          پشتیبانی از لینک محصول یا شناسه dkp
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          dir="ltr"
          disabled={disabled || loading}
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value);
            if (error) setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleImport();
            }
          }}
          placeholder="https://www.digikala.com/product/dkp-12345678/ یا dkp-12345678"
          className="flex-1 px-3 py-2 text-xs font-mono-tabular text-left rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 disabled:opacity-60"
        />
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void handleImport()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#C81E3A] hover:bg-[#a91830] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>در حال دریافت...</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>استخراج و تکمیل خودکار</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <p className="flex items-start gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      )}
      {successMsg && (
        <p className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </p>
      )}
    </div>
  );
}
