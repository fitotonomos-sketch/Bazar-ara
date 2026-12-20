import { apiUrl } from '../lib/api';
import { useEffect, useState } from 'react';
import { CheckCircle2, Store as StoreIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import { makeSafeId, resolveCategoryNames } from '../lib/format';
import type { IntegrationConfig, SiteSettings, VendorApplication } from '../types';

interface VendorSignupViewProps {
  user: User | null;
  onRequireLogin: () => void;
  siteSettings: SiteSettings;
  integrationConfig: IntegrationConfig;
}

export function VendorSignupView({
  user,
  onRequireLogin,
  siteSettings,
  integrationConfig,
}: VendorSignupViewProps) {
  const categoryNames = resolveCategoryNames(siteSettings);
  const [applicantName, setApplicantName] = useState(user?.displayName || '');
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState(categoryNames[0] || 'کالای دیجیتال');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('تهران');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [myApps, setMyApps] = useState<VendorApplication[]>([]);

  useEffect(() => {
    if (!user) return;
    setApplicantName((prev) => prev || user.displayName || '');
    const load = async () => {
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
      }
    };
    void load();
  }, [user]);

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

    setSubmitting(true);
    const appId = makeSafeId('vapp');
    const payload = {
      id: appId,
      applicantUid: user.uid,
      applicantName: applicantName.trim().slice(0, 120),
      storeName: storeName.trim().slice(0, 120),
      storeCategory,
      phone: phone.trim().slice(0, 30),
      email: (user.email || '').slice(0, 200),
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              <span>درخواست شما ثبت شد و در صف بررسی مدیر اصلی قرار گرفت.</span>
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

          {myApps.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-neutral-900 dark:text-white mb-3">
                درخواست‌های شما
              </h3>
              <div className="space-y-3">
                {myApps.map((app) => (
                  <div
                    key={app.id}
                    className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 text-xs space-y-1 bg-white dark:bg-[#12151B]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-neutral-900 dark:text-white">{app.storeName}</span>
                      <span
                        className={
                          app.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : app.status === 'rejected'
                            ? 'text-rose-700 dark:text-rose-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400 font-medium'
                        }
                      >
                        {app.status === 'approved' ? 'تایید شده' : app.status === 'rejected' ? 'رد شده' : 'در حال بررسی'}
                      </span>
                    </div>
                    <p className="text-neutral-500">{app.storeCategory} · {app.city || 'ایران'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
