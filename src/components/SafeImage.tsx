import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { isSafeImageUrl } from '../lib/format';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  priority?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  priority = false,
  width,
  height,
  sizes,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(priority);

  useEffect(() => {
    setFailed(false);
    setLoaded(priority);
  }, [src, priority]);

  if (!src || !isSafeImageUrl(src) || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-neutral-100 via-neutral-50 to-neutral-200 dark:from-neutral-800 dark:via-neutral-900 dark:to-neutral-800 text-neutral-400 dark:text-neutral-500 p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-8 h-8 mb-2 opacity-60" />
        <span className="text-xs font-medium line-clamp-2">{fallbackLabel || alt}</span>
      </div>
    );
  }

  const isLocalJpg = /^\/images\/[^?]+\.jpe?g$/i.test(src);
  const webpSrc = isLocalJpg ? src.replace(/\.jpe?g$/i, '.webp') : null;
  const isLocalProd = /^\/images\/prod_[^?]+\.jpe?g$/i.test(src);
  const webpSrcSet =
    isLocalProd && webpSrc
      ? `${webpSrc.replace(/\.webp$/i, '-480.webp')} 480w, ${webpSrc.replace(/\.webp$/i, '-640.webp')} 640w, ${webpSrc} 960w`
      : webpSrc;

  const imgEl = (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding={priority ? 'sync' : 'async'}
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`${className} ${priority ? 'opacity-100' : `transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}`}
    />
  );

  if (webpSrcSet) {
    return (
      <picture className="contents">
        <source srcSet={webpSrcSet} type="image/webp" sizes={sizes} />
        {imgEl}
      </picture>
    );
  }

  return imgEl;
}
