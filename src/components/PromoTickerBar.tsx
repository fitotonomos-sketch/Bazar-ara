import { useMemo, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { PromotionCampaign } from '../types';
import { isCampaignActive } from '../lib/promotions';
import { resolveCampaignTheme } from '../lib/campaignThemes';
import { formatNumberFa, formatToman } from '../lib/format';

interface PromoTickerBarProps {
  enabled?: boolean;
  customText?: string;
  campaigns?: PromotionCampaign[];
  freeShippingThreshold?: number;
  onSelectCatalog?: () => void;
}

interface TickerItem {
  id: string;
  text: string;
  couponCode?: string;
  accentHex?: string;
}

export function PromoTickerBar({
  enabled = true,
  customText = '',
  campaigns = [],
  freeShippingThreshold = 1500000,
  onSelectCatalog,
}: PromoTickerBarProps) {
  const [dismissed, setDismissed] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');

  const items = useMemo<TickerItem[]>(() => {
    const list: TickerItem[] = [];

    const activeCampaigns = campaigns.filter((c) => isCampaignActive(c));
    for (const c of activeCampaigns) {
      const theme = resolveCampaignTheme(c);
      const discountLabel =
        c.type === 'percentage'
          ? `${formatNumberFa(c.value)}٪ تخفیف`
          : `${formatToman(c.value)} تخفیف`;
      const text = c.bannerText?.trim() || `${c.name} — ${discountLabel}`;
      list.push({
        id: `cmp-${c.id}`,
        text,
        couponCode: c.couponCode?.trim() || undefined,
        accentHex: theme.accentHex,
      });
    }

    const extraLines = customText
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean)
      .slice(0, 6);
    extraLines.forEach((line, idx) => {
      list.push({
        id: `custom-${idx}`,
        text: line,
      });
    });

    if (freeShippingThreshold > 0) {
      list.push({
        id: 'free-ship',
        text: `ارسال رایگان سفارش‌های بالای ${formatToman(freeShippingThreshold)}`,
      });
    }

    return list;
  }, [campaigns, customText, freeShippingThreshold]);

  if (!enabled || dismissed || items.length === 0) return null;

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  // Duplicate items once for seamless infinite RTL marquee scroll
  const loopItems = [...items, ...items];

  return (
    <div
      role="region"
      aria-label="اعلان‌های ویژه و کمپین‌های فعال"
      className="relative bg-[#0E1117] text-white border-b border-white/10"
    >
      <div className="max-w-[1600px] mx-auto flex items-center h-10 px-3 sm:px-4 gap-3">
        <div className="promo-marquee-viewport flex-1 min-w-0">
          <div className="promo-marquee-track items-center">
            {loopItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="inline-flex items-center gap-3 pl-8 shrink-0 text-[11px] sm:text-xs font-medium text-neutral-100 whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.accentHex || 'var(--brand-gold)' }}
                />
                <button
                  type="button"
                  onClick={onSelectCatalog}
                  className="min-h-[28px] inline-flex items-center px-1 hover:text-[#F3D078] transition-colors cursor-pointer"
                >
                  {item.text}
                </button>
                {item.couponCode && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.couponCode!)}
                    title={`کپی کد ${item.couponCode}`}
                    className="min-h-[28px] inline-flex items-center gap-1 rounded-md border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-mono-tabular font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer"
                    dir="ltr"
                  >
                    {copiedCode === item.couponCode ? (
                      <>
                        <Check className="w-2.5 h-2.5 text-emerald-300" />
                        <span>کپی شد</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-2.5 h-2.5 opacity-80" />
                        <span>{item.couponCode}</span>
                      </>
                    )}
                  </button>
                )}
                <span aria-hidden="true" className="text-white/25 pr-3">
                  ·
                </span>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="بستن نوار اعلان ویژه"
          className="shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
