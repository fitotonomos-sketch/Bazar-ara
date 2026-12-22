import { apiUrl } from './lib/api';
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Award,
  Check,
  ExternalLink,
  Eye,
  GitCompareArrows,
  Heart,
  LayoutGrid,
  List,
  LogIn,
  LogOut,
  Menu,
  Moon,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store as StoreIcon,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_ENABLED } from './lib/firebaseFlag';

// Firebase SDK is loaded on demand only when the connection is enabled.
type LoadedFirebaseServices = {
  fb: typeof import('./lib/firebase');
  fsMod: typeof import('firebase/firestore');
  authMod: typeof import('firebase/auth');
};
let cachedFirebaseServices: LoadedFirebaseServices | null = null;
async function loadFirebaseServices(): Promise<LoadedFirebaseServices> {
  if (cachedFirebaseServices) return cachedFirebaseServices;
  const [fb, fsMod, authMod] = await Promise.all([
    import('./lib/firebase'),
    import('firebase/firestore'),
    import('firebase/auth'),
  ]);
  cachedFirebaseServices = { fb, fsMod, authMod };
  return cachedFirebaseServices;
}
import {
  DEFAULT_INTEGRATION_CONFIG,
  DEFAULT_SITE_SETTINGS,
  SHOWCASE_PRODUCTS,
  SHOWCASE_STORES,
} from './data/showcase';
import { applyDynamicSeo } from './lib/seo';
import { getProductPricing } from './lib/promotions';
import { readStorefrontCache, writeStorefrontCache } from './lib/cache';
import { PromoTickerBar } from './components/PromoTickerBar';
import {
  AVAILABILITY_LABELS,
  formatNumberFa,
  formatToman,
  getCartItemKey,
  getDiscountPercent,
  getEffectiveAvailability,
  isProductOrderable,
  isSafeHttpUrl,
  isSafeImageUrl,
  resolveCategoryNames,
  toMillis,
} from './lib/format';
import type {
  AdminMember,
  AppView,
  CartItem,
  IntegrationConfig,
  Order,
  Product,
  Settlement,
  SiteSettings,
  Store,
  VendorApplication,
  VendorHandle,
  VendorInvite,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SafeImage } from './components/SafeImage';
import { BrandLogo } from './components/BrandLogo';
import { CartDrawer } from './components/CartDrawer';
import { HeroSlider } from './components/HeroSlider';
import { CategoryShowcase } from './components/CategoryShowcase';
import { FaqSection } from './components/FaqSection';
import { PortalAuthGate } from './components/PortalAuthGate';
import { CustomSectionsRenderer } from './components/CustomSectionsRenderer';
import { BackendAdminRecoveryGate } from './components/BackendAdminRecoveryGate';
import { resolveCampaignTheme } from './lib/campaignThemes';
import { searchProducts } from './lib/search';
import { retryWithBackoff, withTimeout } from './lib/resilience';
import { registerPublicWebMcp } from './lib/webmcp';
import { InstantSearchBox } from './components/InstantSearchBox';
import { RecentlyViewedStrip } from './components/RecentlyViewedStrip';
import {
  CATALOG_VIEW_STORAGE_KEY,
  extractUniqueBrands,
  loadIdList,
  pushRecentId,
  RECENT_STORAGE_KEY,
  saveIdList,
  toggleIdInList,
  WISHLIST_STORAGE_KEY,
} from './lib/marketplacePrefs';
import type { CSSProperties } from 'react';

const ROUTE_TO_VIEW: Record<string, AppView> = {
  '/': 'home',
  '/stores': 'stores',
  '/sell': 'sell',
  '/ai': 'ai',
  '/orders': 'orders',
  '/sistanwolf': 'admin',
  '/frooshandeghan': 'vendor',
};

const VIEW_TO_ROUTE: Record<AppView, string> = {
  home: '/',
  stores: '/stores',
  sell: '/sell',
  ai: '/ai',
  orders: '/orders',
  admin: '/sistanwolf',
  vendor: '/frooshandeghan',
};

function resolveInitialView(): AppView {
  if (typeof window === 'undefined') return 'home';
  const normalized = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return ROUTE_TO_VIEW[normalized] || 'home';
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  retries = 2
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => window.setTimeout(resolve, 600 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

const VendorPanel = lazyWithRetry(() =>
  import('./components/VendorPanel').then((m) => ({ default: m.VendorPanel }))
);
const SuperAdminPanel = lazyWithRetry(() =>
  import('./components/SuperAdminPanel').then((m) => ({ default: m.SuperAdminPanel }))
);
const AiAssistantPanel = lazyWithRetry(() =>
  import('./components/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel }))
);
const VendorSignupView = lazyWithRetry(() =>
  import('./components/VendorSignupView').then((m) => ({ default: m.VendorSignupView }))
);
const WishlistDrawer = lazyWithRetry(() =>
  import('./components/WishlistDrawer').then((m) => ({ default: m.WishlistDrawer }))
);
const CustomerOrdersView = lazyWithRetry(() =>
  import('./components/CustomerOrdersView').then((m) => ({ default: m.CustomerOrdersView }))
);
const ProductDetailModal = lazyWithRetry(() =>
  import('./components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const ProductComparePanel = lazyWithRetry(() =>
  import('./components/ProductComparePanel').then((m) => ({ default: m.ProductComparePanel }))
);
const FloatingAiWidget = lazyWithRetry(() =>
  import('./components/FloatingAiWidget').then((m) => ({ default: m.FloatingAiWidget }))
);

export function AppContent() {
  const [userThemePref, setUserThemePref] = useState<'light' | 'dark' | null>(() => {
    try {
      const saved = localStorage.getItem('bazarara_theme_pref');
      return saved === 'dark' || saved === 'light' ? saved : null;
    } catch {
      return null;
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [view, setViewState] = useState<AppView>(() => resolveInitialView());
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [compareProducts, setCompareProducts] = useState<Product[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') || '';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    if (typeof window === 'undefined') return 'همه';
    const cat = (new URLSearchParams(window.location.search).get('category') || '').trim();
    return cat || 'همه';
  });
  // Defer expensive catalog filtering so typing stays responsive on low-powered devices.
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [onlyDiscounted, setOnlyDiscounted] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [catalogLayout, setCatalogLayout] = useState<'grid' | 'list'>(() => {
    if (typeof window === 'undefined') return 'grid';
    try {
      return window.localStorage.getItem(CATALOG_VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => loadIdList(WISHLIST_STORAGE_KEY, 80));
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadIdList(RECENT_STORAGE_KEY, 10));
  const [selectedStoreId, setSelectedStoreId] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'discount' | 'newest' | 'price_asc' | 'price_desc'>('featured');
  const [visibleCount, setVisibleCount] = useState(12);

  // Auth & RBAC
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminMember, setAdminMember] = useState<AdminMember | null>(null);

  // Live Firestore data (hydrated immediately from SWR cache for instant paint)
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    const cached = readStorefrontCache();
    return cached?.siteSettings
      ? { ...DEFAULT_SITE_SETTINGS, ...cached.siteSettings }
      : DEFAULT_SITE_SETTINGS;
  });
  const [integrationConfig, setIntegrationConfig] = useState<IntegrationConfig>(DEFAULT_INTEGRATION_CONFIG);
  const [liveStores, setLiveStores] = useState<Store[]>(() => readStorefrontCache()?.stores || []);
  const [hasLoadedStores, setHasLoadedStores] = useState(() => Array.isArray(readStorefrontCache()?.stores));
  const [liveProducts, setLiveProducts] = useState<Product[]>(() => readStorefrontCache()?.products || []);
  const [hasLoadedCatalog, setHasLoadedCatalog] = useState(() => Array.isArray(readStorefrontCache()?.products));
  const [orders, setOrders] = useState<Order[]>([]);
  const [allAdmins, setAllAdmins] = useState<AdminMember[]>([]);
  const [applications, setApplications] = useState<VendorApplication[]>([]);
  const [vendorInvites, setVendorInvites] = useState<VendorInvite[]>([]);
  const [vendorHandles, setVendorHandles] = useState<VendorHandle[]>([]);
  const [vendorOwnProducts, setVendorOwnProducts] = useState<Product[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [vendorDenialMessage, setVendorDenialMessage] = useState('');
  const [adminLoadError, setAdminLoadError] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  const setView = useCallback((next: AppView) => {
    setViewState(next);
    const targetPath = VIEW_TO_ROUTE[next] || '/';
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setViewState(resolveInitialView());
    const onScroll = () => setShowScrollTop(window.scrollY > 360);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Cart persisted locally for instant shopping UX
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('bazarara_cart');
      if (!saved) return [];
      const parsed = JSON.parse(saved) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is CartItem => {
        if (!item || typeof item !== 'object') return false;
        const it = item as Partial<CartItem>;
        const prod = it.product as Partial<Product> | undefined;
        return Boolean(
          prod &&
            typeof prod.id === 'string' &&
            typeof prod.title === 'string' &&
            typeof prod.storeId === 'string' &&
            typeof prod.price === 'number' &&
            Number.isFinite(prod.price) &&
            typeof prod.stock === 'number' &&
            typeof it.quantity === 'number' &&
            Number.isFinite(it.quantity) &&
            it.quantity > 0
        );
      });
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('bazarara_cart', JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const canUserToggleTheme =
    siteSettings.darkModeAllowed !== false && siteSettings.forceTheme !== true;

  const dark = useMemo(() => {
    const adminDefault =
      siteSettings.defaultTheme === 'dark'
        ? true
        : siteSettings.defaultTheme === 'system'
        ? systemPrefersDark
        : false;
    if (!canUserToggleTheme) return adminDefault;
    if (userThemePref === 'dark') return true;
    if (userThemePref === 'light') return false;
    return adminDefault;
  }, [canUserToggleTheme, siteSettings.defaultTheme, systemPrefersDark, userThemePref]);

  const toggleTheme = useCallback(() => {
    if (!canUserToggleTheme) return;
    const next: 'light' | 'dark' = dark ? 'light' : 'dark';
    setUserThemePref(next);
    try {
      localStorage.setItem('bazarara_theme_pref', next);
    } catch {
      // ignore storage errors
    }
  }, [canUserToggleTheme, dark]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const isSuperAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    return (
      (user.email || '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL ||
      (adminMember?.role === 'super_admin' && adminMember.status === 'active')
    );
  }, [user, adminMember]);

  const isVendorAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    return Boolean(
      (adminMember?.role === 'vendor_admin' && adminMember.status === 'active') ||
        liveStores.some((s) => s.ownerUid === user.uid && s.status !== 'suspended')
    );
  }, [user, adminMember, liveStores]);

  const stores = hasLoadedStores || liveStores.length > 0 ? liveStores : SHOWCASE_STORES;
  // Showcase data is a first-visit preview only; a successfully loaded empty catalog stays empty.
  const products = hasLoadedCatalog || liveProducts.length > 0 ? liveProducts : SHOWCASE_PRODUCTS;
  // Vendor-owned products (including drafts) are kept separate so drafts never leak to the public storefront.
  const panelProducts = useMemo(() => {
    if (vendorOwnProducts.length === 0) return products;
    const ownIds = new Set(vendorOwnProducts.map((p) => p.id));
    return [...products.filter((p) => !ownIds.has(p.id)), ...vendorOwnProducts];
  }, [products, vendorOwnProducts]);
  const isLiveCatalog = liveProducts.length > 0 || liveStores.length > 0;
  const categoryNames = useMemo(() => resolveCategoryNames(siteSettings), [siteSettings]);

  // Open deep-linked product modal (?product=ID) once catalog is ready
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pid = new URLSearchParams(window.location.search).get('product');
    if (pid && !selectedProduct) {
      const found = products.find((p) => p.id === pid);
      if (found) setSelectedProduct(found);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);

  // Keep URL query params synced for shareable SEO links on storefront
  useEffect(() => {
    if (typeof window === 'undefined' || view !== 'home') return;
    const params = new URLSearchParams();
    if (selectedProduct) params.set('product', selectedProduct.id);
    if (selectedCategory && selectedCategory !== 'همه') params.set('category', selectedCategory);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    const qs = params.toString();
    const target = qs ? `/?${qs}` : '/';
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== target) {
      window.history.replaceState({}, '', target);
    }
  }, [view, selectedCategory, searchQuery, selectedProduct]);

  // Apply dynamic SEO, favicon, OpenGraph, robots noindex & JSON-LD per section, category & product
  useEffect(() => {
    applyDynamicSeo(siteSettings, products, {
      view,
      selectedCategory,
      selectedProduct,
      stores,
    });
  }, [siteSettings, products, view, selectedCategory, selectedProduct, stores]);

  // The initial HTML contains a crawler-friendly catalog snapshot; remove it once live data is hydrated.
  useEffect(() => {
    if (hasLoadedCatalog || products.length > 0) {
      document.getElementById('seo-fallback')?.remove();
    }
  }, [hasLoadedCatalog, products.length]);

  // Register safe, read-only public WebMCP tools for Agentic Browsing.
  useEffect(() => {
    return registerPublicWebMcp(() => ({
      products,
      stores,
      siteSettings,
    }));
  }, [products, stores, siteSettings]);

  // Track recently viewed products when product modal opens
  useEffect(() => {
    if (!selectedProduct) return;
    setRecentIds((prev) => {
      const next = pushRecentId(prev, selectedProduct.id, 10);
      saveIdList(RECENT_STORAGE_KEY, next);
      return next;
    });
  }, [selectedProduct]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CATALOG_VIEW_STORAGE_KEY, catalogLayout);
    } catch {
      // ignore storage errors
    }
  }, [catalogLayout]);

  const toggleWishlist = useCallback((productId: string) => {
    setWishlistIds((prev) => {
      const wasSaved = prev.includes(productId);
      const next = toggleIdInList(prev, productId, 80);
      saveIdList(WISHLIST_STORAGE_KEY, next);
      setToastMessage(wasSaved ? 'از لیست علاقه‌مندی‌ها حذف شد.' : 'به لیست علاقه‌مندی‌ها اضافه شد.');
      return next;
    });
  }, []);

  const clearWishlist = useCallback(() => {
    setWishlistIds([]);
    saveIdList(WISHLIST_STORAGE_KEY, []);
    setToastMessage('لیست علاقه‌مندی‌ها پاک شد.');
  }, []);

  const clearRecentHistory = useCallback(() => {
    setRecentIds([]);
    saveIdList(RECENT_STORAGE_KEY, []);
  }, []);

  // Reset catalog pagination when filters change
  useEffect(() => {
    setVisibleCount(12);
  }, [
    selectedCategory,
    selectedStoreId,
    selectedBrand,
    searchQuery,
    sortBy,
    minPriceFilter,
    maxPriceFilter,
    onlyAvailable,
    onlyDiscounted,
  ]);

  // Public storefront loader (supports backend-first and Iran-friendly fallback)
  const loadPublicData = useCallback(async () => {
    const applyBootstrapPayload = (payload: {
      siteSettings?: SiteSettings | null;
      stores?: Store[];
      products?: Product[];
    }) => {
      let applied = false;
      if (payload.siteSettings && typeof payload.siteSettings === 'object') {
        const merged = { ...DEFAULT_SITE_SETTINGS, ...payload.siteSettings };
        setSiteSettings(merged);
        writeStorefrontCache({ siteSettings: merged });
        applied = true;
      }
      if (Array.isArray(payload.stores)) {
        setLiveStores(payload.stores);
        setHasLoadedStores(true);
        writeStorefrontCache({ stores: payload.stores });
        applied = true;
      }
      if (Array.isArray(payload.products)) {
        setLiveProducts(payload.products);
        setHasLoadedCatalog(true);
        writeStorefrontCache({ products: payload.products });
        applied = true;
      }
      return applied;
    };

    const tryIndependentBootstrap = async () => {
      try {
        const resp = await fetch(apiUrl('/api/backend/public/bootstrap'), {
          signal: AbortSignal.timeout(4500),
        });
        if (!resp.ok) return null;
        return (await resp.json()) as {
          ok?: boolean;
          preferredMode?: 'auto' | 'hybrid_fallback' | 'backend_first';
          siteSettings?: SiteSettings | null;
          stores?: Store[];
          products?: Product[];
        };
      } catch {
        return null;
      }
    };

    if (!FIREBASE_ENABLED) {
      // Firebase connection disabled by the super admin: storefront runs on the independent backend only.
      const boot = await tryIndependentBootstrap();
      if (boot?.ok) applyBootstrapPayload(boot);
      return;
    }

    // Start Firestore public reads immediately in parallel with bounded timeout + retry
    // so initial load never stalls behind an optional independent bootstrap request.
    const { fb, fsMod } = await loadFirebaseServices();
    const { db, isFirestoreOfflineError } = fb;
    const { collection, doc, getDoc, getDocs, limit, query, where } = fsMod;

    const shouldRetryRead = (err: unknown) => isFirestoreOfflineError(err);

    const [settingsRes, storesRes, productsRes] = await Promise.allSettled([
      retryWithBackoff(
        () => withTimeout(getDoc(doc(db, 'siteSettings', 'global')), 9000, 'siteSettings'),
        { retries: 1, baseDelayMs: 400, shouldRetry: shouldRetryRead }
      ),
      retryWithBackoff(
        () => withTimeout(getDocs(query(collection(db, 'stores'), where('status', '==', 'active'), limit(100))), 9000, 'stores'),
        { retries: 1, baseDelayMs: 400, shouldRetry: shouldRetryRead }
      ),
      retryWithBackoff(
        () => withTimeout(getDocs(query(collection(db, 'products'), where('status', '==', 'published'), limit(300))), 10000, 'products'),
        { retries: 1, baseDelayMs: 450, shouldRetry: shouldRetryRead }
      ),
    ]);

    let loadedAnyLive = false;
    if (settingsRes.status === 'fulfilled' && settingsRes.value.exists()) {
      const merged = { ...DEFAULT_SITE_SETTINGS, ...(settingsRes.value.data() as SiteSettings) };
      setSiteSettings(merged);
      writeStorefrontCache({ siteSettings: merged });
      loadedAnyLive = true;
    }
    if (storesRes.status === 'fulfilled') {
      const nextStores = storesRes.value.docs.map((d) => d.data() as Store);
      setLiveStores(nextStores);
      setHasLoadedStores(true);
      writeStorefrontCache({ stores: nextStores });
      loadedAnyLive = true;
    }
    if (productsRes.status === 'fulfilled') {
      const nextProducts = productsRes.value.docs.map((d) => d.data() as Product);
      setLiveProducts(nextProducts);
      setHasLoadedCatalog(true);
      writeStorefrontCache({ products: nextProducts });
      loadedAnyLive = true;
    }

    if (!loadedAnyLive) {
      const bootstrap = await tryIndependentBootstrap();
      if (bootstrap?.ok) {
        applyBootstrapPayload(bootstrap);
      }
    }
  }, []);

  // Auth-gated private data loader
  const loadPrivateData = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setVendorOwnProducts([]);
      setAdminMember(null);
      setOrders([]);
      setAllAdmins([]);
      setApplications([]);
      setVendorInvites([]);
      setVendorHandles([]);
      setSettlements([]);
      setVendorDenialMessage('');
      setAdminLoadError('');
      return;
    }

    const { fb, fsMod } = await loadFirebaseServices();
    const { db, ensureFirestoreNetwork, isFirestoreOfflineError } = fb;
    const { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } = fsMod;

    let resolvedAdmin: AdminMember | null = null;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
      if (adminSnap.exists()) {
        resolvedAdmin = adminSnap.data() as AdminMember;
      }
    } catch {
      resolvedAdmin = null;
    }

    // Strict allowlist self-claim for verified Gmail / Email users pre-registered by Super Admin
    let denial = '';
    if (!resolvedAdmin && currentUser.emailVerified && currentUser.email) {
      try {
        const cleanEmail = currentUser.email.trim().toLowerCase();
        const inviteSnap = await getDocs(
          query(
            collection(db, 'vendorInvites'),
            where('email', '==', cleanEmail),
            limit(5)
          )
        );
        const invites = inviteSnap.docs.map((d) => d.data() as VendorInvite);
        const activeInvite = invites.find((i) => i.status === 'active');
        if (activeInvite) {
          const claimPayload = {
            uid: currentUser.uid,
            email: cleanEmail,
            name: (activeInvite.name || currentUser.displayName || 'مدیر فروشگاه').slice(0, 100),
            role: 'vendor_admin' as const,
            vendorId: activeInvite.vendorId,
            username: activeInvite.username || '',
            inviteId: activeInvite.id,
            status: 'active' as const,
            canManageProducts: activeInvite.canManageProducts !== false,
            canManageOrders: activeInvite.canManageOrders !== false,
            canUseAi: activeInvite.canUseAi !== false,
            canManageBranding: false,
            ...(activeInvite.maxProducts !== undefined ? { maxProducts: activeInvite.maxProducts } : {}),
            ...(activeInvite.maxFeaturedProducts !== undefined ? { maxFeaturedProducts: activeInvite.maxFeaturedProducts } : {}),
            ...(activeInvite.maxDiscountPercent !== undefined ? { maxDiscountPercent: activeInvite.maxDiscountPercent } : {}),
            ...(activeInvite.maxStockPerProduct !== undefined ? { maxStockPerProduct: activeInvite.maxStockPerProduct } : {}),
            ...(activeInvite.maxDailyAiRequests !== undefined ? { maxDailyAiRequests: activeInvite.maxDailyAiRequests } : {}),
            ...(activeInvite.maxImagesPerProduct !== undefined ? { maxImagesPerProduct: activeInvite.maxImagesPerProduct } : {}),
            ...(activeInvite.canEditPrices !== undefined ? { canEditPrices: activeInvite.canEditPrices } : {}),
            ...(activeInvite.canDeleteProducts !== undefined ? { canDeleteProducts: activeInvite.canDeleteProducts } : {}),
            ...(activeInvite.canPublishDirectly !== undefined ? { canPublishDirectly: activeInvite.canPublishDirectly } : {}),
            ...(activeInvite.canViewCustomerPhone !== undefined ? { canViewCustomerPhone: activeInvite.canViewCustomerPhone } : {}),
            ...(activeInvite.customCommissionRate !== undefined ? { customCommissionRate: activeInvite.customCommissionRate } : {}),
            ...(activeInvite.credentialNote ? { credentialNote: activeInvite.credentialNote } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(doc(db, 'admins', currentUser.uid), claimPayload);
          resolvedAdmin = { ...claimPayload };
        } else if (invites.some((i) => i.status === 'suspended')) {
          denial = 'دسترسی این حساب به پنل فروشگاه موقتاً توسط مدیر اصلی تعلیق شده است.';
        }
      } catch {
        // non-blocking invite lookup
      }
    } else if (resolvedAdmin && resolvedAdmin.status === 'suspended') {
      denial = 'دسترسی این حساب به پنل فروشگاه موقتاً توسط مدیر اصلی تعلیق شده است.';
    }

    setVendorDenialMessage(denial);
    setAdminMember(resolvedAdmin);

    const superAccess =
      currentUser.emailVerified &&
      ((currentUser.email || '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL ||
        (resolvedAdmin?.role === 'super_admin' && resolvedAdmin.status === 'active'));

    // Ensure user profile doc exists on first verified sign-in
    if (currentUser.emailVerified) {
      try {
        const userRef = doc(db, 'users', currentUser.uid);
        const existingUser = await getDoc(userRef);
        if (!existingUser.exists()) {
          await setDoc(userRef, {
            uid: currentUser.uid,
            displayName: (currentUser.displayName || 'کاربر بازارآرا').slice(0, 100),
            role: superAccess ? 'super_admin' : 'customer',
            vendorId: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // non-blocking
      }
    }

    if (superAccess) {
      setAdminLoadError('');
      const tasks: {
        label: string;
        run: () => Promise<unknown>;
        apply: (snap: unknown) => void;
      }[] = [
        {
          label: 'فروشگاه‌ها',
          run: () => getDocs(query(collection(db, 'stores'), limit(200))),
          apply: (snap: unknown) => {
            setLiveStores((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as Store));
            setHasLoadedStores(true);
          },
        },
        {
          label: 'محصولات',
          run: () => getDocs(query(collection(db, 'products'), limit(500))),
          apply: (snap: unknown) => {
            setLiveProducts((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as Product));
            setHasLoadedCatalog(true);
          },
        },
        {
          label: 'سفارش‌ها',
          run: () => getDocs(query(collection(db, 'orders'), limit(300))),
          apply: (snap: unknown) =>
            setOrders((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as Order)),
        },
        {
          label: 'ادمین‌ها',
          run: () => getDocs(query(collection(db, 'admins'), limit(100))),
          apply: (snap: unknown) =>
            setAllAdmins((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as AdminMember)),
        },
        {
          label: 'درخواست‌های فروشندگی',
          run: () => getDocs(query(collection(db, 'vendorApplications'), limit(100))),
          apply: (snap: unknown) =>
            setApplications(
              (snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as VendorApplication)
            ),
        },
        {
          label: 'فهرست مجاز فروشندگان',
          run: () => getDocs(query(collection(db, 'vendorInvites'), limit(150))),
          apply: (snap: unknown) =>
            setVendorInvites((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as VendorInvite)),
        },
        {
          label: 'شناسه‌های فروشندگان',
          run: () => getDocs(query(collection(db, 'vendorHandles'), limit(300))),
          apply: (snap: unknown) =>
            setVendorHandles(
              (snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as VendorHandle)
            ),
        },
        {
          label: 'تنظیمات اتصال‌ها',
          run: () => getDoc(doc(db, 'integrationConfigs', 'admin')),
          apply: (snap: unknown) => {
            const docSnap = snap as { exists: () => boolean; data: () => unknown };
            if (docSnap.exists()) {
              setIntegrationConfig({
                ...DEFAULT_INTEGRATION_CONFIG,
                ...(docSnap.data() as IntegrationConfig),
              });
            }
          },
        },
        {
          label: 'اسناد حسابداری',
          run: () => getDocs(query(collection(db, 'settlements'), limit(200))),
          apply: (snap: unknown) =>
            setSettlements((snap as { docs: { data: () => unknown }[] }).docs.map((d) => d.data() as Settlement)),
        },
      ];

      const results = await Promise.allSettled(tasks.map((t) => t.run()));
      const offlineRetryIdx: number[] = [];
      const failedLabels: string[] = [];
      let sampleCode = '';
      let hadOfflineFailure = false;

      results.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          tasks[idx].apply(res.value);
        } else if (isFirestoreOfflineError(res.reason)) {
          offlineRetryIdx.push(idx);
        } else {
          failedLabels.push(tasks[idx].label);
          const errObj = res.reason as { code?: string; message?: string };
          if (!sampleCode) {
            sampleCode = errObj?.code || errObj?.message || 'unknown';
          }
          console.error(`Admin load failed [${tasks[idx].label}]:`, res.reason);
        }
      });

      if (offlineRetryIdx.length > 0) {
        await ensureFirestoreNetwork();
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const retryResults = await Promise.allSettled(offlineRetryIdx.map((i) => tasks[i].run()));
        retryResults.forEach((res, rIdx) => {
          const origIdx = offlineRetryIdx[rIdx];
          if (res.status === 'fulfilled') {
            tasks[origIdx].apply(res.value);
          } else {
            failedLabels.push(tasks[origIdx].label);
            if (isFirestoreOfflineError(res.reason)) {
              hadOfflineFailure = true;
            } else {
              const errObj = res.reason as { code?: string; message?: string };
              if (!sampleCode) {
                sampleCode = errObj?.code || errObj?.message || 'unknown';
              }
              console.error(`Admin load failed [${tasks[origIdx].label}]:`, res.reason);
            }
          }
        });
      }

      if (failedLabels.length > 0) {
        if (hadOfflineFailure && !sampleCode) {
          setAdminLoadError(
            `ارتباط موقت با سرور پایگاه داده برقرار نشد (${failedLabels.join('، ')}). وضعیت اینترنت یا VPN را بررسی کرده و دکمه بروزرسانی را بزنید.`
          );
        } else {
          setAdminLoadError(
            `خطا در خواندن ${failedLabels.join('، ')} از پایگاه داده (${sampleCode || 'offline'}).`
          );
        }
      }
      return;
    }

    // Customer or vendor orders
    try {
      // Load the vendor's own products, including drafts, so the vendor panel can view and edit them.
      if (resolvedAdmin?.role === 'vendor_admin' && resolvedAdmin.status === 'active') {
        try {
          const ownProductsSnap = await getDocs(
            query(
              collection(db, 'products'),
              where('ownerUid', '==', currentUser.uid),
              limit(300)
            )
          );
          const ownProducts = ownProductsSnap.docs.map((d) => d.data() as Product);
          setVendorOwnProducts(ownProducts);
        } catch {
          // keep public catalog if own product query is not permitted
        }
      } else {
        setVendorOwnProducts([]);
      }

      const custOrders = await getDocs(
        query(collection(db, 'orders'), where('customerUid', '==', currentUser.uid), limit(100))
      );
      let combined = custOrders.docs.map((d) => d.data() as Order);

      if (resolvedAdmin?.vendorId && resolvedAdmin.status === 'active') {
        const vendorOrders = await getDocs(
          query(
            collection(db, 'orders'),
            where('storeIds', 'array-contains', resolvedAdmin.vendorId),
            limit(100)
          )
        );
        const byId = new Map<string, Order>();
        for (const o of [...combined, ...vendorOrders.docs.map((d) => d.data() as Order)]) {
          byId.set(o.id, o);
        }
        combined = Array.from(byId.values());
      }
      setOrders(combined);
    } catch {
      setOrders([]);
    }
  }, []);

  useEffect(() => {
    void loadPublicData();
    if (!FIREBASE_ENABLED) {
      setAuthReady(true);
      return;
    }
    let cancelled = false;
    let unsub: (() => void) | undefined;
    let onlineHandler: (() => void) | undefined;

    void loadFirebaseServices().then(({ fb, authMod }) => {
      if (cancelled) return;
      unsub = authMod.onAuthStateChanged(fb.auth, (currentUser) => {
        setUser(currentUser);
        setAuthReady(true);
        void loadPrivateData(currentUser);
      });
      onlineHandler = () => {
        void fb.ensureFirestoreNetwork().then(() => {
          void loadPublicData();
          if (fb.auth.currentUser) void loadPrivateData(fb.auth.currentUser);
        });
      };
      window.addEventListener('online', onlineHandler);
    });

    return () => {
      cancelled = true;
      unsub?.();
      if (onlineHandler) window.removeEventListener('online', onlineHandler);
    };
  }, [loadPublicData, loadPrivateData]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => setToastMessage(''), 5000);
  }, []);

  const handleLogin = async () => {
    if (!FIREBASE_ENABLED) {
      showToast('اتصال فایربیس غیرفعال است. ورود کاربران و پنل‌ها در این حالت در دسترس نیست.');
      return;
    }
    try {
      // Trigger signInWithPopup synchronously from the click gesture when Firebase is already loaded.
      const { fb, authMod } = cachedFirebaseServices || (await loadFirebaseServices());
      if (!fb.auth || !fb.googleProvider) {
        showToast('سرویس ورود گوگل مقداردهی نشده است. صفحه را یک بار رفرش کنید.');
        return;
      }
      await authMod.signInWithPopup(fb.auth, fb.googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        showToast(
          `دامنه فعلی (${window.location.hostname}) در Authorized domains فایربیس ثبت نشده است. لطفاً آن را در Firebase Console اضافه کنید.`
        );
        return;
      }
      if (code === 'auth/popup-blocked') {
        showToast('مرورگر پنجره ورود گوگل را مسدود کرد. اجازه باز شدن Popup را برای این صفحه فعال کنید.');
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        showToast('ورود با گوگل در تنظیمات Authentication فایربیس غیرفعال است.');
        return;
      }
      if (code === 'auth/network-request-failed') {
        showToast('خطای شبکه در اتصال به سرور احراز هویت گوگل. اتصال اینترنت یا فیلترشکن را بررسی کنید.');
        return;
      }
      showToast(code ? `خطا در ورود با گوگل (${code})` : 'ورود با گوگل ناموفق بود. لطفاً دوباره تلاش کنید.');
    }
  };

  const handleLogout = async () => {
    if (!FIREBASE_ENABLED) return;
    const { fb, authMod } = await loadFirebaseServices();
    await authMod.signOut(fb.auth);
    setView('home');
  };

  const addToCart = (
    product: Product,
    options?: { selectedColor?: string; selectedSize?: string }
  ) => {
    if (!isProductOrderable(product)) return;
    const selectedColor = options?.selectedColor || product.colors?.[0]?.name || undefined;
    const selectedSize = options?.selectedSize || product.sizes?.[0] || undefined;
    const nextKey = getCartItemKey({ product, selectedColor, selectedSize });
    setCart((prev) => {
      const existing = prev.find((i) => getCartItemKey(i) === nextKey);
      if (existing) {
        return prev.map((i) =>
          getCartItemKey(i) === nextKey
            ? { ...i, quantity: Math.min(product.stock, i.quantity + 1) }
            : i
        );
      }
      return [...prev, { product, quantity: 1, selectedColor, selectedSize }];
    });
    setCartOpen(true);
  };

  const toggleCompareProduct = (product: Product) => {
    setCompareProducts((prev) => {
      if (prev.some((item) => item.id === product.id)) return prev.filter((item) => item.id !== product.id);
      if (prev.length >= 4) {
        showToast('برای مقایسه هم‌زمان حداکثر ۴ محصول انتخاب کنید.');
        return prev;
      }
      return [...prev, product];
    });
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          getCartItemKey(i) === cartKey
            ? { ...i, quantity: Math.min(i.product.stock, i.quantity + delta) }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
  };

  const removeCartItem = (cartKey: string) => {
    setCart((prev) => prev.filter((i) => getCartItemKey(i) !== cartKey));
  };

  const availableBrands = useMemo(() => extractUniqueBrands(products), [products]);

  const wishlistProducts = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return wishlistIds.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p));
  }, [products, wishlistIds]);

  const recentProducts = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return recentIds.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p));
  }, [products, recentIds]);

  const filteredProducts = useMemo(() => {
    const q = deferredSearchQuery.trim();
    const minPrice = minPriceFilter.trim() ? Number(minPriceFilter) : null;
    const maxPrice = maxPriceFilter.trim() ? Number(maxPriceFilter) : null;
    const campaigns = siteSettings.campaigns || [];
    const baseFiltered = products.filter((p) => {
      if (selectedCategory !== 'همه' && p.category !== selectedCategory) return false;
      if (selectedStoreId !== 'all' && p.storeId !== selectedStoreId) return false;
      if (selectedBrand !== 'all' && (p.brand || '').trim() !== selectedBrand) return false;
      if (onlyAvailable && !isProductOrderable(p)) return false;
      if (onlyDiscounted && getProductPricing(p, campaigns).discountPercent <= 0) return false;
      const effPrice = getProductPricing(p, campaigns).finalPrice;
      if (minPrice !== null && Number.isFinite(minPrice) && effPrice < minPrice) return false;
      if (maxPrice !== null && Number.isFinite(maxPrice) && effPrice > maxPrice) return false;
      return true;
    });
    const matches = q ? searchProducts(baseFiltered, q) : baseFiltered;

    const sorted = [...matches];
    if (sortBy === 'featured') {
      sorted.sort((a, b) => {
        const featDiff = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
        if (featDiff !== 0) return featDiff;
        return (b.rating || 0) - (a.rating || 0);
      });
    } else if (sortBy === 'discount') {
      sorted.sort(
        (a, b) =>
          getDiscountPercent(b.price, b.compareAtPrice) -
          getDiscountPercent(a.price, a.compareAtPrice)
      );
    } else if (sortBy === 'price_asc') {
      sorted.sort(
        (a, b) =>
          getProductPricing(a, campaigns).finalPrice - getProductPricing(b, campaigns).finalPrice
      );
    } else if (sortBy === 'price_desc') {
      sorted.sort(
        (a, b) =>
          getProductPricing(b, campaigns).finalPrice - getProductPricing(a, campaigns).finalPrice
      );
    } else if (sortBy === 'newest') {
      sorted.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return sorted;
  }, [
    products,
    siteSettings.campaigns,
    selectedCategory,
    selectedStoreId,
    selectedBrand,
    deferredSearchQuery,
    sortBy,
    minPriceFilter,
    maxPriceFilter,
    onlyAvailable,
    onlyDiscounted,
  ]);

  const activeFilterCount =
    (selectedCategory !== 'همه' ? 1 : 0) +
    (selectedStoreId !== 'all' ? 1 : 0) +
    (selectedBrand !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (minPriceFilter.trim() ? 1 : 0) +
    (maxPriceFilter.trim() ? 1 : 0) +
    (onlyAvailable ? 1 : 0) +
    (onlyDiscounted ? 1 : 0);

  const resetAllFilters = () => {
    setSelectedCategory('همه');
    setSelectedStoreId('all');
    setSelectedBrand('all');
    setSearchQuery('');
    setMinPriceFilter('');
    setMaxPriceFilter('');
    setOnlyAvailable(false);
    setOnlyDiscounted(false);
  };

  const visibleProducts = useMemo(() => filteredProducts.slice(0, visibleCount), [filteredProducts, visibleCount]);

  const totalCartCount = cart.reduce((s, i) => s + i.quantity, 0);

  const currentVendorStore = useMemo(() => {
    if (!user) return null;
    if (adminMember?.vendorId) {
      return stores.find((s) => s.id === adminMember.vendorId) || null;
    }
    return liveStores.find((s) => s.ownerUid === user.uid) || null;
  }, [user, adminMember, stores, liveStores]);

  const refreshAll = () => {
    void loadPublicData();
    if (FIREBASE_ENABLED) void loadPrivateData(user);
  };

  if (siteSettings.maintenanceMode && view !== 'admin' && !isSuperAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 py-12">
        <div className="glass-surface border border-white/60 dark:border-neutral-800 rounded-3xl p-8 md:p-10 max-w-lg text-center space-y-4">
          <ShieldAlert className="w-12 h-12 text-[#C81E3A] mx-auto" />
          <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">
            {siteSettings.siteName} موقتاً در دست بروزرسانی است
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-8">
            {siteSettings.maintenanceMessage ||
              'سایت در حال بروزرسانی کوتاه است. لطفاً کمی بعد دوباره سر بزنید.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col text-neutral-900 dark:text-neutral-100">
      <PromoTickerBar
        enabled={siteSettings.promoTickerEnabled !== false}
        customText={siteSettings.promoTickerText}
        campaigns={siteSettings.campaigns || []}
        freeShippingThreshold={siteSettings.freeShippingThreshold ?? 1500000}
        onSelectCatalog={() => {
          setView('home');
          setTimeout(() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }), 60);
        }}
      />
      {/* Header */}
      <header className="sticky top-0 z-40 glass-header border-b border-neutral-200/70 dark:border-neutral-800/70">
        <div className="max-w-7xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-8">
          {/* Brand */}
          <button
            onClick={() => {
              setView('home');
              setSelectedStoreId('all');
              setSelectedCategory('همه');
            }}
            className="text-right whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandLogo siteSettings={siteSettings} size="sm" />
          </button>

          {/* Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-600 dark:text-neutral-300">
            <button
              onClick={() => setView('home')}
              className={`hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'home' ? 'text-[#C81E3A] font-semibold' : ''
              }`}
            >
              {siteSettings.navProductsLabel || 'محصولات'}
            </button>
            <button
              onClick={() => setView('stores')}
              className={`hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'stores' ? 'text-[#C81E3A] font-semibold' : ''
              }`}
            >
              {siteSettings.navStoresLabel || 'فروشگاه‌ها'}
            </button>
            {siteSettings.vendorSignupEnabled !== false && (
              <button
                onClick={() => setView('sell')}
                className={`hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'sell' ? 'text-[#C81E3A] font-semibold' : ''
                }`}
              >
                {siteSettings.navSellLabel || 'فروشنده شوید'}
              </button>
            )}
            {siteSettings.aiEnabled !== false && siteSettings.aiModesShoppingEnabled !== false && (
              <button
                onClick={() => setView('ai')}
                className={`hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'ai' ? 'text-[#C81E3A] font-semibold' : ''
                }`}
              >
                {siteSettings.navAiLabel || 'دستیار هوشمند'}
              </button>
            )}
          </nav>

          {/* Wishlist, Cart & mobile menu */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setWishlistOpen(true)}
              aria-label={`لیست علاقه‌مندی‌ها (${formatNumberFa(wishlistProducts.length)})`}
              className="relative min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-white/80 dark:bg-neutral-900/80 text-neutral-700 dark:text-neutral-200 hover:border-[#C81E3A] hover:text-[#C81E3A] transition-colors cursor-pointer"
            >
              <Heart className={`w-4 h-4 ${wishlistProducts.length > 0 ? 'fill-[#C81E3A] text-[#C81E3A]' : ''}`} />
              {wishlistProducts.length > 0 && (
                <span className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C81E3A] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow">
                  {formatNumberFa(wishlistProducts.length)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="brand-btn min-h-[38px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>سبد خرید</span>
              {totalCartCount > 0 && (
                <span className="tabular-nums font-semibold">({formatNumberFa(totalCartCount)})</span>
              )}
            </button>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer"
              aria-label="منو"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation sheet */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#12151B] px-4 py-4 space-y-2 text-sm">
            {[
              { id: 'home', label: siteSettings.navProductsLabel || 'محصولات' },
              { id: 'stores', label: siteSettings.navStoresLabel || 'فروشگاه‌ها' },
              ...(siteSettings.vendorSignupEnabled !== false
                ? [{ id: 'sell', label: siteSettings.navSellLabel || 'فروشنده شوید' }]
                : []),
              ...(siteSettings.aiEnabled !== false && siteSettings.aiModesShoppingEnabled !== false
                ? [{ id: 'ai', label: siteSettings.navAiLabel || 'دستیار هوشمند' }]
                : []),
              ...(user ? [{ id: 'orders', label: 'سفارش‌های من' }] : []),
              ...(isVendorAdmin ? [{ id: 'vendor', label: 'پنل فروشنده' }] : []),
              ...(isSuperAdmin ? [{ id: 'admin', label: 'مدیریت اصلی' }] : []),
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setView(item.id as AppView);
                  setMobileMenuOpen(false);
                }}
                className="block w-full text-right px-3 py-2.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              {user ? (
                <button
                  onClick={() => void handleLogout()}
                  className="text-xs text-rose-600 font-medium px-3 py-2 cursor-pointer"
                >
                  خروج از حساب
                </button>
              ) : (
                <button
                  onClick={() => void handleLogin()}
                  className="text-xs text-[#C81E3A] font-medium px-3 py-2 cursor-pointer"
                >
                  ورود با گوگل
                </button>
              )}
              {canUserToggleTheme && (
                <button
                  onClick={toggleTheme}
                  className="p-2 rounded-lg text-neutral-500 cursor-pointer"
                  aria-label="تغییر تم"
                >
                  {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Workspace utility strip (controlled by Super Admin showUtilityBar toggle) */}
      {siteSettings.showUtilityBar !== false && (
      <div className="border-b border-neutral-200/80 dark:border-neutral-800/80 bg-neutral-50/80 dark:bg-neutral-900/40">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 text-neutral-500">
            <span>{formatNumberFa(stores.length)} فروشگاه فعال</span>
            <span aria-hidden="true">·</span>
            <span>{formatNumberFa(products.length)} کالای آماده ارسال</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              ارسال رایگان بالای{' '}
              <span className="tabular-nums">
                {formatToman(siteSettings.freeShippingThreshold ?? 1500000)}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {authReady && user ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('orders')}
                  className={`min-h-[32px] px-1 inline-flex items-center gap-1 hover:text-[#C81E3A] cursor-pointer whitespace-nowrap ${
                    view === 'orders' ? 'text-[#C81E3A] font-semibold' : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  سفارش‌های من
                </button>
                {isVendorAdmin && (
                  <button
                    type="button"
                    onClick={() => setView('vendor')}
                    className={`min-h-[32px] px-1 inline-flex items-center gap-1 hover:text-[#C81E3A] cursor-pointer whitespace-nowrap ${
                      view === 'vendor' ? 'text-[#C81E3A] font-semibold' : 'text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    <StoreIcon className="w-3.5 h-3.5" />
                    پنل فروشنده
                  </button>
                )}
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setView('admin')}
                    className={`min-h-[32px] px-1 inline-flex items-center gap-1 hover:text-[#C81E3A] cursor-pointer whitespace-nowrap ${
                      view === 'admin' ? 'text-[#C81E3A] font-semibold' : 'text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    پنل مدیریت اصلی
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="min-h-[32px] px-1 inline-flex items-center gap-1 text-neutral-500 hover:text-rose-600 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  خروج
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void handleLogin()}
                className="min-h-[32px] px-1.5 inline-flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300 hover:text-[#C81E3A] font-medium cursor-pointer whitespace-nowrap rounded-lg"
              >
                <LogIn className="w-3.5 h-3.5" />
                ورود / ثبت‌نام با گوگل
              </button>
            )}
            {canUserToggleTheme && (
              <button
                type="button"
                onClick={toggleTheme}
                className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                aria-label="تغییر حالت تاریک و روشن"
              >
                {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {view === 'home' && (
          <>
            {/* Section 1: Animated Liquid-Glass Hero Slider + Highlights */}
            <HeroSlider
              siteSettings={siteSettings}
              storesCount={stores.length}
              productsCount={products.length}
              onOpenAi={() => setView('ai')}
              onOpenStores={() => setView('stores')}
            />

            {/* Section 1b: Dedicated Interactive Categories Showcase */}
            <CategoryShowcase
              products={products}
              selectedCategory={selectedCategory}
              siteSettings={siteSettings}
              onSelectCategory={(cat) => {
                setSelectedCategory(cat);
                setSelectedStoreId('all');
              }}
            />

            {/* Section 1c: Dynamic Custom Promotional Sections (Nowruz Sale, Free Zone, Luxury, etc.) */}
            <CustomSectionsRenderer
              sections={siteSettings.customSections}
              products={products}
              campaigns={siteSettings.campaigns || []}
              onSelectProduct={(p) => setSelectedProduct(p)}
              onAddToCart={(p) => addToCart(p)}
              onFilterCategory={(cat) => {
                setSelectedCategory(cat);
                setSelectedStoreId('all');
              }}
              onOpenStores={() => setView('stores')}
            />

            {/* Section 2: Curated Catalog with Search, Category & Store Filters */}
            <section id="catalog" className="max-w-7xl mx-auto px-4 md:px-6 pt-4 pb-14 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900 dark:text-white">
                    {siteSettings.catalogTitle || 'منتخب محصولات فروشگاه‌ها'}
                  </h2>
                  <p className="text-xs text-neutral-500 mt-1">
                    {formatNumberFa(filteredProducts.length)} محصول منطبق با فیلتر انتخابی شما
                  </p>
                </div>

                <InstantSearchBox
                  value={searchQuery}
                  onChange={setSearchQuery}
                  products={products}
                  campaigns={siteSettings.campaigns || []}
                  onSelectProduct={setSelectedProduct}
                  onSelectBrand={(brand) => {
                    setSelectedBrand(brand);
                    setSearchQuery('');
                  }}
                />
              </div>

              {/* Interactive category filter tabs & sort control */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {['همه', ...categoryNames].map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        selectedCategory === cat
                          ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                          : 'bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                  {selectedStoreId !== 'all' && (
                    <button
                      onClick={() => setSelectedStoreId('all')}
                      className="px-3 py-2 rounded-lg text-xs font-medium text-[#C81E3A] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      حذف فیلتر فروشگاه
                    </button>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="مرتب‌سازی محصولات"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-neutral-100/90 dark:bg-neutral-900/80 border border-neutral-200/80 dark:border-neutral-800 overflow-x-auto shrink-0"
                >
                  {[
                    { id: 'featured', label: 'منتخب' },
                    { id: 'discount', label: 'تخفیف‌دار' },
                    { id: 'newest', label: 'جدیدترین' },
                    { id: 'price_asc', label: 'ارزان‌ترین' },
                    { id: 'price_desc', label: 'گران‌ترین' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSortBy(
                          opt.id as 'featured' | 'discount' | 'newest' | 'price_asc' | 'price_desc'
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        sortBy === opt.id
                          ? 'bg-white dark:bg-[#1A202B] text-neutral-900 dark:text-white shadow-sm font-semibold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Practical filters: brand, price range, in-stock, discounted, and view toggle */}
              <div className="flex flex-col lg:flex-row lg:items-end gap-3 rounded-2xl border border-neutral-200/80 dark:border-neutral-800 bg-white/55 dark:bg-neutral-900/45 p-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                  <label className="text-[11px] text-neutral-500 space-y-1">
                    <span className="block">برند</span>
                    <select
                      value={selectedBrand}
                      onChange={(e) => setSelectedBrand(e.target.value)}
                      aria-label="فیلتر بر اساس برند"
                      className="w-full min-h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#12151B] px-3 py-2 text-xs text-neutral-900 dark:text-white outline-none focus:ring-2 focus:ring-[#C81E3A]/25"
                    >
                      <option value="all">همه برندها ({formatNumberFa(availableBrands.length)})</option>
                      {availableBrands.map((brand) => (
                        <option key={brand} value={brand}>
                          {brand}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-neutral-500 space-y-1">
                    <span className="block">حداقل قیمت (تومان)</span>
                    <input
                      inputMode="numeric"
                      type="number"
                      min="0"
                      value={minPriceFilter}
                      onChange={(e) => setMinPriceFilter(e.target.value)}
                      placeholder="بدون محدودیت"
                      className="w-full min-h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#12151B] px-3 py-2 text-xs text-neutral-900 dark:text-white outline-none focus:ring-2 focus:ring-[#C81E3A]/25"
                    />
                  </label>
                  <label className="text-[11px] text-neutral-500 space-y-1">
                    <span className="block">حداکثر قیمت (تومان)</span>
                    <input
                      inputMode="numeric"
                      type="number"
                      min="0"
                      value={maxPriceFilter}
                      onChange={(e) => setMaxPriceFilter(e.target.value)}
                      placeholder="بدون محدودیت"
                      className="w-full min-h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#12151B] px-3 py-2 text-xs text-neutral-900 dark:text-white outline-none focus:ring-2 focus:ring-[#C81E3A]/25"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="relative inline-flex min-h-11 items-center gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white/80 dark:bg-[#12151B] px-3.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer whitespace-nowrap select-none focus-within:ring-2 focus-within:ring-[#C81E3A]/30">
                    <input
                      type="checkbox"
                      checked={onlyAvailable}
                      onChange={(e) => setOnlyAvailable(e.target.checked)}
                      className="sr-only peer"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                        onlyAvailable
                          ? 'bg-[#C81E3A] border-[#C81E3A] text-white'
                          : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900'
                      }`}
                    >
                      {onlyAvailable && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    فقط موجود
                  </label>
                  <label className="relative inline-flex min-h-11 items-center gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white/80 dark:bg-[#12151B] px-3.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer whitespace-nowrap select-none focus-within:ring-2 focus-within:ring-[#C81E3A]/30">
                    <input
                      type="checkbox"
                      checked={onlyDiscounted}
                      onChange={(e) => setOnlyDiscounted(e.target.checked)}
                      className="sr-only peer"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                        onlyDiscounted
                          ? 'bg-[#C81E3A] border-[#C81E3A] text-white'
                          : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900'
                      }`}
                    >
                      {onlyDiscounted && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    فقط تخفیف‌دار
                  </label>

                  <div
                    role="group"
                    aria-label="حالت نمایش محصولات"
                    className="inline-flex items-center p-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-100/90 dark:bg-neutral-900"
                  >
                    <button
                      type="button"
                      onClick={() => setCatalogLayout('grid')}
                      aria-pressed={catalogLayout === 'grid'}
                      aria-label="نمایش شبکه‌ای"
                      className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                        catalogLayout === 'grid'
                          ? 'bg-white dark:bg-[#1A202B] text-[#C81E3A] shadow-sm'
                          : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCatalogLayout('list')}
                      aria-pressed={catalogLayout === 'list'}
                      aria-label="نمایش لیستی"
                      className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                        catalogLayout === 'list'
                          ? 'bg-white dark:bg-[#1A202B] text-[#C81E3A] shadow-sm'
                          : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Active removable filter chips */}
              {activeFilterCount > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-neutral-500">فیلترهای فعال:</span>
                  {selectedCategory !== 'همه' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('همه')}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      دسته: {selectedCategory} <X className="w-3 h-3" />
                    </button>
                  )}
                  {selectedBrand !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedBrand('all')}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      برند: {selectedBrand} <X className="w-3 h-3" />
                    </button>
                  )}
                  {selectedStoreId !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedStoreId('all')}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      فروشگاه: {stores.find((s) => s.id === selectedStoreId)?.name || 'انتخابی'} <X className="w-3 h-3" />
                    </button>
                  )}
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      جستجو: {searchQuery.trim()} <X className="w-3 h-3" />
                    </button>
                  )}
                  {onlyAvailable && (
                    <button
                      type="button"
                      onClick={() => setOnlyAvailable(false)}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      فقط موجود <X className="w-3 h-3" />
                    </button>
                  )}
                  {onlyDiscounted && (
                    <button
                      type="button"
                      onClick={() => setOnlyDiscounted(false)}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      فقط تخفیف‌دار <X className="w-3 h-3" />
                    </button>
                  )}
                  {(minPriceFilter || maxPriceFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMinPriceFilter('');
                        setMaxPriceFilter('');
                      }}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-[11px] font-medium hover:border-[#C81E3A] cursor-pointer"
                    >
                      بازه قیمت <X className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold text-[#C81E3A] hover:bg-rose-50 dark:hover:bg-rose-950/25 cursor-pointer"
                  >
                    پاک‌کردن همه
                  </button>
                </div>
              )}

              {compareProducts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C81E3A]/25 bg-rose-50/60 px-4 py-3 dark:bg-rose-950/15">
                  <div className="flex items-center gap-2 text-xs font-semibold"><GitCompareArrows className="h-4 w-4 text-[#C81E3A]" /> {formatNumberFa(compareProducts.length)} محصول برای مقایسه انتخاب شده</div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setCompareProducts([])} className="rounded-lg px-3 py-2 text-xs text-neutral-600 dark:text-neutral-300">پاک‌کردن</button>
                    <button type="button" onClick={() => setCompareOpen(true)} className="rounded-lg bg-[#C81E3A] px-4 py-2 text-xs font-semibold text-white">مقایسهٔ انتخاب‌شده‌ها</button>
                  </div>
                </div>
              )}

              {/* Richer Liquid-Glass Product Grid / List */}
              <div
                className={
                  catalogLayout === 'list'
                    ? 'flex flex-col gap-4'
                    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6'
                }
              >
                {visibleProducts.map((product, idx) => {
                  const pricing = getProductPricing(product, siteSettings.campaigns || []);
                  const discount = pricing.discountPercent;
                  const campaignTheme = pricing.campaign
                    ? resolveCampaignTheme(pricing.campaign)
                    : null;
                  const isCompared = compareProducts.some((item) => item.id === product.id);
                  const isWishlisted = wishlistIds.includes(product.id);
                  const effAvail = getEffectiveAvailability(product);
                  const availMeta = AVAILABILITY_LABELS[effAvail];
                  const orderable = isProductOrderable(product);
                  const hasVariants = Boolean(
                    (product.colors && product.colors.length > 0) ||
                      (product.sizes && product.sizes.length > 0)
                  );
                  const cardStyle: CSSProperties = {
                    ...(campaignTheme?.cardBorderStyle || {}),
                    ['--stagger-delay' as string]: `${Math.min(idx % 9, 8) * 45}ms`,
                  };
                  return (
                    <article
                      key={product.id}
                      style={cardStyle}
                      className={`group glass-surface card-interactive product-card-enter border border-white/60 dark:border-neutral-800/80 rounded-3xl overflow-hidden flex ${
                        catalogLayout === 'list' ? 'flex-col sm:flex-row' : 'flex-col'
                      }`}
                    >
                      <div
                        className={`relative bg-[#F4F4F6] dark:bg-neutral-900 overflow-hidden shrink-0 ${
                          catalogLayout === 'list'
                            ? 'aspect-[4/3] sm:w-64 sm:aspect-auto'
                            : 'aspect-[4/3] w-full'
                        }`}
                      >
                        <button
                          type="button"
                          aria-label={`مشاهده جزئیات ${product.title}`}
                          onClick={() => setSelectedProduct(product)}
                          className="w-full h-full cursor-pointer text-right block hover-sheen"
                        >
                          <SafeImage
                            src={product.imageUrl}
                            alt={product.title}
                            priority={idx < 2}
                            width={480}
                            height={360}
                            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                            className="w-full h-full object-cover card-image-zoom"
                          />
                        </button>
                        {discount > 0 && (
                          <span
                            style={campaignTheme?.badgeStyle}
                            className="pointer-events-none absolute right-3 top-3 rounded-lg bg-[#C81E3A] px-2 py-0.5 text-[11px] font-bold text-white shadow tabular-nums transition-transform duration-200 group-hover:scale-105"
                          >
                            {formatNumberFa(discount)}٪-
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleWishlist(product.id)}
                          aria-pressed={isWishlisted}
                          aria-label={isWishlisted ? `حذف ${product.title} از علاقه‌مندی‌ها` : `افزودن ${product.title} به علاقه‌مندی‌ها`}
                          className={`absolute left-3 top-3 w-9 h-9 rounded-xl backdrop-blur-md border flex items-center justify-center shadow-sm transition-transform hover:scale-105 cursor-pointer ${
                            isWishlisted
                              ? 'bg-white/95 border-[#C81E3A]/40 text-[#C81E3A]'
                              : 'bg-white/80 dark:bg-neutral-900/75 border-white/70 dark:border-neutral-700 text-neutral-600 dark:text-neutral-200 hover:text-[#C81E3A]'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-[#C81E3A]' : ''}`} />
                        </button>
                        {effAvail !== 'in_stock' && (
                          <span
                            className={`pointer-events-none absolute left-3 bottom-3 rounded-lg border px-2 py-0.5 text-[10px] font-bold shadow-sm ${availMeta.className}`}
                          >
                            {availMeta.short}
                          </span>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                          <span className="truncate">
                            {product.storeName}
                            {product.brand ? ` · ${product.brand}` : ''}
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0 tabular-nums font-medium text-neutral-700 dark:text-neutral-300">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            {product.rating.toFixed(1)}
                          </span>
                        </div>

                        {product.customLabels && product.customLabels.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {product.customLabels.slice(0, 2).map((lbl) => (
                              <span
                                key={lbl}
                                className="rounded-md bg-slate-900/90 px-2 py-0.5 text-[10px] font-bold text-white dark:bg-white dark:text-slate-900"
                              >
                                {lbl}
                              </span>
                            ))}
                          </div>
                        )}

                        <button
                          onClick={() => setSelectedProduct(product)}
                          className="min-h-[28px] py-0.5 text-right text-base font-bold text-neutral-900 dark:text-white leading-snug line-clamp-2 hover:text-[#C81E3A] transition-colors cursor-pointer"
                        >
                          {product.title}
                        </button>

                        <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6 line-clamp-2">
                          {product.description}
                        </p>

                        {/* Color swatches & size hint */}
                        {hasVariants && (
                          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                            {product.colors && product.colors.length > 0 && (
                              <div className="flex items-center gap-1">
                                {product.colors.slice(0, 5).map((c, idx) => (
                                  <span
                                    key={`${c.name}-${idx}`}
                                    title={c.name}
                                    className="h-3.5 w-3.5 rounded-full border border-black/15 shadow-xs"
                                    style={{ backgroundColor: c.hex }}
                                  />
                                ))}
                                {product.colors.length > 5 && (
                                  <span className="text-[10px] font-semibold">
                                    +{formatNumberFa(product.colors.length - 5)}
                                  </span>
                                )}
                              </div>
                            )}
                            {product.sizes && product.sizes.length > 0 && (
                              <span>{formatNumberFa(product.sizes.length)} سایز</span>
                            )}
                            {product.specs && product.specs.length > 0 && (
                              <span>· {formatNumberFa(product.specs.length)} مشخصه</span>
                            )}
                          </div>
                        )}

                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 pt-0.5">
                          <span>{product.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              orderable
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-rose-600 font-medium'
                            }
                          >
                            {orderable
                              ? `${availMeta.short} (${formatNumberFa(product.stock)} عدد)`
                              : availMeta.label}
                          </span>
                        </div>

                        <div className="mt-auto pt-3 border-t border-neutral-200/70 dark:border-neutral-800/80 space-y-3">
                          <div className="flex items-end justify-between gap-2">
                            <div>
                              {discount > 0 && (
                                <div className="flex flex-wrap items-center gap-2 text-xs mb-0.5">
                                  <span className="line-through text-neutral-400 tabular-nums">
                                    {formatToman(pricing.originalPrice)}
                                  </span>
                                  <span
                                    style={campaignTheme?.noteStyle}
                                    className="text-[#C81E3A] font-bold tabular-nums"
                                  >
                                    {formatNumberFa(discount)}٪ تخفیف
                                  </span>
                                </div>
                              )}
                              <p className="text-base font-bold text-neutral-900 dark:text-white tabular-nums">
                                {formatToman(pricing.finalPrice)}
                              </p>
                              {pricing.campaign?.bannerText && (
                                <p
                                  style={campaignTheme?.noteStyle}
                                  className="mt-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400"
                                >
                                  {pricing.campaign.bannerText}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              disabled={!orderable}
                              onClick={() =>
                                hasVariants ? setSelectedProduct(product) : addToCart(product)
                              }
                              className="brand-btn flex-1 py-2.5 px-3 rounded-xl text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                            >
                              {!orderable
                                ? availMeta.short
                                : hasVariants
                                ? 'انتخاب رنگ/سایز'
                                : 'افزودن به سبد'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(product)}
                              className="py-2.5 px-3 rounded-xl border border-neutral-300/80 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:border-[#C81E3A] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              aria-label="مشاهده جزئیات"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              جزئیات
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleCompareProduct(product)}
                              aria-pressed={isCompared}
                              aria-label={isCompared ? 'حذف از مقایسه' : 'افزودن به مقایسه'}
                              className={`p-2.5 rounded-xl border text-xs cursor-pointer ${isCompared ? 'border-[#C81E3A] bg-rose-50 text-[#C81E3A] dark:bg-rose-950/30' : 'border-neutral-300/80 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-[#C81E3A]'}`}
                            >
                              <GitCompareArrows className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              {filteredProducts.length > visibleCount && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 12)}
                    className="glass-surface px-7 py-3 rounded-xl border border-neutral-300/80 dark:border-neutral-700 text-sm font-semibold text-neutral-900 dark:text-white hover:border-[#C8A24A] transition-colors cursor-pointer"
                  >
                    نمایش محصولات بیشتر ({formatNumberFa(filteredProducts.length - visibleCount)} کالای دیگر)
                  </button>
                </div>
              )}
              {filteredProducts.length === 0 && (
                <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center text-sm text-neutral-500">
                  محصولی با این فیلتر پیدا نشد.
                </div>
              )}
            </section>

            {/* Section 3: Become a Seller Editorial Callout (toggleable by Super Admin) */}
            {siteSettings.showSecondaryBanner !== false && siteSettings.vendorSignupEnabled !== false && (
              <section className="max-w-7xl mx-auto px-4 md:px-6 pb-16 content-auto">
                <div className="grid grid-cols-1 lg:grid-cols-12 luxury-obsidian-surface text-white rounded-3xl overflow-hidden items-stretch border border-[#C8A24A]/25">
                  <div className="lg:col-span-7 p-8 md:p-12 flex flex-col justify-center space-y-4">
                    <h2 className="text-2xl md:text-3xl font-bold leading-snug text-balance">
                      {siteSettings.secondaryBannerTitle || DEFAULT_SITE_SETTINGS.secondaryBannerTitle}
                    </h2>
                    <p className="text-sm text-neutral-300 leading-7 max-w-xl">
                      {siteSettings.secondaryBannerSubtitle || DEFAULT_SITE_SETTINGS.secondaryBannerSubtitle}
                    </p>
                    <div className="pt-2">
                      <button
                        onClick={() => setView('sell')}
                        className="px-6 py-3 rounded-xl bg-white text-neutral-900 text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer"
                      >
                        {siteSettings.secondaryBannerCtaText || 'شروع فروش در بازارآرا'}
                      </button>
                    </div>
                  </div>
                  <div className="lg:col-span-5 min-h-[240px]">
                    <SafeImage
                      src={siteSettings.secondaryBannerUrl}
                      alt="همکاری فروشندگان"
                      width={640}
                      height={420}
                      sizes="(max-width: 1024px) 100vw, 42vw"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </section>
            )}

            <RecentlyViewedStrip
              products={recentProducts}
              campaigns={siteSettings.campaigns || []}
              onSelectProduct={setSelectedProduct}
              onClearHistory={clearRecentHistory}
            />

            {/* Section 3b: Brand & Trust Editorial Strip (real catalog metrics) */}
            <section className="max-w-7xl mx-auto px-4 md:px-6 pb-14 content-auto">
              <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 md:p-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-[#C81E3A] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-neutral-900 dark:text-white tabular-nums">
                        {formatNumberFa(stores.length)} فروشگاه تاییدشده
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
                        احراز هویت مستقل فروشندگان و بررسی اصالت پیش از نمایش کالاها
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-neutral-900 dark:text-white tabular-nums">
                        {formatNumberFa(products.length)} کالای متنوع
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
                        مشخصات فنی کامل، رنگ‌بندی، سایز و موجودی به‌روز در {formatNumberFa(categoryNames.length)} دسته
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Truck className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-neutral-900 dark:text-white">
                        ارسال سریع و ایمن
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
                        ارسال رایگان بالای{' '}
                        <span className="tabular-nums font-medium">
                          {formatToman(siteSettings.freeShippingThreshold ?? 1500000)}
                        </span>{' '}
                        به سراسر ایران
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <RotateCcw className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-neutral-900 dark:text-white">
                        ۷ روز ضمانت بازگشت
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
                        پیگیری شفاف سفارش با کد اختصاصی و پشتیبانی مستقیم خریداران
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 4: Matching Visible FAQ Accordion (synced with FAQPage JSON-LD) */}
            <FaqSection siteName={siteSettings.siteName} />
          </>
        )}

        {view === 'stores' && (
          <section className="max-w-7xl mx-auto px-4 md:px-6 py-10 space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">فروشگاه‌های معتبر</h1>
              <p className="text-sm text-neutral-500 mt-1">
                برای مشاهده محصولات اختصاصی هر فروشنده، روی آن کلیک کنید.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {stores.map((s, idx) => {
                const count = products.filter((p) => p.storeId === s.id).length;
                const storeCardStyle: CSSProperties = {
                  ['--stagger-delay' as string]: `${Math.min(idx, 8) * 50}ms`,
                };
                return (
                  <div
                    key={s.id}
                    style={storeCardStyle}
                    className="group glass-surface card-interactive product-card-enter border border-white/70 dark:border-neutral-800/80 rounded-3xl overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[16/9] w-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden hover-sheen">
                      <SafeImage
                        src={s.bannerUrl || s.logoUrl}
                        alt={s.name}
                        width={640}
                        height={360}
                        sizes="(max-width: 768px) 100vw, 33vw"
                        className="w-full h-full object-cover card-image-zoom"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-neutral-900 dark:text-white">{s.name}</h2>
                        <span className="inline-flex items-center gap-1 text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
                          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                          {s.rating.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {s.category} · {s.city || 'ایران'} · {formatNumberFa(count)} کالا · {formatNumberFa(s.salesCount)} فروش
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6 line-clamp-2">
                        {s.description}
                      </p>
                      <button
                        onClick={() => {
                          setSelectedStoreId(s.id);
                          setSelectedCategory('همه');
                          setView('home');
                        }}
                        className="brand-btn mt-auto w-full py-2.5 rounded-xl text-white text-xs font-semibold cursor-pointer"
                      >
                        مشاهده محصولات فروشگاه
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {view === 'ai' && (
          <Suspense fallback={<div className="max-w-4xl mx-auto px-6 py-16 text-center text-sm text-neutral-500">در حال بارگذاری دستیار هوشمند...</div>}>
            <AiAssistantPanel
              products={products}
              siteSettings={siteSettings}
              integrationConfig={integrationConfig}
            />
          </Suspense>
        )}

        {view === 'sell' && (
          siteSettings.vendorSignupEnabled !== false ? (
            <Suspense fallback={<div className="max-w-4xl mx-auto px-6 py-16 text-center text-sm text-neutral-500">در حال بارگذاری فرم فروشندگان...</div>}>
              <VendorSignupView
                user={user}
                onRequireLogin={() => void handleLogin()}
                siteSettings={siteSettings}
                integrationConfig={integrationConfig}
                onOpenVendorPanel={() => setView('vendor')}
              />
            </Suspense>
          ) : (
            <div className="max-w-2xl mx-auto px-6 py-16 text-center space-y-3">
              <StoreIcon className="w-10 h-10 mx-auto text-neutral-400" />
              <h2 className="text-lg font-bold">ثبت‌نام فروشندگان فعلاً غیرفعال است</h2>
              <p className="text-sm text-neutral-500 leading-7">
                در حال حاضر امکان ثبت درخواست فروشندگی وجود ندارد. برای اطلاع از باز شدن مجدد، صفحه اصلی را دنبال کنید.
              </p>
            </div>
          )
        )}

        {view === 'orders' && (
          user ? (
            <Suspense fallback={<div className="max-w-4xl mx-auto px-6 py-16 text-center text-sm text-neutral-500">در حال بارگذاری سفارش‌ها...</div>}>
              <CustomerOrdersView
                orders={orders}
                onOrderUpdated={(orderId, status) =>
                  setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)))
                }
              />
            </Suspense>
          ) : (
            <div className="max-w-2xl mx-auto px-6 py-16 text-center space-y-4">
              <ShoppingBag className="w-10 h-10 mx-auto text-neutral-400" />
              <h2 className="text-lg font-bold">برای دیدن سفارش‌ها وارد حساب شوید</h2>
              <p className="text-sm text-neutral-500 leading-7">
                با ورود به حساب، تاریخچه سفارش‌ها و وضعیت ارسال آن‌ها را می‌بینید.
              </p>
              <button
                type="button"
                onClick={() => void handleLogin()}
                className="brand-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-sm font-medium cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                ورود به حساب
              </button>
            </div>
          )
        )}

        {view === 'vendor' && (
          isVendorAdmin && user ? (
            <Suspense
              fallback={
                <div className="max-w-7xl mx-auto px-6 py-16 text-center text-sm text-neutral-500">
                  در حال بارگذاری پنل فروشنده...
                </div>
              }
            >
              <VendorPanel
                store={currentVendorStore}
                products={panelProducts}
                orders={orders}
                ownerUid={user.uid}
                adminMember={adminMember}
                siteSettings={siteSettings}
                integrationConfig={integrationConfig}
                onDataChange={refreshAll}
              />
            </Suspense>
          ) : (
            <PortalAuthGate
              mode="vendor"
              siteName={siteSettings.siteName}
              user={user}
              denialMessage={vendorDenialMessage}
              onGoogleLogin={handleLogin}
              onLogout={handleLogout}
              onBackHome={() => setView('home')}
              onGoSignup={() => setView('sell')}
              onVerifiedRefresh={refreshAll}
            />
          )
        )}

        {view === 'admin' && (
          isSuperAdmin && user ? (
            <Suspense
              fallback={
                <div className="max-w-7xl mx-auto px-6 py-16 text-center text-sm text-neutral-500">
                  در حال بارگذاری پنل مدیریت اصلی...
                </div>
              }
            >
              <SuperAdminPanel
                currentUserUid={user.uid}
                currentUserEmail={user.email || ''}
                stores={liveStores}
                products={panelProducts}
                orders={orders}
                admins={allAdmins}
                applications={applications}
                vendorInvites={vendorInvites}
                vendorHandles={vendorHandles}
                settlements={settlements}
                siteSettings={siteSettings}
                integrationConfig={integrationConfig}
                isLiveCatalog={isLiveCatalog}
                loadError={adminLoadError}
                onRefresh={refreshAll}
                onSettingsSaved={(next) => {
                  setSiteSettings(next);
                  writeStorefrontCache({ siteSettings: next });
                }}
                onIntegrationsSaved={(next) => setIntegrationConfig(next)}
              />
            </Suspense>
          ) : !FIREBASE_ENABLED ? (
            <BackendAdminRecoveryGate
              siteName={siteSettings.siteName}
              onBackHome={() => setView('home')}
            />
          ) : (
            <PortalAuthGate
              mode="admin"
              siteName={siteSettings.siteName}
              user={user}
              onGoogleLogin={handleLogin}
              onLogout={handleLogout}
              onBackHome={() => setView('home')}
              onVerifiedRefresh={refreshAll}
            />
          )
        )}
      </main>

      {/* Clean Footer with Enamad & Samandehi Trust Seals */}
      <footer className="border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0F1218] mt-8">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <BrandLogo siteSettings={siteSettings} size="md" subtitle={siteSettings.siteTagline} />
            <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-7 max-w-md">
              {siteSettings.footerAbout || DEFAULT_SITE_SETTINGS.footerAbout}
            </p>
            <p className="text-xs text-neutral-500 font-mono-tabular" dir="ltr">
              {siteSettings.contactPhone} · {siteSettings.contactEmail}
            </p>
          </div>

          <div className="md:col-span-3 space-y-1 text-xs">
            <h3 className="font-bold text-neutral-900 dark:text-white mb-2">دسترسی سریع</h3>
            <button type="button" onClick={() => setView('home')} className="min-h-[32px] flex items-center text-neutral-600 dark:text-neutral-400 hover:text-[#C81E3A] cursor-pointer">
              {siteSettings.navProductsLabel || 'محصولات'}
            </button>
            <button type="button" onClick={() => setView('stores')} className="min-h-[32px] flex items-center text-neutral-600 dark:text-neutral-400 hover:text-[#C81E3A] cursor-pointer">
              {siteSettings.navStoresLabel || 'فروشگاه‌ها'}
            </button>
            {siteSettings.vendorSignupEnabled !== false && (
              <button type="button" onClick={() => setView('sell')} className="min-h-[32px] flex items-center text-neutral-600 dark:text-neutral-400 hover:text-[#C81E3A] cursor-pointer">
                {siteSettings.navSellLabel || 'ثبت‌نام فروشندگان'}
              </button>
            )}
            {siteSettings.aiEnabled !== false && (
              <button type="button" onClick={() => setView('ai')} className="min-h-[32px] flex items-center text-neutral-600 dark:text-neutral-400 hover:text-[#C81E3A] cursor-pointer">
                {siteSettings.navAiLabel || 'دستیار خرید هوشمند'}
              </button>
            )}
          </div>

          {(siteSettings.enamadEnabled !== false || siteSettings.samandehiEnabled !== false) && (
            <div className="md:col-span-4 space-y-3">
              <h3 className="font-bold text-xs text-neutral-900 dark:text-white">نمادهای اعتماد و اصالت کسب‌وکار</h3>
              <div className="flex flex-wrap items-stretch gap-3">
                {siteSettings.enamadEnabled !== false && (() => {
                  const verifyOk = isSafeHttpUrl(siteSettings.enamadVerifyUrl);
                  const logoOk = isSafeImageUrl(siteSettings.enamadLogoUrl);
                  const cardContent = (
                    <>
                      {logoOk ? (
                        <img
                          src={siteSettings.enamadLogoUrl}
                          alt="نماد اعتماد الکترونیکی"
                          loading="lazy"
                          className="w-12 h-12 object-contain mx-auto mb-1.5 rounded"
                        />
                      ) : (
                        <ShieldCheck className="w-7 h-7 text-blue-700 dark:text-blue-400 mx-auto mb-1.5" />
                      )}
                      <p className="text-[11px] font-bold text-neutral-900 dark:text-white">نماد اعتماد</p>
                      <p className="text-[10px] text-neutral-500 mt-0.5 line-clamp-1 max-w-[120px] mx-auto">
                        {siteSettings.enamadCode || 'آماده اتصال اینماد'}
                      </p>
                      {verifyOk && (
                        <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                          استعلام اصالت
                          <ExternalLink className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </>
                  );
                  return verifyOk ? (
                    <a
                      href={siteSettings.enamadVerifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="origin"
                      className="border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 rounded-xl px-4 py-3 text-center bg-neutral-50 dark:bg-neutral-900 min-w-[130px] transition-colors flex flex-col justify-center"
                    >
                      {cardContent}
                    </a>
                  ) : (
                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl px-4 py-3 text-center bg-neutral-50 dark:bg-neutral-900 min-w-[130px] flex flex-col justify-center">
                      {cardContent}
                    </div>
                  );
                })()}

                {siteSettings.samandehiEnabled !== false && (() => {
                  const verifyOk = isSafeHttpUrl(siteSettings.samandehiVerifyUrl);
                  const logoOk = isSafeImageUrl(siteSettings.samandehiLogoUrl);
                  const cardContent = (
                    <>
                      {logoOk ? (
                        <img
                          src={siteSettings.samandehiLogoUrl}
                          alt="نشان ملی ثبت رسانه‌های دیجیتال"
                          loading="lazy"
                          className="w-12 h-12 object-contain mx-auto mb-1.5 rounded"
                        />
                      ) : (
                        <ShieldCheck className="w-7 h-7 text-emerald-700 dark:text-emerald-400 mx-auto mb-1.5" />
                      )}
                      <p className="text-[11px] font-bold text-neutral-900 dark:text-white">نشان ملی</p>
                      <p className="text-[10px] text-neutral-500 mt-0.5 line-clamp-1 max-w-[120px] mx-auto">
                        {siteSettings.samandehiCode || 'آماده ثبت ساماندهی'}
                      </p>
                      {verifyOk && (
                        <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          استعلام اصالت
                          <ExternalLink className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </>
                  );
                  return verifyOk ? (
                    <a
                      href={siteSettings.samandehiVerifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="origin"
                      className="border border-neutral-200 dark:border-neutral-800 hover:border-emerald-500 rounded-xl px-4 py-3 text-center bg-neutral-50 dark:bg-neutral-900 min-w-[130px] transition-colors flex flex-col justify-center"
                    >
                      {cardContent}
                    </a>
                  ) : (
                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl px-4 py-3 text-center bg-neutral-50 dark:bg-neutral-900 min-w-[130px] flex flex-col justify-center">
                      {cardContent}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
        <div className="border-t border-neutral-800 bg-[#08080A] py-5 px-4 flex flex-col items-center gap-3 text-center">
          <p className="text-[11px] text-neutral-400">
            {siteSettings.footerCopyright || `تمامی حقوق مادی و معنوی برای ${siteSettings.siteName} محفوظ است.`}
          </p>
          {(() => {
            const sigText =
              (siteSettings.footerSignatureText || '').trim() ||
              '𝑫𝒆𝒔𝒊𝒈𝒏𝒆𝒅 & 𝑫𝒆𝒗𝒆𝒍𝒐𝒑𝒆𝒅 𝒃𝒚 𝑨𝒍𝒑𝒉𝒂';
            const sigUrl = (siteSettings.footerSignatureUrl || '').trim();
            const hasLink = isSafeHttpUrl(sigUrl);
            if (hasLink) {
              return (
                <a
                  href={sigUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="alpha-signature-badge inline-flex items-center justify-center gap-2 rounded-full px-7 py-2.5 cursor-pointer"
                >
                  <span className="alpha-signature-text text-sm md:text-[15px] font-semibold tracking-wide select-none">
                    {sigText}
                  </span>
                </a>
              );
            }
            return (
              <div
                dir="ltr"
                className="alpha-signature-badge inline-flex items-center justify-center rounded-full px-7 py-2.5"
              >
                <span className="alpha-signature-text text-sm md:text-[15px] font-semibold tracking-wide select-none">
                  {sigText}
                </span>
              </div>
            );
          })()}
        </div>
      </footer>

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cart}
        onUpdateQty={updateCartQty}
        onRemove={removeCartItem}
        onClear={() => setCart([])}
        siteSettings={siteSettings}
        campaigns={siteSettings.campaigns || []}
        onCampaignUsed={(campaignIds) => setSiteSettings((prev) => {
          const used = new Set(campaignIds);
          const next = {
            ...prev,
            campaigns: (prev.campaigns || []).map((campaign) => used.has(campaign.id)
              ? { ...campaign, usedCount: Math.max(0, Number(campaign.usedCount) || 0) + 1 }
              : campaign),
          };
          writeStorefrontCache({ siteSettings: next, stores, products });
          return next;
        })}
        integrationConfig={integrationConfig}
        user={user}
        onRequireLogin={() => void handleLogin()}
        onOrderCreated={(newOrder) => setOrders((prev) => [newOrder, ...prev])}
      />

      {wishlistOpen && (
        <Suspense fallback={null}>
          <WishlistDrawer
            open={wishlistOpen}
            products={wishlistProducts}
            campaigns={siteSettings.campaigns || []}
            onClose={() => setWishlistOpen(false)}
            onRemove={(id) => toggleWishlist(id)}
            onClearAll={clearWishlist}
            onSelectProduct={setSelectedProduct}
            onAddToCart={addToCart}
          />
        </Suspense>
      )}

      {selectedProduct && (
        <Suspense fallback={null}>
          <ProductDetailModal
            product={selectedProduct}
            campaigns={siteSettings.campaigns || []}
            allProducts={products}
            isWishlisted={wishlistIds.includes(selectedProduct.id)}
            onToggleWishlist={toggleWishlist}
            onSelectProduct={setSelectedProduct}
            onClose={() => setSelectedProduct(null)}
            onAddToCart={addToCart}
          />
        </Suspense>
      )}

      {compareOpen && (
        <Suspense fallback={null}>
          <ProductComparePanel
            products={compareProducts}
            campaigns={siteSettings.campaigns || []}
            onRemove={(id) => setCompareProducts((prev) => prev.filter((item) => item.id !== id))}
            onClear={() => setCompareProducts([])}
            onClose={() => setCompareOpen(false)}
          />
        </Suspense>
      )}

      {view !== 'ai' && view !== 'admin' && view !== 'vendor' && (
        <Suspense fallback={null}>
          <FloatingAiWidget
            products={products}
            siteSettings={siteSettings}
            integrationConfig={integrationConfig}
            onExpandFullPage={() => setView('ai')}
          />
        </Suspense>
      )}

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-4 py-2.5 rounded-xl bg-neutral-900/95 dark:bg-white/95 text-white dark:text-neutral-900 text-xs font-medium shadow-xl text-center leading-6"
        >
          {toastMessage}
        </div>
      )}

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="بازگشت به بالای صفحه"
          className="fixed bottom-5 right-5 z-30 w-11 h-11 rounded-full glass-surface border border-white/70 dark:border-neutral-700 text-neutral-800 dark:text-white flex items-center justify-center hover:border-[#C81E3A] transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
