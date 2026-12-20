import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Link2,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  IMAGE_PRESETS,
  formatBytes,
  optimizeImageFile,
  type ImagePreset,
  type OptimizedImageResult,
} from '../lib/imageOptimizer';
import { SafeImage } from './SafeImage';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  preset: ImagePreset;
  hint?: string;
  compact?: boolean;
  previewAspect?: 'square' | 'wide' | 'logo';
}

export function ImageUploadField({
  label,
  value,
  onChange,
  preset,
  hint,
  compact = false,
  previewAspect = 'square',
}: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<OptimizedImageResult | null>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);

  const config = IMAGE_PRESETS[preset];
  const acceptAttr = config.allowSvg
    ? 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'
    : 'image/png,image/jpeg,image/webp,image/gif';

  const handleFile = async (file?: File | null) => {
    if (!file) return;
    setError('');
    setProcessing(true);
    try {
      const result = await optimizeImageFile(file, preset);
      setStats(result);
      onChange(result.dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بهینه‌سازی تصویر.');
    } finally {
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const aspectCls =
    previewAspect === 'wide'
      ? 'h-24 w-40'
      : previewAspect === 'logo'
      ? 'h-16 w-16'
      : 'h-20 w-20';

  const isDataUrl = value.startsWith('data:');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-bold text-slate-700">{label}</label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUrlInput((s) => !s)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Link2 className="h-3 w-3" />
            {showUrlInput ? 'مخفی‌سازی لینک' : 'لینک مستقیم'}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setStats(null);
                setError('');
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 className="h-3 w-3" />
              حذف
            </button>
          )}
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`group relative flex ${
          compact ? 'flex-row items-center gap-3 p-2.5' : 'flex-col gap-3 p-3 sm:flex-row sm:items-center'
        } rounded-2xl border border-dashed transition ${
          dragging
            ? 'border-rose-500 bg-rose-50/70'
            : 'border-slate-300/90 bg-white/80 hover:border-slate-400 hover:bg-white'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={acceptAttr}
          onChange={(e) => void handleFile(e.target.files?.[0])}
          className="hidden"
        />

        {value ? (
          <div
            className={`${aspectCls} shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50`}
          >
            <SafeImage
              src={value}
              alt={label}
              className={`h-full w-full ${previewAspect === 'logo' ? 'object-contain p-1' : 'object-cover'}`}
            />
          </div>
        ) : (
          <div
            className={`${aspectCls} flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400`}
          >
            <UploadCloud className="h-6 w-6" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={processing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-600 disabled:opacity-60"
            >
              {processing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  در حال بهینه‌سازی...
                </>
              ) : (
                <>
                  <UploadCloud className="h-3.5 w-3.5" />
                  {value ? 'تعویض از حافظه دستگاه' : 'بارگذاری از دستگاه'}
                </>
              )}
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <Sparkles className="h-3 w-3" />
              بهینه‌سازی خودکار WebP
            </span>
          </div>

          <p className="text-[11px] text-slate-500">
            {hint || `${config.label} — تصویر را بکشید یا از گالری/دوربین انتخاب کنید.`}
          </p>

          {stats && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {formatBytes(stats.originalBytes)} ← {formatBytes(stats.optimizedBytes)}
              </span>
              {stats.savedPercent > 0 && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black text-emerald-800">
                  {stats.savedPercent}% کاهش حجم
                </span>
              )}
              <span className="text-slate-500" dir="ltr">
                {stats.width}×{stats.height}px
              </span>
            </div>
          )}

          {!stats && isDataUrl && (
            <p className="text-[11px] font-medium text-emerald-700">
              تصویر بهینه‌شده از حافظه دستگاه بارگذاری شده است.
            </p>
          )}
        </div>
      </div>

      {showUrlInput && (
        <input
          type="text"
          dir="ltr"
          value={isDataUrl ? '' : value}
          onChange={(e) => {
            setStats(null);
            setError('');
            onChange(e.target.value);
          }}
          placeholder="https://example.com/image.webp"
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none transition focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
        />
      )}

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
