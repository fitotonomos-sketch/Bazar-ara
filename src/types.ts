export type UserRole = 'customer' | 'vendor_admin' | 'super_admin';

export interface VendorLimits {
  maxProducts?: number;
  maxFeaturedProducts?: number;
  maxDiscountPercent?: number;
  maxStockPerProduct?: number;
  maxDailyAiRequests?: number;
  maxImagesPerProduct?: number;
  canEditPrices?: boolean;
  canDeleteProducts?: boolean;
  canPublishDirectly?: boolean;
  canViewCustomerPhone?: boolean;
  canImportFromDigikala?: boolean;
  customCommissionRate?: number;
  credentialNote?: string;
}

export interface AdminMember extends VendorLimits {
  uid: string;
  email: string;
  name: string;
  role: 'super_admin' | 'vendor_admin';
  vendorId?: string;
  username?: string;
  inviteId?: string;
  status: 'active' | 'suspended';
  canManageProducts?: boolean;
  canManageOrders?: boolean;
  canUseAi?: boolean;
  canManageBranding?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VendorInvite extends VendorLimits {
  id: string;
  email: string;
  username?: string;
  name: string;
  vendorId: string;
  storeName: string;
  status: 'active' | 'suspended';
  authUid?: string;
  hasPasswordAuth?: boolean;
  canManageProducts?: boolean;
  canManageOrders?: boolean;
  canUseAi?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VendorHandle {
  username: string;
  email: string;
  status: 'active' | 'suspended';
  role: 'vendor_admin';
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  vendorId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  address?: string;
  postalCode?: string;
  updatedAt?: unknown;
}

export interface Store {
  id: string;
  name: string;
  slug: string;
  ownerUid: string;
  ownerEmail?: string;
  description?: string;
  logoUrl?: string;
  bannerUrl?: string;
  category: string;
  status: 'active' | 'pending' | 'suspended';
  commissionRate: number;
  rating: number;
  salesCount: number;
  city?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductColor {
  name: string;
  hex: string;
}

export interface ProductSpec {
  title: string;
  value: string;
}

export type ProductAvailabilityLabel = 'in_stock' | 'out_of_stock' | 'coming_soon' | 'preorder';

export interface Product {
  id: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  title: string;
  slug: string;
  category: string;
  brand?: string;
  price: number;
  compareAtPrice?: number;
  stock: number;
  imageUrl: string;
  galleryUrls?: string[];
  colors?: ProductColor[];
  sizes?: string[];
  specs?: ProductSpec[];
  availabilityLabel?: ProductAvailabilityLabel;
  customLabels?: string[];
  description: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  status: 'published' | 'draft';
  featured: boolean;
  rating: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}


export type CampaignTheme =
  | 'obsidian'
  | 'crimson'
  | 'emerald'
  | 'sapphire'
  | 'amber'
  | 'glass'
  | 'custom';

export interface PromotionCampaign {
  id: string;
  name: string;
  description?: string;
  type: 'percentage' | 'fixed';
  value: number;
  scope: 'all' | 'category' | 'store' | 'products';
  category?: string;
  storeId?: string;
  productIds?: string[];
  couponCode?: string;
  minimumOrderAmount?: number;
  usageLimit?: number;
  usedCount?: number;
  startsAt?: string;
  endsAt?: string;
  bannerText?: string;
  theme?: CampaignTheme;
  accentColor?: string;
  secondaryColor?: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SeoMetaEntry {
  title?: string;
  description?: string;
  keywords?: string;
  ogTitle?: string;
  ogDescription?: string;
}

export interface OrderItem {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  storeId: string;
  storeName: string;
  imageUrl: string;
  selectedColor?: string;
  selectedSize?: string;
}

export interface Order {
  id: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  postalCode?: string;
  items: OrderItem[];
  storeIds: string[];
  totalAmount: number;
  paymentMethod: 'gateway' | 'cod';
  paymentGateway: 'zarinpal' | 'idpay' | 'payping' | 'sadad' | 'cod';
  paymentStatus: 'pending' | 'paid' | 'failed';
  trackingCode: string;
  promotionCode?: string;
  promotionCampaignId?: string;
  promotionCampaignIds?: string[];
  discountAmount?: number;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VendorApplication {
  id: string;
  applicantUid: string;
  applicantName: string;
  storeName: string;
  storeCategory: string;
  phone: string;
  email: string;
  city?: string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote?: string;
  managerMessage?: string;
  assignedUsername?: string;
  assignedPassword?: string;
  assignedStoreId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteCategory {
  id: string;
  name: string;
  description?: string;
  iconKey?: string;
}

export type CustomSectionTheme =
  | 'obsidian'
  | 'crimson'
  | 'emerald'
  | 'sapphire'
  | 'amber'
  | 'glass';

export type CustomSectionLayout = 'grid' | 'banner_grid' | 'spotlight';

export type CustomSectionFilterMode =
  | 'manual'
  | 'category'
  | 'discount'
  | 'label'
  | 'featured';

export interface CustomSection {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  bannerUrl?: string;
  theme: CustomSectionTheme;
  layout: CustomSectionLayout;
  filterMode: CustomSectionFilterMode;
  category?: string;
  labelKeyword?: string;
  minDiscount?: number;
  productIds?: string[];
  ctaText?: string;
  ctaCategory?: string;
  ctaUrl?: string;
  countdownEnd?: string;
  active: boolean;
  order: number;
}

export interface SiteSettings {
  siteName: string;
  siteTagline?: string;
  faviconUrl?: string;
  logoUrl?: string;
  heroBannerUrl?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  heroCtaText?: string;
  secondaryBannerUrl?: string;
  secondaryBannerTitle?: string;
  secondaryBannerSubtitle?: string;
  secondaryBannerCtaText?: string;
  catalogTitle?: string;
  navProductsLabel?: string;
  navStoresLabel?: string;
  navSellLabel?: string;
  navAiLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  glassEffectEnabled?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
  canonicalUrl?: string;
  categories?: SiteCategory[];
  customSections?: CustomSection[];
  sectionSeo?: Record<string, SeoMetaEntry>;
  categorySeo?: Record<string, SeoMetaEntry>;
  campaigns?: PromotionCampaign[];
  googleSiteVerification?: string;
  enamadCode?: string;
  enamadVerifyUrl?: string;
  enamadLogoUrl?: string;
  samandehiCode?: string;
  samandehiVerifyUrl?: string;
  samandehiLogoUrl?: string;
  enamadEnabled?: boolean;
  samandehiEnabled?: boolean;
  paymentEnabled?: boolean;
  smsEnabled?: boolean;
  telegramEnabled?: boolean;
  vendorSignupEnabled?: boolean;
  showSecondaryBanner?: boolean;
  showUtilityBar?: boolean;
  promoTickerEnabled?: boolean;
  promoTickerText?: string;
  darkModeAllowed?: boolean;
  defaultTheme?: 'light' | 'dark' | 'system';
  forceTheme?: boolean;
  defaultCommissionRate?: number;
  taxRatePercent?: number;
  aiEnabled?: boolean;
  aiTitle?: string;
  aiSubtitle?: string;
  aiWelcomeMessage?: string;
  aiQuickPrompts?: string[];
  aiMaxPromptLength?: number;
  aiDailyLimit?: number;
  aiModesShoppingEnabled?: boolean;
  aiModesCopyEnabled?: boolean;
  aiModesSeoEnabled?: boolean;
  aiModesInsightEnabled?: boolean;
  freeShippingThreshold?: number;
  footerAbout?: string;
  footerCopyright?: string;
  footerSignatureText?: string;
  footerSignatureUrl?: string;
  contactPhone?: string;
  contactEmail?: string;
  socialTelegram?: string;
  socialInstagram?: string;
  updatedAt?: unknown;
}

export type AiProviderId = 'gemini' | 'openai' | 'openrouter' | 'custom';

export interface IntegrationConfig {
  paymentEnabled?: boolean;
  paymentProvider: 'zarinpal' | 'idpay' | 'payping' | 'sadad';
  paymentSandbox?: boolean;
  paymentCallbackUrl?: string;
  codEnabled?: boolean;
  smsEnabled?: boolean;
  smsProvider: 'kavenegar' | 'melipayamak' | 'smsir';
  smsSenderLine?: string;
  smsOrderConfirmation?: boolean;
  smsOrderShipped?: boolean;
  telegramEnabled?: boolean;
  telegramAdminChatId?: string;
  telegramNotifyNewOrder?: boolean;
  telegramNotifyNewVendor?: boolean;
  telegramNotifyLowStock?: boolean;
  aiAdvisorEnabled?: boolean;
  aiActiveProvider?: AiProviderId;
  aiGeminiModel?: string;
  aiOpenAiModel?: string;
  aiOpenRouterModel?: string;
  aiCustomModel?: string;
  aiCustomBaseUrl?: string;
  aiFallbackToGemini?: boolean;
  aiMaxPromptLength?: number;
  aiDailyLimitPerUser?: number;
  aiRequestCooldownSec?: number;
  aiSystemPromptShopping?: string;
  aiSystemPromptCopy?: string;
  aiSystemPromptSeo?: string;
  aiSystemPromptInsight?: string;
  updatedAt?: unknown;
}

export interface IntegrationStatus {
  gemini: boolean;
  openai: boolean;
  openrouter: boolean;
  customAi: boolean;
  telegram: boolean;
  zarinpal: boolean;
  kavenegar: boolean;
  zarinpalSandbox: boolean;
  appUrl: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
  selectedSize?: string;
}

export interface Settlement {
  id: string;
  storeId: string;
  storeName: string;
  amount: number;
  referenceCode?: string;
  note?: string;
  status: 'paid' | 'pending';
  createdByUid: string;
  createdAt?: unknown;
}

export type AppView =
  | 'home'
  | 'stores'
  | 'sell'
  | 'ai'
  | 'orders'
  | 'admin'
  | 'vendor';
