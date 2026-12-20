export type ImagePreset = 'favicon' | 'logo' | 'product' | 'gallery' | 'banner' | 'og';

interface PresetConfig {
  maxWidth: number;
  maxHeight: number;
  targetMaxBytes: number;
  initialQuality: number;
  minQuality: number;
  allowSvg: boolean;
  label: string;
}

export const IMAGE_PRESETS: Record<ImagePreset, PresetConfig> = {
  favicon: {
    maxWidth: 128,
    maxHeight: 128,
    targetMaxBytes: 22 * 1024,
    initialQuality: 0.9,
    minQuality: 0.55,
    allowSvg: true,
    label: 'فاوآیکن (حداکثر ۱۲۸×۱۲۸)',
  },
  logo: {
    maxWidth: 280,
    maxHeight: 280,
    targetMaxBytes: 42 * 1024,
    initialQuality: 0.9,
    minQuality: 0.5,
    allowSvg: true,
    label: 'لوگو (حداکثر ۲۸۰×۲۸۰)',
  },
  product: {
    maxWidth: 960,
    maxHeight: 960,
    targetMaxBytes: 115 * 1024,
    initialQuality: 0.86,
    minQuality: 0.45,
    allowSvg: false,
    label: 'تصویر اصلی محصول (حداکثر ۹۶۰px)',
  },
  gallery: {
    maxWidth: 820,
    maxHeight: 820,
    targetMaxBytes: 70 * 1024,
    initialQuality: 0.82,
    minQuality: 0.42,
    allowSvg: false,
    label: 'تصویر گالری (حداکثر ۸۲۰px)',
  },
  banner: {
    maxWidth: 1280,
    maxHeight: 720,
    targetMaxBytes: 125 * 1024,
    initialQuality: 0.84,
    minQuality: 0.44,
    allowSvg: false,
    label: 'بنر عریض (حداکثر ۱۲۸۰px)',
  },
  og: {
    maxWidth: 1200,
    maxHeight: 630,
    targetMaxBytes: 120 * 1024,
    initialQuality: 0.84,
    minQuality: 0.45,
    allowSvg: false,
    label: 'پیش‌نمایش لینک (۱۲۰۰×۶۳۰)',
  },
};

export const IMAGE_URL_MAX_CHARS: Record<ImagePreset, number> = {
  favicon: 60000,
  logo: 90000,
  product: 200000,
  gallery: 130000,
  banner: 200000,
  og: 200000,
};

export interface OptimizedImageResult {
  dataUrl: string;
  originalBytes: number;
  optimizedBytes: number;
  width: number;
  height: number;
  mimeType: string;
  savedPercent: number;
}

const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const ALLOWED_RASTER_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${bytes} بایت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const base64 = dataUrl.slice(comma + 1);
  return Math.round((base64.length * 3) / 4);
}

function isSvgClean(svgText: string): boolean {
  const lower = svgText.toLowerCase();
  if (lower.includes('<script') || lower.includes('javascript:') || lower.includes('foreignobject')) {
    return false;
  }
  if (/\son[a-z]+\s*=/.test(lower)) {
    return false;
  }
  return lower.includes('<svg');
}

function supportsWebPEncode(): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    return canvas.toDataURL('image/webp', 0.8).startsWith('data:image/webp');
  } catch {
    return false;
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('خواندن فایل تصویر ناموفق بود. لطفاً تصویر سالم‌تری انتخاب کنید.'));
    };
    img.src = objectUrl;
  });
}

function calculateDimensions(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: maxW, height: maxH };
  const ratio = Math.min(1, maxW / srcW, maxH / srcH);
  return {
    width: Math.max(1, Math.round(srcW * ratio)),
    height: Math.max(1, Math.round(srcH * ratio)),
  };
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('خطا در خواندن فایل از حافظه دستگاه.'));
    reader.readAsDataURL(file);
  });
}

export async function optimizeImageFile(
  file: File,
  preset: ImagePreset
): Promise<OptimizedImageResult> {
  const config = IMAGE_PRESETS[preset];
  const maxChars = IMAGE_URL_MAX_CHARS[preset];

  if (!file) {
    throw new Error('هیچ فایلی انتخاب نشده است.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('حجم فایل بیشتر از ۱۵ مگابایت است. لطفاً تصویر کوچک‌تری انتخاب کنید.');
  }

  const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
  if (isSvg) {
    if (!config.allowSvg) {
      throw new Error('برای این بخش فقط فرمت‌های JPG، PNG یا WebP پشتیبانی می‌شود.');
    }
    const text = await file.text();
    if (!isSvgClean(text)) {
      throw new Error('فایل SVG انتخاب‌شده امن نیست یا ساختار معتبری ندارد.');
    }
    const dataUrl = await readAsDataUrl(file);
    if (dataUrl.length > maxChars) {
      throw new Error('حجم فایل SVG بیش از حد مجاز است.');
    }
    return {
      dataUrl,
      originalBytes: file.size,
      optimizedBytes: estimateDataUrlBytes(dataUrl),
      width: config.maxWidth,
      height: config.maxHeight,
      mimeType: 'image/svg+xml',
      savedPercent: 0,
    };
  }

  if (!ALLOWED_RASTER_TYPES.has(file.type.toLowerCase())) {
    throw new Error('فرمت تصویر پشتیبانی نمی‌شود. لطفاً JPG، PNG، WebP یا GIF انتخاب کنید.');
  }

  const img = await loadImageFromFile(file);
  const preferWebp = supportsWebPEncode();
  const targetMime = preferWebp ? 'image/webp' : 'image/jpeg';

  let { width, height } = calculateDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    config.maxWidth,
    config.maxHeight
  );

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('مرورگر امکان بهینه‌سازی تصویر را ندارد.');
  }

  const renderAttempt = (w: number, h: number, q: number): string => {
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL(targetMime, q);
  };

  let quality = config.initialQuality;
  let dataUrl = renderAttempt(width, height, quality);
  let optimizedBytes = estimateDataUrlBytes(dataUrl);

  // Adaptive quality stepping, then gentle resize down until within Firestore-safe budget
  let guard = 0;
  while ((optimizedBytes > config.targetMaxBytes || dataUrl.length > maxChars) && guard < 12) {
    guard += 1;
    if (quality > config.minQuality + 0.05) {
      quality = Math.max(config.minQuality, Number((quality - 0.09).toFixed(2)));
    } else if (width > 220 && height > 180) {
      width = Math.max(120, Math.round(width * 0.84));
      height = Math.max(120, Math.round(height * 0.84));
    } else {
      break;
    }
    dataUrl = renderAttempt(width, height, quality);
    optimizedBytes = estimateDataUrlBytes(dataUrl);
  }

  if (dataUrl.length > maxChars) {
    throw new Error('حتی پس از فشرده‌سازی، حجم تصویر بیش از سقف مجاز است. لطفاً تصویر ساده‌تری انتخاب کنید.');
  }

  const savedPercent =
    file.size > 0 ? Math.max(0, Math.round((1 - optimizedBytes / file.size) * 100)) : 0;

  return {
    dataUrl,
    originalBytes: file.size,
    optimizedBytes,
    width,
    height,
    mimeType: targetMime,
    savedPercent,
  };
}
