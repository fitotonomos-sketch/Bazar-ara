import { apiUrl } from '../lib/api';
import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, ExternalLink, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import type { CartItem, IntegrationConfig, Order, PromotionCampaign, SiteSettings } from '../types';
import { campaignMatchesProduct, findCouponCampaign, getProductPricing } from '../lib/promotions';
import { formatNumberFa, formatToman, getCartItemKey, isSafeHttpUrl, makeSafeId } from '../lib/format';
import { SafeImage } from './SafeImage';
import type { User } from 'firebase/auth';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  onUpdateQty: (productId: string, delta: number) => void;
  onRemove: (productId: string) => void;
  onClear: () => void;
  siteSettings: SiteSettings;
  campaigns: PromotionCampaign[];
  integrationConfig: IntegrationConfig;
  user: User | null;
  onRequireLogin: () => void;
  onOrderCreated: (order: Order) => void;
  onCampaignUsed?: (campaignIds: string[]) => void;
}

export function CartDrawer({
  open,
  onClose,
  items,
  onUpdateQty,
  onRemove,
  onClear,
  siteSettings,
  campaigns,
  integrationConfig,
  user,
  onRequireLogin,
  onOrderCreated,
  onCampaignUsed,
}: CartDrawerProps) {
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const gatewayEnabled =
    siteSettings.paymentEnabled !== false && integrationConfig.paymentEnabled !== false;
  const [paymentMethod, setPaymentMethod] = useState<'gateway' | 'cod'>(
    gatewayEnabled ? 'gateway' : 'cod'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentUrl, setPaymentUrl] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');

  useEffect(() => {
    if (!gatewayEnabled && paymentMethod === 'gateway') {
      setPaymentMethod('cod');
    }
  }, [gatewayEnabled, paymentMethod]);

  useEffect(() => {
    if (open) {
      setPaymentMethod(gatewayEnabled ? 'gateway' : 'cod');
      setError('');
      setNotice('');
    }
  }, [open, gatewayEnabled]);

  useEffect(() => {
    if (user?.displayName && !customerName) {
      setCustomerName(user.displayName);
    }
  }, [user?.displayName, customerName]);

  if (!open) return null;

  const rawSubtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const candidateCoupon = appliedCouponCode
    ? findCouponCampaign(campaigns, appliedCouponCode, rawSubtotal)
    : undefined;
  const matchedCoupon = candidateCoupon && items.some((item) => campaignMatchesProduct(candidateCoupon, item.product))
    ? candidateCoupon
    : undefined;
  const pricedItems = items.map((item) => ({
    item,
    pricing: getProductPricing(item.product, campaigns, matchedCoupon?.couponCode || '', rawSubtotal),
  }));
  const subtotal = pricedItems.reduce((sum, row) => sum + row.pricing.finalPrice * row.item.quantity, 0);
  const appliedCouponCampaign = matchedCoupon && pricedItems.some((row) => row.pricing.campaign?.id === matchedCoupon.id)
    ? matchedCoupon
    : undefined;
  const campaignDiscount = pricedItems.reduce((sum, row) =>
    sum + Math.max(0, row.item.product.price - row.pricing.finalPrice) * row.item.quantity, 0
  );
  const usedCampaignIds = Array.from(new Set(
    pricedItems
      .map((row) => row.pricing.campaign?.id)
      .filter((id): id is string => Boolean(id))
  ));
  const taxRate = Math.min(30, Math.max(0, Number(siteSettings.taxRatePercent) || 0));
  const taxAmount = taxRate > 0 ? Math.round((subtotal * taxRate) / 100) : 0;
  const freeThreshold = siteSettings.freeShippingThreshold ?? 1500000;
  const shippingFee = subtotal === 0 || subtotal >= freeThreshold ? 0 : 75000;
  const totalAmount = subtotal + taxAmount + shippingFee;
  const remainingForFree = Math.max(0, freeThreshold - subtotal);

  const handleApplyCoupon = () => {
    const code = couponInput.trim().toLocaleUpperCase();
    const candidate = findCouponCampaign(campaigns, code, rawSubtotal);
    const appliesToCart = candidate && items.some((item) => campaignMatchesProduct(candidate, item.product));
    if (!candidate || !appliesToCart) {
      setNotice('این کد تخفیف معتبر نیست یا شامل کالاهای سبد شما نمی‌شود.');
      setAppliedCouponCode('');
      return;
    }
    const regularTotal = items.reduce((sum, item) =>
      sum + getProductPricing(item.product, campaigns, '', rawSubtotal).finalPrice * item.quantity, 0
    );
    const couponTotal = items.reduce((sum, item) =>
      sum + getProductPricing(item.product, campaigns, code, rawSubtotal).finalPrice * item.quantity, 0
    );
    if (couponTotal >= regularTotal) {
      setAppliedCouponCode('');
      setNotice('کد معتبر است؛ اما تخفیف خودکار فعلی برای سبد شما بهتر است و حفظ شد.');
      return;
    }
    setAppliedCouponCode(code);
    setNotice('کد تخفیف با موفقیت اعمال شد.');
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!user) {
      onRequireLogin();
      return;
    }

    if (customerName.trim().length < 2) {
      setError('نام و نام خانوادگی گیرنده را کامل وارد کنید.');
      return;
    }
    if (!/^(09|\+?989)[0-9]{9}$/.test(customerPhone.trim())) {
      setError('شماره موبایل معتبر ایران (مانند 09123456789) وارد کنید.');
      return;
    }
    if (shippingAddress.trim().length < 5) {
      setError('آدرس کامل تحویل سفارش را وارد کنید.');
      return;
    }

    setSubmitting(true);
    const orderId = makeSafeId('ord');
    const trackingCode = `BA-${Date.now().toString().slice(-7)}`;
    const orderItems = pricedItems;
    const uniqueStoreIds = Array.from(new Set(orderItems.map(({ item }) => item.product.storeId))).slice(0, 10);
    const effectiveMethod: 'gateway' | 'cod' = gatewayEnabled ? paymentMethod : 'cod';
    const gateway: Order['paymentGateway'] =
      effectiveMethod === 'cod' ? 'cod' : integrationConfig.paymentProvider;

    const orderBase = {
      id: orderId,
      customerUid: user.uid,
      customerName: customerName.trim().slice(0, 120),
      customerPhone: customerPhone.trim().slice(0, 30),
      shippingAddress: shippingAddress.trim().slice(0, 500),
      postalCode: postalCode.trim().slice(0, 20),
      items: orderItems.map(({ item: i, pricing }) => {
        const line: Record<string, unknown> = {
          productId: i.product.id,
          title: i.product.title,
          price: pricing.finalPrice,
          quantity: i.quantity,
          storeId: i.product.storeId,
          storeName: i.product.storeName,
          imageUrl: i.product.imageUrl,
        };
        if (i.selectedColor) line.selectedColor = i.selectedColor;
        if (i.selectedSize) line.selectedSize = i.selectedSize;
        return line as unknown as Order['items'][number];
      }),
      storeIds: uniqueStoreIds,
      totalAmount,
      promotionCode: appliedCouponCampaign?.couponCode || undefined,
      promotionCampaignId: usedCampaignIds[0] || undefined,
      promotionCampaignIds: usedCampaignIds.length ? usedCampaignIds : undefined,
      discountAmount: campaignDiscount > 0 ? campaignDiscount : undefined,
      paymentMethod: effectiveMethod,
      paymentGateway: gateway,
      paymentStatus: 'pending' as const,
      trackingCode,
      status: 'pending' as const,
    };

    try {
      // Firebase SDK is loaded on demand only (skipped completely when Firebase is disabled).
      const [fb, fs] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/firestore'),
      ]);
      const orderDoc = {
        ...orderBase,
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      };
      await fs.setDoc(fs.doc(fs.collection(fb.db, 'orders'), orderId), orderDoc);

      if (usedCampaignIds.length > 0 && campaignDiscount > 0) {
        try {
          const settingsRef = fs.doc(fb.db, 'siteSettings', 'global');
          await fs.runTransaction(fb.db, async (transaction) => {
            const settingsSnapshot = await transaction.get(settingsRef);
            if (!settingsSnapshot.exists()) return;
            const current = settingsSnapshot.data() as SiteSettings;
            const used = new Set(usedCampaignIds);
            const nextCampaigns = (current.campaigns || []).map((campaign) =>
              used.has(campaign.id)
                ? { ...campaign, usedCount: Math.max(0, Number(campaign.usedCount) || 0) + 1, updatedAt: new Date().toISOString() }
                : campaign
            );
            transaction.update(settingsRef, { campaigns: nextCampaigns });
          });
          onCampaignUsed?.(usedCampaignIds);
        } catch {
          // The order is already saved; campaign usage can be reconciled from order records.
        }
      }

      const finalOrder = {
        ...orderBase,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as Order;
      setCreatedOrder(finalOrder);
      onOrderCreated(finalOrder);

      // Optional payment gateway initiation (honors Super Admin toggle)
      if (effectiveMethod === 'gateway' && gatewayEnabled) {
        try {
          const payRes = await fetch(apiUrl('/api/integrations/payment/initiate'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              amount: totalAmount,
              description: `سفارش ${trackingCode} در ${siteSettings.siteName}`,
              callbackUrl:
                isSafeHttpUrl(integrationConfig.paymentCallbackUrl)
                  ? integrationConfig.paymentCallbackUrl
                  : window.location.origin,
              orderId,
              mobile: customerPhone.trim(),
            }),
          });
          const payText = await payRes.text();
          let payData: { paymentUrl?: string; error?: string } = {};
          try {
            payData = JSON.parse(payText) as { paymentUrl?: string; error?: string };
          } catch {
            payData = {};
          }
          if (payRes.ok && payData.paymentUrl && isSafeHttpUrl(payData.paymentUrl)) {
            setPaymentUrl(payData.paymentUrl);
            setNotice('لینک امن پرداخت بانکی صادر شد. برای تکمیل پرداخت روی دکمه زیر کلیک کنید.');
          } else if (payData.error) {
            setNotice(payData.error);
          }
        } catch {
          setNotice('سفارش ثبت شد؛ اما در حال حاضر امکان اتصال به درگاه پرداخت وجود ندارد.');
        }
      }

      // Optional Telegram notification to admin (honors toggle & configured chatId)
      const telegramModuleEnabled =
        siteSettings.telegramEnabled !== false && integrationConfig.telegramEnabled !== false;
      if (
        telegramModuleEnabled &&
        integrationConfig.telegramNotifyNewOrder &&
        integrationConfig.telegramAdminChatId
      ) {
        void fetch(apiUrl('/api/integrations/telegram/send'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chatId: integrationConfig.telegramAdminChatId,
            message: `سفارش جدید ثبت شد\nکد پیگیری: ${trackingCode}\nمبلغ: ${formatToman(totalAmount)}\nخریدار: ${customerName.trim()}`,
          }),
        }).catch(() => {});
      }

      // Optional SMS confirmation (honors Super Admin toggle)
      const smsModuleEnabled =
        siteSettings.smsEnabled !== false && integrationConfig.smsEnabled !== false;
      if (smsModuleEnabled && integrationConfig.smsOrderConfirmation) {
        void fetch(apiUrl('/api/integrations/sms/send'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            receptor: customerPhone.trim(),
            message: `سفارش شما با کد پیگیری ${trackingCode} در ${siteSettings.siteName} ثبت شد.`,
            sender: integrationConfig.smsSenderLine || undefined,
          }),
        }).catch(() => {});
      }

      onClear();
      setStep('done');
    } catch (err) {
      try {
        const fb = await import('../lib/firebase');
        fb.handleFirestoreError(err, fb.OperationType.CREATE, `orders/${orderId}`);
      } catch {
        setError('ثبت سفارش انجام نشد. لطفاً دوباره وارد حساب شده و تلاش کنید.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setStep('cart');
    setError('');
    setNotice('');
    setPaymentUrl('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[3px]">
      <div className="fixed inset-0" onClick={resetAndClose} aria-hidden="true" />
      <aside
        className="relative z-10 w-full max-w-md glass-surface h-full flex flex-col border-r border-white/60 dark:border-neutral-800/80 smooth-enter"
        aria-label="سبد خرید"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-neutral-900 dark:text-neutral-100" />
            <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              {step === 'cart' ? 'سبد خرید' : step === 'checkout' ? 'تکمیل اطلاعات ارسال' : 'ثبت سفارش'}
            </h2>
            {step === 'cart' && items.length > 0 && (
              <span className="text-xs text-neutral-500 tabular-nums">
                ({formatNumberFa(items.reduce((s, i) => s + i.quantity, 0))} کالا)
              </span>
            )}
          </div>
          <button
            onClick={resetAndClose}
            className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            aria-label="بستن سبد خرید"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 'done' && createdOrder ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="w-14 h-14 text-emerald-600 mx-auto mb-4" />
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mb-2">
                سفارش شما ثبت شد
              </h3>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-5">
                کد پیگیری سفارش:{' '}
                <span className="font-mono-tabular font-semibold text-neutral-900 dark:text-white">
                  {createdOrder.trackingCode}
                </span>
              </p>
              <div className="border-t border-b border-neutral-200 dark:border-neutral-800 py-4 text-sm space-y-2 text-right mb-5">
                <div className="flex justify-between">
                  <span className="text-neutral-500">مبلغ کل</span>
                  <span className="font-semibold tabular-nums">{formatToman(createdOrder.totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">روش پرداخت</span>
                  <span>
                    {createdOrder.paymentMethod === 'cod' ? 'پرداخت در محل' : 'درگاه پرداخت آنلاین'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">گیرنده</span>
                  <span>{createdOrder.customerName}</span>
                </div>
              </div>
              {notice && (
                <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/40 rounded-xl p-3 leading-relaxed mb-4 text-right">
                  {notice}
                </p>
              )}
              {paymentUrl && isSafeHttpUrl(paymentUrl) && (
                <a
                  href={paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="brand-btn w-full py-3 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 mb-3"
                >
                  <ExternalLink className="w-4 h-4" />
                  ورود به درگاه پرداخت بانکی
                </a>
              )}
              <button
                onClick={resetAndClose}
                className="w-full py-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white text-sm font-medium hover:border-[#C81E3A] transition-colors cursor-pointer"
              >
                بازگشت به فروشگاه
              </button>
            </div>
          ) : step === 'cart' ? (
            items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12">
                <ShoppingBag className="w-12 h-12 text-neutral-300 dark:text-neutral-700 mb-3" />
                <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  سبد خرید شما خالی است
                </p>
                <p className="text-xs text-neutral-500">
                  محصولات مورد نظرتان را از بین فروشگاه‌های معتبر اضافه کنید.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                  {remainingForFree === 0 ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      ارسال این سفارش رایگان است.
                    </span>
                  ) : (
                    <span>
                      با افزودن{' '}
                      <strong className="tabular-nums">{formatToman(remainingForFree)}</strong> دیگر،
                      ارسال رایگان می‌شود.
                    </span>
                  )}
                </div>

                {pricedItems.map(({ item, pricing }) => {
                  const { product, quantity, selectedColor, selectedSize } = item;
                  const cartKey = getCartItemKey(item);
                  return (
                  <div
                    key={cartKey}
                    className="flex gap-4 pb-4 border-b border-neutral-100 dark:border-neutral-800/80"
                  >
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.title}
                      className="w-20 h-20 rounded-lg object-cover bg-neutral-100 dark:bg-neutral-800 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-neutral-500 mb-0.5 truncate">{product.storeName}</p>
                      <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 line-clamp-2 leading-snug mb-1">
                        {product.title}
                      </h3>
                      {(selectedColor || selectedSize) && (
                        <div className="flex flex-wrap gap-1.5 mb-2 text-[10px] text-neutral-600 dark:text-neutral-300">
                          {selectedColor && (
                            <span className="rounded bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 font-medium">
                              رنگ: {selectedColor}
                            </span>
                          )}
                          {selectedSize && (
                            <span className="rounded bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 font-medium">
                              سایز: {selectedSize}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-left">
                          {pricing.discountAmount > 0 && <p className="text-[10px] text-neutral-400 line-through tabular-nums">{formatToman(pricing.originalPrice * quantity)}</p>}
                          <span className="text-sm font-bold text-neutral-900 dark:text-white tabular-nums">{formatToman(pricing.finalPrice * quantity)}</span>
                        </div>
                        <div className="flex items-center gap-1 border border-neutral-200 dark:border-neutral-700 rounded-lg p-0.5">
                          <button
                            onClick={() => onUpdateQty(cartKey, 1)}
                            className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                            aria-label="افزایش تعداد"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2 text-xs font-semibold tabular-nums">
                            {formatNumberFa(quantity)}
                          </span>
                          <button
                            onClick={() => onUpdateQty(cartKey, -1)}
                            className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                            aria-label="کاهش تعداد"
                          >
                            {quantity === 1 ? (
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            ) : (
                              <Minus className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => onRemove(cartKey)}
                      className="self-start p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                      aria-label="حذف کالا"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  );
                })}
                <div className="rounded-xl border border-dashed border-neutral-300 p-3 dark:border-neutral-700">
                  <label className="mb-2 block text-xs font-semibold text-neutral-700 dark:text-neutral-200" htmlFor="cart-coupon-code">کد تخفیف یا کمپین</label>
                  <div className="flex gap-2">
                    <input id="cart-coupon-code" dir="ltr" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toLocaleUpperCase())} placeholder="BAZARARA20" className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-left text-xs font-mono dark:border-neutral-700 dark:bg-neutral-900" />
                    <button type="button" onClick={handleApplyCoupon} className="rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-900">اعمال</button>
                  </div>
                  {matchedCoupon && <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">کد {matchedCoupon.couponCode} فعال است · {formatToman(campaignDiscount)} تخفیف</p>}
                  {notice && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{notice}</p>}
                  {appliedCouponCode && !matchedCoupon && <button type="button" onClick={() => { setAppliedCouponCode(''); setNotice('کد تخفیف حذف شد.'); }} className="mt-2 text-[11px] text-rose-600">حذف کد تخفیف</button>}
                </div>
              </div>
            )
          ) : (
            <form id="checkout-form" onSubmit={handleCheckoutSubmit} className="space-y-4">
              {!user && (
                <div className="bg-amber-50 dark:bg-amber-950/40 rounded-lg p-3 text-xs text-amber-800 dark:text-amber-200">
                  برای ثبت نهایی سفارش، ابتدا باید با حساب گوگل وارد شوید.
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  نام و نام خانوادگی تحویل‌گیرنده
                </label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="مثال: علی محمدی"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  شماره موبایل (برای پیامک پیگیری)
                </label>
                <input
                  required
                  dir="ltr"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="09123456789"
                  className="w-full px-3.5 py-2.5 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  آدرس کامل پستی
                </label>
                <textarea
                  required
                  rows={3}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="استان، شهر، خیابان، پلاک، واحد"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                  کد پستی (اختیاری)
                </label>
                <input
                  dir="ltr"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="1234567890"
                  className="w-full px-3.5 py-2.5 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>

              <div className="pt-2">
                <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                  روش پرداخت
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {siteSettings.paymentEnabled !== false && integrationConfig.paymentEnabled !== false && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('gateway')}
                      className={`flex items-center justify-between px-4 py-3 rounded-lg border text-sm transition-colors cursor-pointer ${
                        paymentMethod === 'gateway'
                          ? 'border-[#C81E3A] bg-[#C81E3A]/5 text-neutral-900 dark:text-white'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <CreditCard className="w-4 h-4" />
                        پرداخت آنلاین بانکی ({integrationConfig.paymentProvider === 'zarinpal' ? 'زرین‌پال' : integrationConfig.paymentProvider})
                      </span>
                      <span className="text-xs text-neutral-500">شتاب</span>
                    </button>
                  )}
                  {integrationConfig.codEnabled !== false && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cod')}
                      className={`flex items-center justify-between px-4 py-3 rounded-lg border text-sm transition-colors cursor-pointer ${
                        paymentMethod === 'cod' || !gatewayEnabled
                          ? 'border-[#C81E3A] bg-[#C81E3A]/5 text-neutral-900 dark:text-white'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <Truck className="w-4 h-4" />
                        پرداخت در محل (تحویل حضوری)
                      </span>
                      <span className="text-xs text-neutral-500">پیک</span>
                    </button>
                  )}
                </div>
              </div>

              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>
              )}
            </form>
          )}
        </div>

        {/* Footer totals */}
        {step !== 'done' && items.length > 0 && (
          <div className="px-6 py-5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 space-y-3">
            <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-400">
              <span>جمع کالاها</span>
              <span className="tabular-nums">{formatToman(subtotal)}</span>
            </div>
            {campaignDiscount > 0 && (
              <div className="flex justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <span>تخفیف کمپین / کد تخفیف</span>
                <span className="tabular-nums">− {formatToman(campaignDiscount)}</span>
              </div>
            )}
            {taxAmount > 0 && (
              <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-400">
                <span>مالیات و ارزش افزوده ({formatNumberFa(taxRate)}٪)</span>
                <span className="tabular-nums">{formatToman(taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-400">
              <span>هزینه ارسال</span>
              <span className="tabular-nums">{shippingFee === 0 ? 'رایگان' : formatToman(shippingFee)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-neutral-900 dark:text-white pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <span>مبلغ قابل پرداخت</span>
              <span className="tabular-nums">{formatToman(totalAmount)}</span>
            </div>
            {step === 'cart' ? (
              <button
                onClick={() => setStep('checkout')}
                className="brand-btn w-full py-3 rounded-xl text-white text-sm font-semibold cursor-pointer"
              >
                ادامه فرآیند خرید
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="px-4 py-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-medium cursor-pointer"
                >
                  بازگشت
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting}
                  className="brand-btn flex-1 py-3 rounded-xl text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'در حال ثبت...' : user ? 'ثبت نهایی سفارش' : 'ورود و ثبت سفارش'}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
