import { apiUrl } from '../lib/api';
import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  MessageSquare,
  RefreshCw,
  Store as StoreIcon,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { makeSafeId, resolveCategoryNames } from '../lib/format';
import type { IntegrationConfig, SiteSettings, VendorApplication } from '../types';

interface VendorSignupViewProps {
  user: User | null;
  onRequireLogin: () => void;
  siteSettings: SiteSettings;
  integrationConfig: IntegrationConfig;
  onOpenVendorPanel?: () => void;
}

export function VendorSignupView({
  user,
  onRequireLogin,
  siteSettings,
  integrationConfig,
  onOpenVendorPanel,
}: VendorSignupViewProps) {
  const categoryNames = resolveCategoryNames(siteSettings);
  const [applicantName, setApplicantName] = useState(user?.displayName || '');
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState(categoryNames[0] || 'کالای دیجیتال');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [city, setCity] = useState('تهران');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [myApps, setMyApps] = useState<VendorApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const loadMyApps = useCallback(async () => {
    if (!user) return;
    setLoadingApps(true);
    try {
      const [fb, fs] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/firestore'),
      ]);
      const q = fs.query(
        fs.collection(fb.db, 'vendorApplications'),
        fs.where('applicantUid', '==', user.uid),
        fs.limit(10)
      );
      const snap = await fs.getDocs(q);
      setMyApps(snap.docs.map((d) => d.data() as VendorApplication));
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingApps(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    setApplicantName((prev) => prev || user.displayName || '');
    setEmail((prev) => prev || user.email || '');
    void loadMyApps();
  }, [user, loadMyApps]);

  const copyText = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);

    if (!user) {
      onRequireLogin();
      return;
    }

    if (storeName.trim().length < 2 || applicantName.trim().length < 2) {
      setError('نام فروشگاه و نام مالک را کامل وارد کنید.');
      return;
    }
    if (phone.trim().length < 7) {
      setError('شماره تماس معتبر (حداقل ۷ رقم) وارد کنید.');
      return;
    }
    const cleanEmail = (email.trim() || user.email || '').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('لطفاً یک جیمیل یا ایمیل معتبر وارد کنید.');
      return;
    }

    setSubmitting(true);
    const appId = makeSafeId('vapp');
    const payload = {
      id: appId,
      applicantUid: user.uid,
      applicantName: applicantName.trim().slice(0, 120),
      storeName: storeName.trim().slice(0, 120),
      storeCategory,
      phone: phone.trim().slice(0, 30),
      email: cleanEmail.slice(0, 200),
      city: city.trim().slice(0, 80),
      description: description.trim().slice(0, 1000),
      status: 'pending' as const,
    };

    try {
      const [fb, fs] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/firestore'),
      ]);
      await fs.setDoc(fs.doc(fs.collection(fb.db, 'vendorApplications'), appId), {
        ...payload,
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
      });
      setMyApps((prev) => [
        { ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        ...prev,
      ]);
      setStoreName('');
      setDescription('');
      setPhone('');
      setSuccess(true);

      const telegramEnabled =
        siteSettings.telegramEnabled !== false && integrationConfig.telegramEnabled !== false;
      if (
        telegramEnabled &&
        integrationConfig.telegramNotifyNewVendor &&
        integrationConfig.telegramAdminChatId
      ) {
        void fetch(apiUrl('/api/integrations/telegram/send'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chatId: integrationConfig.telegramAdminChatId,
            message: `درخواست فروشنده جدید\nفروشگاه: ${payload.storeName}\nدسته‌بندی: ${storeCategory}\nمتقاضی: ${payload.applicantName}`,
          }),
        }).catch(() => {});
      }
    } catch (err) {
      try {
        const fb = await import('../lib/firebase');
        fb.handleFirestoreError(err, fb.OperationType.CREATE, `vendorApplications/${appId}`);
      } catch {
        setError('ثبت درخواست انجام نشد. لطفاً اتصال و ورود حساب خود را بررسی کنید.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="max-w-4xl mx-auto px-4 md:px-6 py-10">
      <div className="mb-8">
        <div className="flex items-center gap-2.5 mb-2">
          <StoreIcon className="w-6 h-6 text-[#C81E3A]" />
          <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">
            ثبت‌نام فروشندگان جدید
          </h1>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-2xl">
          فروشگاه اختصاصی خود را در بازارآرا ایجاد کنید، پنل ادمین فروشگاه خود را دریافت نمایید و محصولاتتان را با کمک ابزار تولید محتوای هوش مصنوعی به فروش برسانید.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-3 glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 md:p-7 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                نام و نام خانوادگی مدیر فروشگاه
              </label>
              <input
                required
                value={applicantName}
                onChange={(e) => setApplicantName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                نام فروشگاه
              </label>
              <input
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="مثال: گالری تکنو پارس"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                جیمیل / ایمیل مدیر فروشگاه
              </label>
              <input
                required
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="example@gmail.com"
                className="w-full px-3.5 py-2.5 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                شماره تماس
              </label>
              <input
                required
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09123456789"
                className="w-full px-3.5 py-2.5 text-sm text-left font-mono-tabular rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                دسته‌بندی اصلی
              </label>
              <select
                value={storeCategory}
                onChange={(e) => setStoreCategory(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              >
                {categoryNames.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                شهر
              </label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
              توضیحات فعالیت و نوع محصولات
            </label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="معرفی کوتاه فروشگاه، برندها یا کالاهایی که عرضه می‌کنید..."
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
          </div>

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          {success && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg p-3">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>درخواست شما ثبت شد. پاسخ و پیام مدیر اصلی همین صفحه نمایش داده خواهد شد.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="brand-btn w-full py-3 rounded-xl text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {submitting ? 'در حال ارسال...' : user ? 'ثبت درخواست ایجاد فروشگاه' : 'ورود با گوگل و ثبت درخواست'}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-5">
          <div className="border-b border-neutral-200 dark:border-neutral-800 pb-5">
            <h2 className="text-sm font-bold text-neutral-900 dark:text-white mb-3">
              مزایای فروش در بازارآرا
            </h2>
            <ul className="space-y-2.5 text-xs text-neutral-600 dark:text-neutral-400 leading-6">
              <li>پنل مدیریت مستقل برای کالاها، قیمت، موجودی و سفارش‌ها</li>
              <li>هوش مصنوعی داخلی برای نوشتن توضیحات حرفه‌ای و سئوی گوگل</li>
              <li>اتصال به درگاه پرداخت، سرویس پیامک و اعلان ربات تلگرام</li>
              <li>شفافیت کامل در نرخ کمیسیون و گزارش فروش لحظه‌ای</li>
            </ul>
          </div>

          {user && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  درخواست‌های شما و پیام مدیر
                </h3>
                <button
                  type="button"
                  disabled={loadingApps}
                  onClick={() => void loadMyApps()}
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-600 dark:text-neutral-300 hover:text-[#C81E3A] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingApps ? 'animate-spin' : ''}`} />
                  بروزرسانی
                </button>
              </div>

              {myApps.length === 0 ? (
                <p className="text-xs text-neutral-500 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl p-4 leading-6">
                  هنوز درخواستی ثبت نکرده‌اید. پس از ارسال درخواست، وضعیت بررسی و پیام اختصاصی مدیر اصلی در این بخش نمایش داده می‌شود.
                </p>
              ) : (
                <div className="space-y-3">
                  {myApps.map((app) => {
                    const mgrMsg = (app.managerMessage || app.reviewNote || '').trim();
                    const hasCreds = Boolean(app.assignedUsername || app.assignedPassword);
                    return (
                      <div
                        key={app.id}
                        className="border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 text-xs space-y-3 bg-white dark:bg-[#12151B]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-neutral-900 dark:text-white">{app.storeName}</span>
                          <span
                            className={
                              app.status === 'approved'
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : app.status === 'rejected'
                                ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                : 'text-amber-700 dark:text-amber-400 font-semibold'
                            }
                          >
                            {app.status === 'approved'
                              ? 'تایید شده'
                              : app.status === 'rejected'
                              ? 'رد شده'
                              : 'در حال بررسی'}
                          </span>
                        </div>
                        <p className="text-neutral-500">{app.storeCategory} · {app.city || 'ایران'}</p>

                        {/* Manager Message Box */}
                        <div className="rounded-xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800 p-3 space-y-1.5">
                          <div className="flex items-center gap-1.5 font-bold text-neutral-800 dark:text-neutral-200">
                            <MessageSquare className="w-3.5 h-3.5 text-[#C81E3A] shrink-0" />
                            <span>پیام مدیر</span>
                          </div>
                          <p className="text-neutral-700 dark:text-neutral-300 leading-6 whitespace-pre-line">
                            {mgrMsg
                              ? mgrMsg
                              : app.status === 'pending'
                              ? 'درخواست شما در صف بررسی است. پس از بررسی، پیام مدیر و در صورت تایید، نام کاربری و رمز عبور فروشگاه در همین بخش نمایش داده می‌شود.'
                              : app.status === 'approved'
                              ? 'فروشگاه شما تایید شده است و از طریق بخش ورود فروشندگان قابل دسترسی است.'
                              : 'درخواست شما تایید نشد.'}
                          </p>
                        </div>

                        {/* Approved Store Credentials */}
                        {app.status === 'approved' && (
                          <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3 space-y-2">
                            <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                              <KeyRound className="w-3.5 h-3.5 shrink-0" />
                              <span>مشخصات ورود فروشگاه شما</span>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 bg-white/80 dark:bg-neutral-900/60 rounded-lg px-2.5 py-1.5">
                                <span className="text-neutral-500">ایمیل:</span>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono-tabular truncate" dir="ltr">{app.email}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyText(`${app.id}-email`, app.email)}
                                    className="text-neutral-400 hover:text-emerald-700 cursor-pointer shrink-0"
                                    aria-label="کپی ایمیل"
                                  >
                                    {copiedKey === `${app.id}-email` ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {app.assignedUsername && (
                                <div className="flex items-center justify-between gap-2 bg-white/80 dark:bg-neutral-900/60 rounded-lg px-2.5 py-1.5">
                                  <span className="text-neutral-500">نام کاربری:</span>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono-tabular font-bold" dir="ltr">{app.assignedUsername}</span>
                                    <button
                                      type="button"
                                      onClick={() => copyText(`${app.id}-user`, app.assignedUsername || '')}
                                      className="text-neutral-400 hover:text-emerald-700 cursor-pointer shrink-0"
                                      aria-label="کپی نام کاربری"
                                    >
                                      {copiedKey === `${app.id}-user` ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )}

                              {app.assignedPassword && (
                                <div className="flex items-center justify-between gap-2 bg-white/80 dark:bg-neutral-900/60 rounded-lg px-2.5 py-1.5">
                                  <span className="text-neutral-500">رمز عبور:</span>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono-tabular font-bold" dir="ltr">{app.assignedPassword}</span>
                                    <button
                                      type="button"
                                      onClick={() => copyText(`${app.id}-pass`, app.assignedPassword || '')}
                                      className="text-neutral-400 hover:text-emerald-700 cursor-pointer shrink-0"
                                      aria-label="کپی رمز عبور"
                                    >
                                      {copiedKey === `${app.id}-pass` ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {hasCreds && (
                              <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80 leading-5">
                                برای امنیت بیشتر، پس از اولین ورود از بخش تنظیمات پنل فروشنده رمز عبور خود را تغییر دهید.
                              </p>
                            )}

                            <div className="pt-1 flex flex-wrap gap-2">
                              {onOpenVendorPanel ? (
                                <button
                                  type="button"
                                  onClick={onOpenVendorPanel}
                                  className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 cursor-pointer"
                                >
                                  ورود به پنل فروشنده (/frooshandeghan)
                                </button>
                              ) : (
                                <a
                                  href="/frooshandeghan"
                                  className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700"
                                >
                                  ورود به پنل فروشنده (/frooshandeghan)
                                </a>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
