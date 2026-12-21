import type { CSSProperties } from 'react';
import type { CampaignTheme, PromotionCampaign } from '../types';

export interface CampaignThemePreset {
  id: CampaignTheme;
  label: string;
  description: string;
  swatch: string;
  defaultAccent: string;
  defaultSecondary: string;
  isDark: boolean;
}

export const CAMPAIGN_THEME_PRESETS: CampaignThemePreset[] = [
  {
    id: 'crimson',
    label: 'زرشکی جشنواره',
    description: 'مناسب شب یلدا و فروش‌های ویژه',
    swatch: 'bg-gradient-to-br from-[#6D0D20] to-[#C81E3A]',
    defaultAccent: '#C81E3A',
    defaultSecondary: '#6D0D20',
    isDark: true,
  },
  {
    id: 'sapphire',
    label: 'سرمه‌ای منطقه آزاد',
    description: 'مناسب واردات مستقیم و برندها',
    swatch: 'bg-gradient-to-br from-[#0D2149] to-[#2563EB]',
    defaultAccent: '#2563EB',
    defaultSecondary: '#0D2149',
    isDark: true,
  },
  {
    id: 'emerald',
    label: 'زمردی بهاری',
    description: 'مناسب عید، تخفیف نقدی و ارسال رایگان',
    swatch: 'bg-gradient-to-br from-[#06382E] to-[#0D9488]',
    defaultAccent: '#0D9488',
    defaultSecondary: '#06382E',
    isDark: true,
  },
  {
    id: 'obsidian',
    label: 'مشکی و طلایی لوکس',
    description: 'مناسب کالاهای پرچم‌دار و کلکسیونی',
    swatch: 'bg-gradient-to-br from-[#0B0D13] to-[#B8860B]',
    defaultAccent: '#C8A24A',
    defaultSecondary: '#0B0D13',
    isDark: true,
  },
  {
    id: 'amber',
    label: 'کهربایی برنزی',
    description: 'مناسب حراج آخر فصل و پیشنهاد محدود',
    swatch: 'bg-gradient-to-br from-[#4D2E05] to-[#D97706]',
    defaultAccent: '#D97706',
    defaultSecondary: '#4D2E05',
    isDark: true,
  },
  {
    id: 'glass',
    label: 'شیشه‌ای روشن',
    description: 'مینیمال و هماهنگ با تم پیش‌فرض سایت',
    swatch: 'bg-gradient-to-br from-neutral-100 to-neutral-300',
    defaultAccent: '#C81E3A',
    defaultSecondary: '#E5E7EB',
    isDark: false,
  },
  {
    id: 'custom',
    label: 'رنگ سفارشی',
    description: 'انتخاب دقیق دو رنگ دلخواه',
    swatch: 'bg-gradient-to-br from-[#C81E3A] via-[#7C3AED] to-[#0EA5E9]',
    defaultAccent: '#C81E3A',
    defaultSecondary: '#1E293B',
    isDark: true,
  },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: string | undefined): boolean {
  return Boolean(value && HEX_RE.test(value.trim()));
}

export function sanitizeHexColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  return HEX_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastingTextColor(hex: string): '#FFFFFF' | '#111827' {
  if (!isValidHexColor(hex)) return '#FFFFFF';
  return getRelativeLuminance(hex) > 0.45 ? '#111827' : '#FFFFFF';
}

export interface ResolvedCampaignTheme {
  id: CampaignTheme;
  label: string;
  isDark: boolean;
  accentHex: string;
  secondaryHex: string;
  accentTextHex: '#FFFFFF' | '#111827';
  surfaceStyle: CSSProperties;
  badgeStyle: CSSProperties;
  noteStyle: CSSProperties;
  cardBorderStyle?: CSSProperties;
  ctaStyle: CSSProperties;
  swatchStyle: CSSProperties;
}

const PRESET_MAP = new Map<CampaignTheme, CampaignThemePreset>(
  CAMPAIGN_THEME_PRESETS.map((preset) => [preset.id, preset])
);

export function resolveCampaignTheme(
  campaign?: Pick<PromotionCampaign, 'theme' | 'accentColor' | 'secondaryColor' | 'id' | 'name'>
): ResolvedCampaignTheme {
  let themeId: CampaignTheme = campaign?.theme && PRESET_MAP.has(campaign.theme)
    ? campaign.theme
    : 'emerald';

  if (!campaign?.theme) {
    const hint = `${campaign?.id || ''} ${campaign?.name || ''}`.toLowerCase();
    if (hint.includes('yalda') || hint.includes('یلدا')) themeId = 'crimson';
    else if (hint.includes('free-zone') || hint.includes('freezone') || hint.includes('منطقه آزاد')) {
      themeId = 'sapphire';
    } else if (hint.includes('luxury') || hint.includes('لوکس')) {
      themeId = 'obsidian';
    } else {
      themeId = 'crimson';
    }
  }

  const preset = PRESET_MAP.get(themeId) || CAMPAIGN_THEME_PRESETS[0];
  const accentHex = themeId === 'custom'
    ? sanitizeHexColor(campaign?.accentColor, preset.defaultAccent)
    : sanitizeHexColor(campaign?.accentColor, preset.defaultAccent);
  const secondaryHex = themeId === 'custom'
    ? sanitizeHexColor(campaign?.secondaryColor, preset.defaultSecondary)
    : sanitizeHexColor(campaign?.secondaryColor, preset.defaultSecondary);

  const avgLum = (getRelativeLuminance(accentHex) + getRelativeLuminance(secondaryHex)) / 2;
  const isDark = themeId === 'glass' ? false : themeId === 'custom' ? avgLum < 0.42 : preset.isDark;
  const accentTextHex = getContrastingTextColor(accentHex);

  if (themeId === 'glass') {
    return {
      id: themeId,
      label: preset.label,
      isDark: false,
      accentHex,
      secondaryHex,
      accentTextHex,
      surfaceStyle: {
        background: `linear-gradient(135deg, color-mix(in srgb, ${accentHex} 8%, #FFFFFF) 0%, #FFFFFF 55%, color-mix(in srgb, ${accentHex} 5%, #F8FAFC) 100%)`,
        borderColor: `color-mix(in srgb, ${accentHex} 24%, transparent)`,
      },
      badgeStyle: {
        backgroundColor: accentHex,
        color: accentTextHex,
      },
      noteStyle: {
        color: accentHex,
      },
      cardBorderStyle: {
        borderColor: `color-mix(in srgb, ${accentHex} 22%, transparent)`,
      },
      ctaStyle: {
        backgroundColor: accentHex,
        color: accentTextHex,
      },
      swatchStyle: {
        background: `linear-gradient(135deg, #F3F4F6, ${accentHex})`,
      },
    };
  }

  return {
    id: themeId,
    label: preset.label,
    isDark,
    accentHex,
    secondaryHex,
    accentTextHex,
    surfaceStyle: {
      background: `linear-gradient(135deg, ${secondaryHex} 0%, color-mix(in srgb, ${secondaryHex} 55%, ${accentHex}) 52%, color-mix(in srgb, ${accentHex} 88%, #000000) 100%)`,
      borderColor: `color-mix(in srgb, ${accentHex} 38%, rgba(255,255,255,0.22))`,
      color: isDark ? '#FFFFFF' : '#111827',
    },
    badgeStyle: {
      backgroundColor: accentHex,
      color: accentTextHex,
    },
    noteStyle: {
      color: accentHex,
    },
    cardBorderStyle: {
      ['--campaign-accent' as string]: accentHex,
    },
    ctaStyle: isDark
      ? {
          backgroundColor: themeId === 'obsidian' ? '#F3D078' : '#FFFFFF',
          color: themeId === 'obsidian' ? '#0B0D13' : secondaryHex,
        }
      : {
          backgroundColor: '#111827',
          color: '#FFFFFF',
        },
    swatchStyle: {
      background: `linear-gradient(135deg, ${secondaryHex}, ${accentHex})`,
    },
  };
}
