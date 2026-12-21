import { apiUrl } from '../lib/api';
import { useMemo, useState } from 'react';
import {
  Bot,
  KeyRound,
  LayoutDashboard,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Store as StoreIcon,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatNumberFa,
  formatToman,
  makeSafeId,
  ORDER_STATUS_LABELS,
  resolveCategoryNames,
  slugifyAscii,
} from '../lib/format';
import { SITE_IMAGES } from '../data/showcase';
import type {
  AdminMember,
  IntegrationConfig,
  Order,
  Product,
  ProductAvailabilityLabel,
  ProductColor,
  ProductSpec,
  SiteSettings,
  Store,
} from '../types';
import { AVAILABILITY_LABELS, getEffectiveAvailability, isValidRuleUrl } from '../lib/format';
import { sendAdminTelegramMessage, sendOrderSms } from '../lib/notifications';
import { SafeImage } from './SafeImage';
import { ImageUploadField } from './ImageUploadField';
import { ProductVariantEditor } from './ProductVariantEditor';
import { DigikalaImporterBox, type ImportedDigikalaProduct } from './DigikalaImporterBox';

interface VendorPanelProps {
  store: Store | null;
  products: Product[];
  orders: Order[];
  ownerUid: string;
  adminMember?: AdminMember | null;
  siteSettings?: SiteSettings;
  integrationConfig?: IntegrationConfig;
  onDataChange: () => void;
}

type VendorTab = 'overview' | 'products' | 'orders' | 'settings';

export function VendorPanel({
  store,
  products,
  orders,
  ownerUid,
  adminMember,
  siteSettings,
  integrationConfig,
  onDataChange,
}: VendorPanelProps) {
  const [tab, setTab] = useState<VendorTab>('overview');
  const limits = {
    maxProducts: adminMember?.maxProducts ?? 50,
    maxDiscountPercent: adminMember?.maxDiscountPercent ?? 50,
    maxStockPerProduct: adminMember?.maxStockPerProduct ?? 1000,
    maxImagesPerProduct: adminMember?.maxImagesPerProduct ?? 4,
    maxDailyAiRequests: adminMember?.maxDailyAiRequests ?? 20,
    canManageProducts: adminMember?.canManageProducts !== false,
    canManageOrders: adminMember?.canManageOrders !== false,
    canUseAi: adminMember?.canUseAi !== false,
    canEditPrices: adminMember?.canEditPrices !== false,
    canDeleteProducts: adminMember?.canDeleteProducts !== false,
    canPublishDirectly: adminMember?.canPublishDirectly !== false,
    canViewCustomerPhone: adminMember?.canViewCustomerPhone !== false,
    canImportFromDigikala: adminMember?.canImportFromDigikala !== false,
  };
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);

  const categoryNames = useMemo(() => resolveCategoryNames(siteSettings), [siteSettings]);

  // Product form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(store?.category || categoryNames[0] || 'کالای دیجیتال');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('0');
  const [compareAtPrice, setCompareAtPrice] = useState('');
  const [stock, setStock] = useState('10');
  const [imageUrl, setImageUrl] = useState(SITE_IMAGES.smartphone);
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [colors, setColors] = useState<ProductColor[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [specs, setSpecs] = useState<ProductSpec[]>([]);
  const [availabilityLabel, setAvailabilityLabel] = useState<ProductAvailabilityLabel>('in_stock');
  const [customLabels, setCustomLabels] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [seoKeywords, setSeoKeywords] = useState('');
  const [status, setStatus] = useState<'published' | 'draft'>('published');

  // Store settings form
  const [sName, setSName] = useState(store?.name || '');
  const [sDesc, setSDesc] = useState(store?.description || '');
  const [sCity, setSCity] = useState(store?.city || '');
  const [sCategory, setSCategory] = useState(store?.category || categoryNames[0] || 'کالای دیجیتال');
  const [sLogoUrl, setSLogoUrl] = useState(store?.logoUrl || '');
  const [sBannerUrl, setSBannerUrl] = useState(store?.bannerUrl || '');

  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [productAvailFilter, setProductAvailFilter] = useState<'all' | 'low' | 'published' | 'draft'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | Order['status']>('all');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const activeStoreId = store?.id || '';
  const vendorProducts = useMemo(
    () => (activeStoreId ? products.filter((p) => p.storeId === activeStoreId) : []),
    [products, activeStoreId]
  );
  const normalizedProductSearch = productSearch.trim().toLocaleLowerCase();
  const filteredVendorProducts = useMemo(() => vendorProducts.filter((p) => {
    if (productCategoryFilter !== 'all' && p.category !== productCategoryFilter) return false;
    if (productAvailFilter === 'low' && p.stock > 5) return false;
    if (productAvailFilter === 'published' && p.status !== 'published') return false;
    if (productAvailFilter === 'draft' && p.status !== 'draft') return false;
    if (!normalizedProductSearch) return true;
    return (p.title || '').toLocaleLowerCase().includes(normalizedProductSearch) ||
      (p.category || '').toLocaleLowerCase().includes(normalizedProductSearch) ||
      (p.brand || '').toLocaleLowerCase().includes(normalizedProductSearch);
  }), [vendorProducts, productCategoryFilter, productAvailFilter, normalizedProductSearch]);
  const lowStockCount = useMemo(
    () => vendorProducts.reduce((count, p) => count + (p.stock <= 5 ? 1 : 0), 0),
    [vendorProducts]
  );
  const vendorOrders = useMemo(
    () => (activeStoreId ? orders.filter((o) => o.storeIds.includes(activeStoreId)) : []),
    [orders, activeStoreId]
  );
  const normalizedOrderSearch = orderSearch.trim().toLocaleLowerCase();
  const filteredVendorOrders = useMemo(() => vendorOrders.filter((o) => {
    if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
    if (!normalizedOrderSearch) return true;
    return (o.trackingCode || '').toLocaleLowerCase().includes(normalizedOrderSearch) ||
      (o.customerName || '').toLocaleLowerCase().includes(normalizedOrderSearch) ||
      (limits.canViewCustomerPhone && (o.customerPhone || '').toLocaleLowerCase().includes(normalizedOrderSearch));
  }), [vendorOrders, orderStatusFilter, normalizedOrderSearch, limits.canViewCustomerPhone]);
  const pendingVendorOrders = useMemo(
    () => vendorOrders.reduce((count, order) => count + (order.status === 'pending' || order.status === 'processing' ? 1 : 0), 0),
    [vendorOrders]
  );
  const vendorRevenue = useMemo(() => vendorOrders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.items
      .filter((item) => item.storeId === activeStoreId)
      .reduce((subtotal, item) => subtotal + item.price * item.quantity, 0), 0),
  [vendorOrders, activeStoreId]);

  const chartData = useMemo(() => [...vendorProducts]
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 6)
    .map((p) => ({ name: p.title.slice(0, 14), stock: p.stock })), [vendorProducts]);

  if (!store) {
    return (
      <section className="max-w-4xl mx-auto px-6 py-16 text-center">
        <StoreIcon className="w-12 h-12 text-neutral-300 dark:text-neutral-700 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-neutral-900 dark:text-white mb-2">
          هنوز فروشگاهی به حساب شما اختصاص داده نشده است
        </h2>
        <p className="text-sm text-neutral-500">
          پس از تایید درخواست فروشندگی توسط مدیر اصلی، پنل مدیریت اختصاصی فروشگاه شما فعال خواهد شد.
        </p>
      </section>
    );
  }


  const openNewProduct = () => {
    if (!limits.canManageProducts) {
      setMsg('دسترسی افزودن و مدیریت محصول توسط مدیر اصلی محدود شده است.');
      return;
    }
    if (vendorProducts.length >= limits.maxProducts) {
      setMsg(`به سقف مجاز تعداد محصولات فروشگاه (${formatNumberFa(limits.maxProducts)} کالا) رسیده‌اید.`);
      return;
    }
    setEditingProduct(null);
    setTitle('');
    setCategory(store.category);
    setBrand('');
    setPrice('1000000');
    setCompareAtPrice('');
    setStock('10');
    setImageUrl(SITE_IMAGES.smartphone);
    setGalleryUrls([]);
    setColors([]);
    setSizes([]);
    setSpecs([]);
    setAvailabilityLabel('in_stock');
    setCustomLabels([]);
    setDescription('');
    setSeoTitle('');
    setSeoDescription('');
    setSeoKeywords('');
    setStatus(limits.canPublishDirectly ? 'published' : 'draft');
    setShowProductForm(true);
    setMsg('');
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setTitle(p.title);
    setCategory(p.category);
    setBrand(p.brand || '');
    setPrice(String(p.price));
    setCompareAtPrice(p.compareAtPrice ? String(p.compareAtPrice) : '');
    setStock(String(p.stock));
    setImageUrl(p.imageUrl);
    setGalleryUrls(p.galleryUrls || []);
    setColors(p.colors || []);
    setSizes(p.sizes || []);
    setSpecs(p.specs || []);
    setAvailabilityLabel(p.availabilityLabel || (p.stock > 0 ? 'in_stock' : 'out_of_stock'));
    setCustomLabels(p.customLabels || []);
    setDescription(p.description);
    setSeoTitle(p.seoTitle || '');
    setSeoDescription(p.seoDescription || '');
    setSeoKeywords(p.seoKeywords || '');
    setStatus(p.status);
    setShowProductForm(true);
    setMsg('');
  };

  const aiGlobalEnabled = siteSettings?.aiEnabled !== false && limits.canUseAi;
  const aiCopyEnabled = aiGlobalEnabled && siteSettings?.aiModesCopyEnabled !== false;
  const aiSeoEnabled = aiGlobalEnabled && siteSettings?.aiModesSeoEnabled !== false;

  const getAiPayloadExtras = (mode: 'product_copy' | 'seo_meta') => {
    const provider = integrationConfig?.aiActiveProvider || 'gemini';
    const model =
      provider === 'openai'
        ? integrationConfig?.aiOpenAiModel
        : provider === 'openrouter'
        ? integrationConfig?.aiOpenRouterModel
        : provider === 'custom'
        ? integrationConfig?.aiCustomModel
        : integrationConfig?.aiGeminiModel;
    const systemPrompt =
      mode === 'product_copy'
        ? integrationConfig?.aiSystemPromptCopy
        : integrationConfig?.aiSystemPromptSeo;

    return {
      provider,
      model: model || undefined,
      customBaseUrl: provider === 'custom' ? integrationConfig?.aiCustomBaseUrl || undefined : undefined,
      systemPrompt: systemPrompt || undefined,
      fallbackToGemini: integrationConfig?.aiFallbackToGemini !== false,
      maxPromptLength: siteSettings?.aiMaxPromptLength ?? integrationConfig?.aiMaxPromptLength ?? 600,
      dailyLimit: Math.min(
        siteSettings?.aiDailyLimit ?? integrationConfig?.aiDailyLimitPerUser ?? 30,
        limits.maxDailyAiRequests
      ),
      cooldownSec: integrationConfig?.aiRequestCooldownSec ?? 3,
    };
  };

  const generateAiCopy = async () => {
    if (!aiCopyEnabled) {
      setMsg('تولید توضیحات با هوش مصنوعی توسط مدیر اصلی غیرفعال شده است.');
      return;
    }
    if (!title.trim()) {
      setMsg('ابتدا نام محصول را وارد کنید.');
      return;
    }
    setAiBusy(true);
    setMsg('');
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'product_copy',
          prompt: `نام محصول: ${title} | دسته: ${category} | برند: ${brand || 'متفرقه'} | قیمت: ${formatToman(Number(price) || 0)}`.slice(0, 1500),
          ...getAiPayloadExtras('product_copy'),
        }),
      });
      const rawText = await res.text();
      let data: { text?: string; error?: string } = {};
      try {
        data = JSON.parse(rawText) as { text?: string; error?: string };
      } catch {
        data = { error: `پاسخ نامعتبر از سرور (کد ${res.status})` };
      }
      if (!res.ok) {
        setMsg(data.error || 'خطا در هوش مصنوعی');
      } else if (data.text) {
        setDescription(data.text.slice(0, 4000));
        setMsg('توضیحات محصول توسط هوش مصنوعی تولید شد.');
      }
    } catch {
      setMsg('عدم دسترسی به سرویس هوش مصنوعی.');
    } finally {
      setAiBusy(false);
    }
  };

  const generateAiSeo = async () => {
    if (!aiSeoEnabled) {
      setMsg('تولید سئو با هوش مصنوعی توسط مدیر اصلی غیرفعال شده است.');
      return;
    }
    if (!title.trim()) {
      setMsg('ابتدا نام محصول را وارد کنید.');
      return;
    }
    setAiBusy(true);
    setMsg('');
    try {
      const res = await fetch(apiUrl('/api/ai/assistant'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'seo_meta',
          prompt: `عنوان محصول: ${title}\nدسته‌بندی: ${category}\nتوضیحات: ${description.slice(0, 300)}`.slice(0, 1500),
          ...getAiPayloadExtras('seo_meta'),
        }),
      });
      const rawText = await res.text();
      let data: {
        result?: { seoTitle?: string; seoDescription?: string; keywords?: string[] | string };
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText) as typeof data;
      } catch {
        data = { error: `پاسخ نامعتبر از سرور (کد ${res.status})` };
      }
      if (!res.ok) {
        setMsg(data.error || 'خطا در تولید سئو');
      } else if (data.result) {
        setSeoTitle((data.result.seoTitle || '').slice(0, 120));
        setSeoDescription((data.result.seoDescription || '').slice(0, 320));
        const kw = Array.isArray(data.result.keywords)
          ? data.result.keywords.filter(Boolean).join('، ')
          : typeof data.result.keywords === 'string'
          ? data.result.keywords
          : '';
        if (kw) setSeoKeywords(kw.slice(0, 240));
        setMsg('متادیتای سئوی گوگل (عنوان، توضیحات و کلمات کلیدی) تولید شد.');
      }
    } catch {
      setMsg('عدم دسترسی به سرویس هوش مصنوعی.');
    } finally {
      setAiBusy(false);
    }
  };

  const notifyLowStock = (productTitle: string, nextStock: number) => {
    if (nextStock > 3) return;
    if (!integrationConfig?.telegramNotifyLowStock) return;
    void sendAdminTelegramMessage(
      { siteSettings, integrationConfig },
      `هشدار موجودی کم\nفروشگاه: ${store?.name || '-'}\nمحصول: ${productTitle}\nموجودی: ${formatNumberFa(nextStock)}`
    );
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) {
      setMsg('فروشگاه معتبر یافت نشد. صفحه را بروزرسانی کنید.');
      return;
    }
    if (!limits.canManageProducts) {
      setMsg('دسترسی ثبت یا ویرایش محصول توسط مدیر اصلی محدود شده است.');
      return;
    }
    if (!editingProduct && vendorProducts.length >= limits.maxProducts) {
      setMsg(`به سقف مجاز تعداد محصولات فروشگاه (${formatNumberFa(limits.maxProducts)} کالا) رسیده‌اید.`);
      return;
    }
    if (title.trim().length < 2) {
      setMsg('نام محصول باید حداقل ۲ کاراکتر باشد.');
      return;
    }
    if (!imageUrl.trim() || !isValidRuleUrl(imageUrl.trim())) {
      setMsg('تصویر محصول معتبر نیست.');
      return;
    }
    const numPrice =
      editingProduct && !limits.canEditPrices
        ? editingProduct.price
        : Math.max(0, Number(price) || 0);
    const numCompare =
      editingProduct && !limits.canEditPrices
        ? editingProduct.compareAtPrice
        : compareAtPrice
        ? Math.max(0, Number(compareAtPrice) || 0)
        : undefined;
    if (numCompare && numCompare > numPrice && numPrice > 0) {
      const discountPct = Math.round(((numCompare - numPrice) / numCompare) * 100);
      if (discountPct > limits.maxDiscountPercent) {
        setMsg(
          `درصد تخفیف (${formatNumberFa(discountPct)}٪) بیشتر از سقف مجاز فروشگاه شما (${formatNumberFa(limits.maxDiscountPercent)}٪) است.`
        );
        return;
      }
    }
    const rawStock = Math.max(0, Math.floor(Number(stock) || 0));
    if (rawStock > limits.maxStockPerProduct) {
      setMsg(
        `موجودی واردشده از سقف مجاز هر کالا (${formatNumberFa(limits.maxStockPerProduct)} عدد) بیشتر است.`
      );
      return;
    }
    const numStock = rawStock;
    const effectiveStatus: 'published' | 'draft' = limits.canPublishDirectly ? status : 'draft';
    const maxGallery = Math.max(0, limits.maxImagesPerProduct - 1);
    setBusy(true);
    setMsg('');

    try {
      if (editingProduct) {
        const updatePayload: Record<string, unknown> = {
          title: title.trim().slice(0, 200),
          slug: slugifyAscii(title, 'product'),
          category,
          brand: brand.trim().slice(0, 80),
          price: numPrice,
          stock: numStock,
          imageUrl: imageUrl.trim().slice(0, 200000),
          galleryUrls: galleryUrls.slice(0, maxGallery).map((u) => u.trim().slice(0, 130000)).filter(Boolean),
          colors: colors.slice(0, 12),
          sizes: sizes.slice(0, 12),
          specs: specs.slice(0, 20),
          availabilityLabel,
          customLabels: customLabels.slice(0, 4),
          description: description.trim().slice(0, 4000),
          seoTitle: seoTitle.trim().slice(0, 120),
          seoDescription: seoDescription.trim().slice(0, 320),
          seoKeywords: seoKeywords.trim().slice(0, 240),
          status: effectiveStatus,
          updatedAt: serverTimestamp(),
        };
        updatePayload.compareAtPrice =
          numCompare !== undefined && numCompare > 0 ? numCompare : deleteField();
        await updateDoc(doc(db, 'products', editingProduct.id), updatePayload);
        setMsg('محصول با موفقیت ویرایش شد.');
      } else {
        const id = makeSafeId('prod');
        const payload: Record<string, unknown> = {
          id,
          storeId: store.id,
          storeName: store.name,
          ownerUid,
          title: title.trim().slice(0, 200),
          slug: slugifyAscii(title, 'product'),
          category,
          brand: brand.trim().slice(0, 80),
          price: numPrice,
          stock: numStock,
          imageUrl: imageUrl.trim().slice(0, 200000),
          galleryUrls: galleryUrls.slice(0, maxGallery).map((u) => u.trim().slice(0, 130000)).filter(Boolean),
          colors: colors.slice(0, 12),
          sizes: sizes.slice(0, 12),
          specs: specs.slice(0, 20),
          availabilityLabel,
          customLabels: customLabels.slice(0, 4),
          description: description.trim().slice(0, 4000),
          seoTitle: seoTitle.trim().slice(0, 120),
          seoDescription: seoDescription.trim().slice(0, 320),
          seoKeywords: seoKeywords.trim().slice(0, 240),
          status: effectiveStatus,
          featured: false,
          rating: 5,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (numCompare !== undefined && numCompare > 0) payload.compareAtPrice = numCompare;
        await setDoc(doc(collection(db, 'products'), id), payload);
        setMsg(
          limits.canPublishDirectly
            ? 'محصول جدید با موفقیت ثبت شد.'
            : 'محصول جدید به صورت پیش‌نویس ثبت شد و پس از تایید مدیر اصلی منتشر می‌شود.'
        );
      }
      setShowProductForm(false);
      notifyLowStock(title.trim().slice(0, 200), numStock);
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'products');
      } catch {
        setMsg('ذخیره محصول انجام نشد. لطفاً ورودی‌ها و مجوز دسترسی را بررسی کنید.');
      }
    } finally {
      setBusy(false);
    }
  };

  const deleteProduct = async (productId: string) => {
    if (!limits.canDeleteProducts) {
      setMsg('مجوز حذف محصول برای فروشگاه شما توسط مدیر اصلی غیرفعال شده است.');
      return;
    }
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'products', productId));
      if (editingProduct?.id === productId) {
        setEditingProduct(null);
        setShowProductForm(false);
      }
      setMsg('محصول با موفقیت حذف شد.');
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
      } catch {
        setMsg('حذف محصول انجام نشد. لطفاً دوباره تلاش کنید.');
      }
    } finally {
      setBusy(false);
    }
  };

  const quickAdjustStock = async (p: Product, delta: number) => {
    const nextStock = Math.min(limits.maxStockPerProduct, Math.max(0, p.stock + delta));
    if (nextStock === p.stock) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'products', p.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
      setMsg(`موجودی «${p.title}» به ${formatNumberFa(nextStock)} عدد تغییر یافت.`);
      notifyLowStock(p.title, nextStock);
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `products/${p.id}`);
      } catch {
        setMsg('تغییر موجودی انجام نشد.');
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleProductPublish = async (p: Product) => {
    const nextStatus = p.status === 'published' ? 'draft' : 'published';
    if (nextStatus === 'published' && !limits.canPublishDirectly) {
      setMsg('انتشار مستقیم محصول برای فروشگاه شما نیاز به تایید مدیر اصلی دارد.');
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db, 'products', p.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setMsg(
        `وضعیت «${p.title}» به ${nextStatus === 'published' ? 'منتشر شده' : 'پیش‌نویس'} تغییر کرد.`
      );
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `products/${p.id}`);
      } catch {
        setMsg('تغییر وضعیت انتشار انجام نشد.');
      }
    } finally {
      setBusy(false);
    }
  };

  const updateOrderStatus = async (orderId: string, newStatus: Order['status']) => {
    if (!limits.canManageOrders) {
      setMsg('دسترسی تغییر وضعیت سفارش توسط مدیر اصلی محدود شده است.');
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: newStatus,
        updatedAt: serverTimestamp(),
      });
      const targetOrder = orders.find((o) => o.id === orderId);
      if (newStatus === 'shipped' && integrationConfig?.smsOrderShipped && targetOrder?.customerPhone) {
        void sendOrderSms(
          { siteSettings, integrationConfig },
          targetOrder.customerPhone,
          `سفارش شما با کد پیگیری ${targetOrder.trackingCode} ارسال شد. ${siteSettings?.siteName || 'بازارآرا'}`
        );
      }
      setMsg('وضعیت سفارش بروزرسانی شد.');
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
      } catch {
        setMsg('تغییر وضعیت سفارش انجام نشد.');
      }
    } finally {
      setBusy(false);
    }
  };

  const saveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sName.trim().length < 2) {
      setMsg('نام فروشگاه باید حداقل ۲ کاراکتر باشد.');
      return;
    }
    if (sLogoUrl.trim() && !isValidRuleUrl(sLogoUrl.trim())) {
      setMsg('آدرس لوگوی فروشگاه معتبر نیست.');
      return;
    }
    if (sBannerUrl.trim() && !isValidRuleUrl(sBannerUrl.trim())) {
      setMsg('آدرس بنر فروشگاه معتبر نیست.');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      await updateDoc(doc(db, 'stores', store.id), {
        name: sName.trim().slice(0, 120),
        description: sDesc.trim().slice(0, 1000),
        city: sCity.trim().slice(0, 80),
        category: sCategory,
        logoUrl: sLogoUrl.trim().slice(0, 90000),
        bannerUrl: sBannerUrl.trim().slice(0, 200000),
        updatedAt: serverTimestamp(),
      });
      setMsg('اطلاعات فروشگاه ذخیره شد.');
      onDataChange();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
      } catch {
        setMsg('خطا در ذخیره تنظیمات فروشگاه.');
      }
    } finally {
      setBusy(false);
    }
  };

  const navItems: { id: VendorTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'آمار فروشگاه', icon: LayoutDashboard },
    { id: 'products', label: 'محصولات من', icon: Package },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart },
    { id: 'settings', label: 'تنظیمات و بنر', icon: StoreIcon },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Sidebar */}
      <aside className="lg:col-span-3 glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-4 lg:sticky lg:top-20">
        <div className="px-3 pb-4 mb-3 border-b border-neutral-100 dark:border-neutral-800">
          <p className="text-xs text-neutral-500 mb-1">پنل مدیریت فروشگاه</p>
          <h2 className="text-base font-bold text-neutral-900 dark:text-white truncate">{store.name}</h2>
          <p className="text-xs text-neutral-500 mt-1">
            کمیسیون: <span className="tabular-nums">{formatNumberFa(store.commissionRate)}٪</span>
          </p>
        </div>
        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setMsg('');
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C81E3A] text-white'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="lg:col-span-9 space-y-6">
        {msg && (
          <div className="text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 px-4 py-3 rounded-xl">
            {msg}
          </div>
        )}

        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
              <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 mb-1">فروش ثبت‌شده</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatToman(vendorRevenue)}
                </p>
              </div>
              <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 mb-1">تعداد محصولات</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatNumberFa(vendorProducts.length)}
                </p>
              </div>
              <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 mb-1">سفارش‌های مرتبط</p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white tabular-nums">
                  {formatNumberFa(vendorOrders.length)}
                </p>
              </div>
              <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 mb-1">هشدار موجودی کم (≤ ۵)</p>
                <p className={`text-lg font-bold tabular-nums ${lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {formatNumberFa(lowStockCount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('orders')}
                className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-5 text-right hover:border-[#C81E3A]/40 transition-colors"
                aria-label="مشاهده سفارش‌های نیازمند رسیدگی"
              >
                <p className="text-xs text-neutral-500 mb-1">سفارش‌های نیازمند رسیدگی</p>
                <p className={`text-lg font-bold tabular-nums ${pendingVendorOrders > 0 ? 'text-[#C81E3A]' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {formatNumberFa(pendingVendorOrders)}
                </p>
              </button>
            </div>

            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl p-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-neutral-600 dark:text-neutral-300">
              <strong className="text-neutral-900 dark:text-white">سهمیه و محدودیت‌های فعال فروشگاه:</strong>
              <span className="tabular-nums">
                محصولات: {formatNumberFa(vendorProducts.length)} / {formatNumberFa(limits.maxProducts)}
              </span>
              <span className="tabular-nums">
                سقف تخفیف: {formatNumberFa(limits.maxDiscountPercent)}٪
              </span>
              <span className="tabular-nums">
                سقف موجودی هر کالا: {formatNumberFa(limits.maxStockPerProduct)}
              </span>
              <span className="tabular-nums">
                سهمیه AI روزانه: {limits.canUseAi ? formatNumberFa(limits.maxDailyAiRequests) : 'غیرفعال'}
              </span>
              <span>
                انتشار: {limits.canPublishDirectly ? 'مستقیم' : 'نیاز به تایید مدیر'}
              </span>
              {adminMember?.credentialNote && (
                <span className="text-[#C81E3A] font-medium">یادداشت مدیر: {adminMember.credentialNote}</span>
              )}
            </div>

            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-white mb-4">
                ۶ محصول با کمترین موجودی
              </h3>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="stock" fill="#C81E3A" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'products' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">محصولات فروشگاه</h3>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  نمایش {formatNumberFa(filteredVendorProducts.length)} از {formatNumberFa(vendorProducts.length)} کالا
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-48 sm:w-56">
                  <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="جستجو در محصولات..."
                    className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                  />
                </div>
                <select
                  value={productCategoryFilter}
                  onChange={(e) => setProductCategoryFilter(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                >
                  <option value="all">همه دسته‌ها</option>
                  {categoryNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={productAvailFilter}
                  onChange={(e) => setProductAvailFilter(e.target.value as 'all' | 'low' | 'published' | 'draft')}
                  className="px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                >
                  <option value="all">همه وضعیت‌ها</option>
                  <option value="published">منتشر شده</option>
                  <option value="draft">پیش‌نویس</option>
                  <option value="low">موجودی کم (≤۵)</option>
                </select>
                <button
                  onClick={openNewProduct}
                  className="brand-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  افزودن محصول
                </button>
              </div>
            </div>

            {showProductForm && (
              <form
                onSubmit={saveProduct}
                className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">
                    {editingProduct ? 'ویرایش محصول' : 'ثبت محصول جدید'}
                  </h4>
                  {(aiCopyEnabled || aiSeoEnabled) && (
                    <div className="flex items-center gap-2">
                      {aiCopyEnabled && (
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => void generateAiCopy()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5 text-[#C81E3A]" />
                          تولید توضیح با هوش مصنوعی
                        </button>
                      )}
                      {aiSeoEnabled && (
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => void generateAiSeo()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C81E3A] cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5 text-[#C81E3A]" />
                          تولید سئو
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {limits.canImportFromDigikala ? (
                  <DigikalaImporterBox
                    onImported={(imported: ImportedDigikalaProduct) => {
                      if (imported.title) setTitle(imported.title.slice(0, 160));
                      if (imported.brand) setBrand(imported.brand.slice(0, 80));
                      if (imported.category) {
                        const matched = categoryNames.find(
                          (c) => c === imported.category || imported.category.includes(c) || c.includes(imported.category)
                        );
                        if (matched) setCategory(matched);
                      }
                      const canUpdatePrice = !editingProduct || limits.canEditPrices;
                      if (canUpdatePrice && imported.price > 0) {
                        setPrice(String(imported.price));
                        if (imported.compareAtPrice && imported.compareAtPrice > imported.price) {
                          const discPct = Math.round(((imported.compareAtPrice - imported.price) / imported.compareAtPrice) * 100);
                          if (discPct <= limits.maxDiscountPercent) {
                            setCompareAtPrice(String(imported.compareAtPrice));
                          } else {
                            setCompareAtPrice('');
                          }
                        } else {
                          setCompareAtPrice('');
                        }
                      }
                      if (imported.description) setDescription(imported.description.slice(0, 4000));
                      if (imported.imageUrl) setImageUrl(imported.imageUrl);
                      const maxGallery = Math.max(0, limits.maxImagesPerProduct - 1);
                      setGalleryUrls((imported.galleryUrls || []).slice(0, maxGallery));
                      if (imported.colors?.length) setColors(imported.colors);
                      if (imported.specs?.length) setSpecs(imported.specs);
                      const nextStock = Math.min(limits.maxStockPerProduct, Math.max(0, Number(imported.stock) || 0));
                      setStock(String(nextStock));
                      if (imported.availabilityLabel) setAvailabilityLabel(imported.availabilityLabel);
                      setMsg('اطلاعات محصول از دیجیکالا دریافت و در فرم وارد شد. پیش از ذخیره، قیمت و مشخصات را بازبینی کنید.');
                    }}
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 px-4 py-3 text-xs text-neutral-500">
                    قابلیت دریافت خودکار اطلاعات محصول از دیجیکالا برای این فروشگاه توسط مدیر اصلی غیرفعال شده است.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="نام کامل محصول"
                    className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    {categoryNames.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    required
                    type="number"
                    min={0}
                    disabled={Boolean(editingProduct && !limits.canEditPrices)}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="قیمت (تومان)"
                    className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums disabled:opacity-60"
                  />
                  <input
                    type="number"
                    min={0}
                    disabled={Boolean(editingProduct && !limits.canEditPrices)}
                    value={compareAtPrice}
                    onChange={(e) => setCompareAtPrice(e.target.value)}
                    placeholder={`قیمت قبل تخفیف (حداکثر ${formatNumberFa(limits.maxDiscountPercent)}٪ تخفیف)`}
                    className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums disabled:opacity-60"
                  />
                  <input
                    required
                    type="number"
                    min={0}
                    max={limits.maxStockPerProduct}
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    placeholder={`موجودی انبار (حداکثر ${formatNumberFa(limits.maxStockPerProduct)})`}
                    className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
                  />
                  <input
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="برند"
                    className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>

                <ImageUploadField
                  label="تصویر اصلی محصول"
                  value={imageUrl}
                  onChange={setImageUrl}
                  preset="product"
                />

                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="توضیحات کامل محصول..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                />

                <ProductVariantEditor
                  availabilityLabel={availabilityLabel}
                  onAvailabilityChange={setAvailabilityLabel}
                  customLabels={customLabels}
                  onCustomLabelsChange={setCustomLabels}
                  colors={colors}
                  onColorsChange={setColors}
                  sizes={sizes}
                  onSizesChange={setSizes}
                  specs={specs}
                  onSpecsChange={setSpecs}
                  galleryUrls={galleryUrls}
                  onGalleryUrlsChange={setGalleryUrls}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    value={seoTitle}
                    onChange={(e) => setSeoTitle(e.target.value)}
                    placeholder="عنوان سئو گوگل (حداکثر ۶۰ کاراکتر)"
                    maxLength={120}
                    className="px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <select
                    value={limits.canPublishDirectly ? status : 'draft'}
                    disabled={!limits.canPublishDirectly}
                    onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
                    className="px-3 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-60"
                  >
                    <option value="published">منتشر شده</option>
                    <option value="draft">پیش‌نویس {limits.canPublishDirectly ? '' : '(نیاز به تایید مدیر)'}</option>
                  </select>
                  <input
                    value={seoKeywords}
                    onChange={(e) => setSeoKeywords(e.target.value)}
                    placeholder="کلمات کلیدی سئو (با ویرگول جدا کنید)"
                    maxLength={240}
                    className="sm:col-span-2 px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  <textarea
                    rows={2}
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    placeholder="توضیحات متا سئو برای نمایش در نتایج گوگل (حداکثر ۱۵۵ کاراکتر)..."
                    maxLength={320}
                    className="sm:col-span-2 px-3.5 py-2 text-xs rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 rounded-lg bg-[#C81E3A] text-white text-xs font-medium hover:bg-[#A5162E] disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'در حال ذخیره...' : 'ذخیره محصول'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowProductForm(false)}
                    className="px-4 py-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">محصول</th>
                    <th className="py-3 px-4 font-medium">قیمت</th>
                    <th className="py-3 px-4 font-medium">موجودی</th>
                    <th className="py-3 px-4 font-medium">وضعیت</th>
                    <th className="py-3 px-4 font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {filteredVendorProducts.map((p) => {
                    const effAvail = AVAILABILITY_LABELS[getEffectiveAvailability(p)];
                    return (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <SafeImage
                            src={p.imageUrl}
                            alt={p.title}
                            className="w-10 h-10 rounded-lg object-cover bg-neutral-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="font-medium text-neutral-900 dark:text-white line-clamp-1 max-w-xs block">
                              {p.title}
                            </span>
                            <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] text-neutral-500">
                              <span className={`rounded border px-1.5 py-0.2 font-bold ${effAvail.className}`}>
                                {effAvail.short}
                              </span>
                              {p.colors?.length ? <span>{formatNumberFa(p.colors.length)} رنگ</span> : null}
                              {p.sizes?.length ? <span>· {formatNumberFa(p.sizes.length)} سایز</span> : null}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">{formatToman(p.price)}</td>
                      <td className="py-3 px-4 tabular-nums">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || p.stock <= 0}
                            onClick={() => void quickAdjustStock(p, -1)}
                            className="w-6 h-6 rounded border border-neutral-300 dark:border-neutral-700 text-xs font-bold hover:border-[#C81E3A] disabled:opacity-40 cursor-pointer"
                            aria-label="کاهش موجودی"
                          >
                            -
                          </button>
                          <span className={`min-w-[24px] text-center font-semibold ${p.stock <= 5 ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                            {formatNumberFa(p.stock)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void quickAdjustStock(p, 1)}
                            className="w-6 h-6 rounded border border-neutral-300 dark:border-neutral-700 text-xs font-bold hover:border-[#C81E3A] disabled:opacity-40 cursor-pointer"
                            aria-label="افزایش موجودی"
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleProductPublish(p)}
                          className={`font-semibold cursor-pointer disabled:opacity-50 ${
                            p.status === 'published'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {p.status === 'published' ? 'منتشر شده' : 'پیش‌نویس'}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openEditProduct(p)}
                            className="p-1.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                            aria-label="ویرایش"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            disabled={!limits.canDeleteProducts}
                            onClick={() => void deleteProduct(p.id)}
                            className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            aria-label="حذف"
                            title={limits.canDeleteProducts ? 'حذف محصول' : 'مجوز حذف غیرفعال است'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {filteredVendorProducts.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-xs text-neutral-500">
                        محصولی مطابق جستجو یافت نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
              <div>
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">سفارش‌های اختصاصی {store.name}</h3>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  فقط اقلام و جمع فروش متعلق به این فروشگاه محاسبه و نمایش داده می‌شود.
                </p>
              </div>
              <div className="relative w-56">
                <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="کد پیگیری، نام یا موبایل..."
                  className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 no-print">
              {(
                [
                  { id: 'all', label: 'همه' },
                  { id: 'pending', label: 'در انتظار تایید' },
                  { id: 'processing', label: 'آماده‌سازی' },
                  { id: 'shipped', label: 'ارسال شده' },
                  { id: 'delivered', label: 'تحویل شده' },
                  { id: 'cancelled', label: 'لغو شده' },
                ] as { id: 'all' | Order['status']; label: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(st.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    orderStatusFilter === st.id
                      ? 'bg-[#C81E3A] text-white'
                      : 'bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredVendorOrders.map((o) => {
                const storeItems = o.items.filter((it) => it.storeId === store.id);
                const storeSubtotal = storeItems.reduce((s, it) => s + it.price * it.quantity, 0);
                const isExpanded = expandedOrderId === o.id;
                return (
                  <div
                    key={o.id}
                    className={`bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-3 ${
                      isExpanded ? 'print-only-slip' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono-tabular font-bold text-neutral-900 dark:text-white">
                            {o.trackingCode}
                          </span>
                          <span className="text-neutral-400">·</span>
                          <span className="font-semibold text-neutral-800 dark:text-neutral-200">{o.customerName}</span>
                          <span className="font-mono-tabular text-neutral-500" dir="ltr">
                            {limits.canViewCustomerPhone ? o.customerPhone : '09•• ••• ••' + o.customerPhone.slice(-2)}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500">
                          سهم این فروشگاه: <strong className="text-neutral-900 dark:text-white tabular-nums">{formatToman(storeSubtotal)}</strong>
                          {' · '}
                          {formatNumberFa(storeItems.reduce((s, it) => s + it.quantity, 0))} قلم کالا
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 no-print">
                        {o.status === 'cancelled' || o.status === 'delivered' ? (
                          <span className={`text-xs font-semibold ${ORDER_STATUS_LABELS[o.status]?.color}`}>
                            {ORDER_STATUS_LABELS[o.status]?.label}
                          </span>
                        ) : (
                          <select
                            value={o.status}
                            disabled={busy}
                            onChange={(e) => void updateOrderStatus(o.id, e.target.value as Order['status'])}
                            className="text-xs px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          >
                            <option value="pending">در انتظار تایید</option>
                            <option value="processing">در حال آماده‌سازی</option>
                            <option value="shipped">ارسال شده</option>
                            <option value="delivered">تحویل داده شده</option>
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                          className="text-xs px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                        >
                          {isExpanded ? 'بستن جزئیات' : 'جزئیات ارسال'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedOrderId(o.id);
                            setTimeout(() => window.print(), 120);
                          }}
                          className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          چاپ برگه
                        </button>
                      </div>
                    </div>

                    {/* Store-specific items list */}
                    <div className="border-t border-neutral-100 dark:border-neutral-800 pt-3 space-y-2">
                      {storeItems.map((it, idx) => (
                        <div key={`${it.productId}-${idx}`} className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <SafeImage
                              src={it.imageUrl}
                              alt={it.title}
                              className="w-9 h-9 rounded-lg object-cover bg-neutral-100 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-neutral-900 dark:text-white line-clamp-1">{it.title}</p>
                              <p className="text-[11px] text-neutral-500">
                                تعداد: <span className="tabular-nums">{formatNumberFa(it.quantity)}</span>
                                {it.selectedColor ? ` · رنگ: ${it.selectedColor}` : ''}
                                {it.selectedSize ? ` · سایز: ${it.selectedSize}` : ''}
                              </p>
                            </div>
                          </div>
                          <span className="tabular-nums font-medium shrink-0">
                            {formatToman(it.price * it.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {isExpanded && (
                      <div className="border-t border-neutral-100 dark:border-neutral-800 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-neutral-600 dark:text-neutral-300 bg-neutral-50/70 dark:bg-neutral-900/50 rounded-xl p-3">
                        <p>
                          <strong>آدرس ارسال:</strong> {o.shippingAddress}
                        </p>
                        <p>
                          <strong>کد پستی:</strong>{' '}
                          <span className="font-mono-tabular">{o.postalCode || 'ثبت نشده'}</span>
                          {' · '}
                          <strong>روش پرداخت:</strong> {o.paymentMethod === 'cod' ? 'پرداخت در محل' : 'درگاه بانکی'}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredVendorOrders.length === 0 && (
                <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl py-12 text-center text-xs text-neutral-500">
                  سفارشی مطابق فیلتر انتخابی برای این فروشگاه یافت نشد.
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-6">
            <form
              onSubmit={saveStoreSettings}
              className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 space-y-4"
            >
              <h3 className="text-base font-bold">ویرایش اطلاعات، لوگو و بنر فروشگاه</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  required
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  placeholder="نام فروشگاه"
                  className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <input
                  value={sCity}
                  onChange={(e) => setSCity(e.target.value)}
                  placeholder="شهر"
                  className="px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                />
                <select
                  value={sCategory}
                  onChange={(e) => setSCategory(e.target.value)}
                  className="px-3 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85 sm:col-span-2"
                >
                  {categoryNames.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ImageUploadField
                  label="لوگو فروشگاه"
                  value={sLogoUrl}
                  onChange={setSLogoUrl}
                  preset="logo"
                  previewAspect="logo"
                />
                <ImageUploadField
                  label="بنر صفحه فروشگاه"
                  value={sBannerUrl}
                  onChange={setSBannerUrl}
                  preset="banner"
                  previewAspect="wide"
                />
              </div>
              <textarea
                rows={3}
                value={sDesc}
                onChange={(e) => setSDesc(e.target.value)}
                placeholder="معرفی کوتاه فروشگاه"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
              />
              <button
                type="submit"
                disabled={busy}
                className="brand-btn px-5 py-2.5 rounded-xl text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'در حال ذخیره...' : 'ذخیره تنظیمات فروشگاه'}
              </button>
            </form>

            <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#C81E3A]" />
                <h3 className="text-base font-bold">امنیت حساب و تغییر رمز عبور</h3>
              </div>
              {auth.currentUser?.providerData.some((p) => p.providerId === 'password') ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!auth.currentUser || !auth.currentUser.email) return;
                    if (newPass.length < 8) {
                      setMsg('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
                      return;
                    }
                    setBusy(true);
                    setMsg('');
                    try {
                      const cred = EmailAuthProvider.credential(auth.currentUser.email, currentPass);
                      await reauthenticateWithCredential(auth.currentUser, cred);
                      await updatePassword(auth.currentUser, newPass);
                      setCurrentPass('');
                      setNewPass('');
                      setMsg('رمز عبور حساب فروشگاه شما با موفقیت تغییر یافت.');
                    } catch {
                      setMsg('رمز عبور فعلی اشتباه است یا نیاز به ورود مجدد دارید.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs text-neutral-500 mb-1">رمز عبور فعلی</label>
                    <input
                      required
                      type="password"
                      dir="ltr"
                      value={currentPass}
                      onChange={(e) => setCurrentPass(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-500 mb-1">رمز عبور جدید</label>
                    <input
                      required
                      type="password"
                      dir="ltr"
                      minLength={8}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="brand-btn py-2.5 px-4 rounded-xl text-white text-xs font-semibold cursor-pointer"
                  >
                    بروزرسانی رمز عبور
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-600 dark:text-neutral-300">
                  <p>
                    شما با حساب گوگل وارد شده‌اید. در صورت تمایل به تعیین یا بازیابی رمز عبور ایمیلی، لینک امن تغییر رمز برای جیمیل شما ارسال می‌شود.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!auth.currentUser?.email) return;
                      setBusy(true);
                      try {
                        await sendPasswordResetEmail(auth, auth.currentUser.email);
                        setMsg('لینک امن تنظیم/تغییر رمز عبور به جیمیل شما ارسال شد.');
                      } catch {
                        setMsg('ارسال لینک تغییر رمز ناموفق بود.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#C81E3A] text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    ارسال لینک تغییر رمز به ایمیل
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
