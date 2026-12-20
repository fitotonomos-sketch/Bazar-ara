import { useId } from 'react';
import type { SiteSettings } from '../types';

interface BrandLogoProps {
  siteSettings: Pick<SiteSettings, 'siteName' | 'logoUrl' | 'primaryColor' | 'secondaryColor'>;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  invert?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'h-9 w-9 rounded-xl', svg: 'h-5 w-5', title: 'text-base', sub: 'text-[10px]' },
  md: { box: 'h-11 w-11 rounded-2xl', svg: 'h-6 w-6', title: 'text-lg', sub: 'text-[11px]' },
  lg: { box: 'h-14 w-14 rounded-2xl', svg: 'h-8 w-8', title: 'text-2xl', sub: 'text-xs' },
};

export function BrandMarkIcon({
  primaryColor = '#C81E3A',
  secondaryColor = '#0F172A',
  className = 'h-6 w-6',
}: {
  primaryColor?: string;
  secondaryColor?: string;
  className?: string;
}) {
  const gradId = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`ba-grad-${gradId}`} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={primaryColor} />
          <stop offset="100%" stopColor={secondaryColor} />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill={`url(#ba-grad-${gradId})`} />
      <rect x="3" y="3" width="42" height="42" rx="12" stroke="white" strokeOpacity="0.24" strokeWidth="1.5" />
      <path
        d="M17.5 18.5V15.5C17.5 11.91 20.41 9 24 9C27.59 9 30.5 11.91 30.5 15.5V18.5"
        stroke="white"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M12.5 18.5H35.5L33.4 35.1C33.15 37.05 31.5 38.5 29.53 38.5H18.47C16.5 38.5 14.85 37.05 14.6 35.1L12.5 18.5Z"
        fill="white"
        fillOpacity="0.96"
      />
      <path
        d="M24 23L26.2 27.6L30.8 29.8L26.2 32L24 36.6L21.8 32L17.2 29.8L21.8 27.6L24 23Z"
        fill={primaryColor}
      />
    </svg>
  );
}

export function BrandLogo({
  siteSettings,
  size = 'md',
  showText = true,
  subtitle,
  invert = false,
  className = '',
}: BrandLogoProps) {
  const s = SIZE_MAP[size];
  const primary = siteSettings.primaryColor || '#C81E3A';
  const secondary = siteSettings.secondaryColor || '#0F172A';
  const siteName = siteSettings.siteName || 'بازارآرا';

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {siteSettings.logoUrl ? (
        <div
          className={`${s.box} relative shrink-0 overflow-hidden border border-black/10 bg-white shadow-sm`}
        >
          <img
            src={siteSettings.logoUrl}
            alt={siteName}
            className="h-full w-full object-contain p-0.5"
            decoding="async"
          />
        </div>
      ) : (
        <div className={`${s.box} relative shrink-0 overflow-hidden shadow-md`}>
          <BrandMarkIcon primaryColor={primary} secondaryColor={secondary} className="h-full w-full" />
        </div>
      )}
      {showText && (
        <div className="min-w-0 leading-tight">
          <div
            className={`truncate font-black tracking-tight ${s.title} ${
              invert ? 'text-white' : 'text-slate-900 dark:text-white'
            }`}
          >
            {siteName}
          </div>
          {subtitle && (
            <div
              className={`truncate font-medium ${s.sub} ${
                invert ? 'text-white/70' : 'text-slate-500 dark:text-neutral-400'
              }`}
            >
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
