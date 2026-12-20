import type { Product, PromotionCampaign } from '../types';

export interface ProductPricing {
  originalPrice: number;
  finalPrice: number;
  discountAmount: number;
  discountPercent: number;
  campaign?: PromotionCampaign;
}

export function isCampaignActive(campaign: PromotionCampaign, now = Date.now()): boolean {
  if (campaign.active === false) return false;
  if (campaign.usageLimit && Number(campaign.usedCount || 0) >= campaign.usageLimit) return false;
  const startsAt = campaign.startsAt ? Date.parse(campaign.startsAt) : Number.NaN;
  const endsAt = campaign.endsAt ? Date.parse(campaign.endsAt) : Number.NaN;
  if (Number.isFinite(startsAt) && startsAt > now) return false;
  if (Number.isFinite(endsAt) && endsAt < now) return false;
  return Number(campaign.value) > 0;
}

export function campaignMatchesProduct(campaign: PromotionCampaign, product: Product): boolean {
  switch (campaign.scope) {
    case 'category':
      return Boolean(campaign.category) && product.category === campaign.category;
    case 'store':
      return Boolean(campaign.storeId) && product.storeId === campaign.storeId;
    case 'products':
      return Array.isArray(campaign.productIds) && campaign.productIds.includes(product.id);
    default:
      return true;
  }
}

function getCampaignSavings(price: number, campaign: PromotionCampaign): number {
  if (price <= 0) return 0;
  const raw = campaign.type === 'percentage'
    ? (price * Math.min(90, Math.max(0, Number(campaign.value) || 0))) / 100
    : Math.min(price, Math.max(0, Number(campaign.value) || 0));
  return Math.max(0, Math.min(price, Math.round(raw)));
}

export function getProductPricing(
  product: Product,
  campaigns: PromotionCampaign[] = [],
  couponCode = '',
  cartSubtotal = Number.POSITIVE_INFINITY
): ProductPricing {
  const basePrice = Math.max(0, Number(product.price) || 0);
  const code = couponCode.trim().toLocaleUpperCase();
  const eligible = campaigns.filter((campaign) => {
    if (!isCampaignActive(campaign) || !campaignMatchesProduct(campaign, product)) return false;
    if (campaign.couponCode?.trim()) {
      if (!code || campaign.couponCode.trim().toLocaleUpperCase() !== code) return false;
      if (cartSubtotal < Number(campaign.minimumOrderAmount || 0)) return false;
    } else if (code) {
      // A supplied code does not disable automatic campaigns.
      return true;
    }
    return true;
  });

  let best: PromotionCampaign | undefined;
  let bestSavings = 0;
  for (const campaign of eligible) {
    const savings = getCampaignSavings(basePrice, campaign);
    if (savings > bestSavings) {
      best = campaign;
      bestSavings = savings;
    }
  }

  const existingReference = Number(product.compareAtPrice) > basePrice
    ? Number(product.compareAtPrice)
    : basePrice;
  const finalPrice = Math.max(0, basePrice - bestSavings);
  const referencePrice = Math.max(existingReference, finalPrice);
  const totalSavings = Math.max(0, referencePrice - finalPrice);
  return {
    originalPrice: referencePrice,
    finalPrice,
    discountAmount: totalSavings,
    discountPercent: referencePrice > 0 ? Math.round((totalSavings / referencePrice) * 100) : 0,
    campaign: best,
  };
}

export function findCouponCampaign(
  campaigns: PromotionCampaign[],
  code: string,
  cartSubtotal: number
): PromotionCampaign | undefined {
  const normalized = code.trim().toLocaleUpperCase();
  if (!normalized) return undefined;
  return campaigns.find((campaign) =>
    isCampaignActive(campaign) &&
    Boolean(campaign.couponCode) &&
    campaign.couponCode!.trim().toLocaleUpperCase() === normalized &&
    cartSubtotal >= Number(campaign.minimumOrderAmount || 0)
  );
}
