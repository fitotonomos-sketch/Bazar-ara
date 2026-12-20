import { useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  Lock,
  LogIn,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  UserCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { isValidVendorUsername, normalizeVendorUsername } from '../lib/vendorHandle';
import type { VendorHandle } from '../types';

interface PortalAuthGateProps {
  mode: 'admin' | 'vendor';
  siteName: string;
  user: User | null;
  denialMessage?: string;
  onGoogleLogin: () => Promise<void>;
  onLogout: () => Promise<void>;
  onBackHome: () => void;
  onGoSignup?: () => void;
  onVerifiedRefresh?: () => void;
}

export function PortalAuthGate({
  mode,
  siteName,
  user,
  denialMessage,
  onGoogleLogin,
  onLogout,
  onBackHome,
  onGoSignup,
  onVerifiedRefresh,
}: PortalAuthGateProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const isAdmin = mode === 'admin';

  const resolveVendorEmail = async (rawInput: string): Promise<{ email?: string; error?: string }> => {
    const trimmed = rawInput.trim().toLowerCase();
    if (!trimmed) return { error: 'لطفاً جیمیل یا نام کاربری خود را وارد کنید.' };
    if (trimmed.includes('@')) {
      return { email: trimmed };
    }
    const handle = normalizeVendorUsername(trimmed);
    if (!isValidVendorUsername(handle)) {
      return { error: 'نام کاربری واردشده نامعتبر است (حداقل ۳ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط).' };
    }
    try {
      const [fb, fs] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/firestore'),
      ]);
      const snap = await fs.getDoc(fs.doc(fb.db, 'vendorHandles', handle));
      if (!snap.exists()) {
        return { error: 'این نام کاربری توسط مدیر اصلی سایت ثبت نشده است.' };
      }
      const data = snap.data() as VendorHandle;
      if (data.status !== 'active') {
        return { error: 'دسترسی این نام کاربری موقتاً توسط مدیر اصلی معلق شده است.' };
      }
      return { email: data.email.trim().toLowerCase() };
    } catch {
      return { error: 'امکان بررسی نام کاربری در سرور وجود نداشت. لطفاً دوباره تلاش کنید.' };
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      let targetEmail = identifier.trim().toLowerCase();
      if (!isAdmin) {
        const resolved = await resolveVendorEmail(identifier);
        if (!resolved.email) {
          setErr(resolved.error || 'ورود مجاز نیست.');
          return;
        }
        targetEmail = resolved.email;
      }
      const [fb, authMod] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/auth'),
      ]);
      await authMod.signInWithEmailAndPassword(fb.auth, targetEmail, password);
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErr(
          'ورود با رمز عبور هنوز در تنظیمات Firebase فعال نشده است. لطفاً با دکمه «ورود با گوگل / جیمیل» وارد شوید.'
        );
      } else if (code === 'auth/too-many-requests') {
        setErr('تعداد تلاش‌های ناموفق بیش از حد بوده است. لطفاً کمی بعد دوباره تلاش کنید.');
      } else {
        setErr(
          isAdmin
            ? 'ایمیل یا رمز عبور اشتباه است، یا روش ورود ایمیل/رمز عبور فعال نشده است.'
            : 'جیمیل/نام کاربری یا رمز عبور اشتباه است. فقط حساب‌های ثبت‌شده توسط مدیر اصلی مجاز به ورود هستند.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    const raw = identifier.trim() || user?.email || '';
    if (!raw) {
      setErr(
        isAdmin
          ? 'ابتدا ایمیل خود را وارد کنید تا لینک تغییر رمز ارسال شود.'
          : 'ابتدا جیمیل یا نام کاربری خود را وارد کنید تا لینک تغییر رمز ارسال شود.'
      );
      return;
    }
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      let targetEmail = raw.toLowerCase();
      if (!isAdmin && !targetEmail.includes('@')) {
        const resolved = await resolveVendorEmail(raw);
        if (!resolved.email) {
          setErr(resolved.error || 'نام کاربری یافت نشد.');
          return;
        }
        targetEmail = resolved.email;
      }
      const [fb, authMod] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/auth'),
      ]);
      await authMod.sendPasswordResetEmail(fb.auth, targetEmail);
      setMsg('لینک امن تغییر رمز عبور به جیمیل ثبت‌شده ارسال شد. پوشه اسپم را نیز بررسی کنید.');
    } catch {
      setErr('ارسال لینک بازیابی ناموفق بود. از صحت جیمیل اطمینان حاصل کنید.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const authMod = await import('firebase/auth');
      await authMod.sendEmailVerification(user);
      setMsg('ایمیل تایید دوباره ارسال شد. پس از کلیک روی لینک داخل ایمیل، دکمه «بررسی مجدد تایید» را بزنید.');
    } catch {
      setErr('ارسال مجدد ایمیل تایید ناموفق بود. چند لحظه صبر کنید و دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  };

  const handleReloadVerification = async () => {
    if (!user) return;
    setBusy(true);
    setErr('');
    try {
      await user.reload();
      if (user.emailVerified) {
        setMsg('ایمیل شما تایید شد. در حال باز کردن پنل...');
        onVerifiedRefresh?.();
      } else {
        setErr('ایمیل هنوز تایید نشده است. لطفاً لینک ارسال‌شده در صندوق ورودی یا اسپم را باز کنید.');
      }
    } catch {
      setErr('بررسی وضعیت ایمیل ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto px-4 py-12 md:py-16 smooth-enter">
      <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-7 md:p-9 space-y-6">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-[#C81E3A]/10 text-[#C81E3A] border border-[#C81E3A]/15">
            {isAdmin ? <ShieldCheck className="w-7 h-7" /> : <Store className="w-7 h-7" />}
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-white">
            {isAdmin ? 'درگاه ورود مدیر اصلی' : 'درگاه اختصاصی مدیران فروشگاه'}
          </h1>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
            {isAdmin
              ? `ورود به پنل کنترل مرکزی ${siteName} تنها برای حساب‌های مدیر اصلی تاییدشده مجاز است.`
              : 'ورود به پنل فروشگاه فقط برای جیمیل‌ها، نام‌های کاربری و رمزهای عبور ثبت‌شده توسط مدیر اصلی مجاز است.'}
          </p>
        </div>

        {!isAdmin && !user && (
          <div className="flex items-start gap-2.5 text-[11px] leading-6 text-neutral-600 dark:text-neutral-300 bg-white/60 dark:bg-neutral-900/50 border border-neutral-200/70 dark:border-neutral-800 rounded-2xl p-3.5">
            <UserCheck className="w-4 h-4 text-[#C81E3A] shrink-0 mt-0.5" />
            <span>
              ثبت‌نام آزاد در این درگاه غیرفعال است. پس از تایید فروشگاه شما توسط مدیر اصلی، با جیمیل یا نام کاربری اختصاصی خود وارد شوید.
            </span>
          </div>
        )}

        {user ? (
          <div className="space-y-4 text-center">
            {!user.emailVerified ? (
              <div className="bg-amber-50/85 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900/60 rounded-2xl p-4 text-xs text-amber-900 dark:text-amber-200 leading-6 space-y-3">
                <MailCheck className="w-6 h-6 mx-auto text-amber-600 dark:text-amber-400" />
                <p>
                  حساب <strong dir="ltr" className="font-mono-tabular">{user.email}</strong> نیاز به تایید ایمیل دارد. برای امنیت بیشتر، لینک تایید را در ایمیل خود باز کنید یا با گوگل وارد شوید.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResendVerification()}
                    className="px-3.5 py-2 rounded-xl border border-amber-400/70 text-xs font-medium hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer"
                  >
                    ارسال مجدد لینک تایید
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReloadVerification()}
                    className="brand-btn px-3.5 py-2 rounded-xl text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    بررسی مجدد تایید
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 rounded-2xl p-4 text-xs text-rose-800 dark:text-rose-200 leading-6 space-y-2">
                <ShieldAlert className="w-6 h-6 mx-auto text-rose-600 dark:text-rose-400" />
                <p>
                  {denialMessage || (
                    <>
                      شما با حساب <strong dir="ltr" className="font-mono-tabular">{user.email}</strong> وارد شده‌اید، اما این حساب توسط مدیر اصلی برای دسترسی به{' '}
                      {isAdmin ? 'پنل مدیریت اصلی' : 'پنل فروشگاه'} ثبت نشده یا موقتاً تعلیق است.
                    </>
                  )}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void onLogout()}
                className="px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer"
              >
                خروج و ورود با حساب دیگر
              </button>
              {!isAdmin && onGoSignup && (
                <button
                  type="button"
                  onClick={onGoSignup}
                  className="brand-btn px-4 py-2.5 rounded-xl text-white text-xs font-medium cursor-pointer"
                >
                  ارسال درخواست فروشندگی
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => void onGoogleLogin()}
              className="brand-btn w-full py-3 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              {isAdmin ? 'ورود سریع و امن با گوگل' : 'ورود با جیمیل تاییدشده (گوگل)'}
            </button>

            <div className="flex items-center gap-3 text-[11px] text-neutral-400">
              <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
              <span>{isAdmin ? 'یا ورود با ایمیل و رمز عبور' : 'یا ورود با جیمیل / نام کاربری و رمز عبور'}</span>
              <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  {isAdmin ? 'ایمیل مدیر اصلی' : 'جیمیل یا نام کاربری فروشگاه'}
                </label>
                <input
                  type={isAdmin ? 'email' : 'text'}
                  required
                  dir="ltr"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={isAdmin ? 'admin@example.com' : 'store_admin یا vendor@gmail.com'}
                  className="w-full px-4 py-2.5 text-sm text-left font-mono-tabular rounded-xl border border-neutral-300/80 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  رمز عبور
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-2.5 text-sm text-left rounded-xl border border-neutral-300/80 dark:border-neutral-700 bg-white/85 dark:bg-neutral-900/85 focus:outline-none focus:ring-2 focus:ring-[#C81E3A]/30"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                {busy ? 'در حال بررسی مجوز...' : isAdmin ? 'ورود با ایمیل و رمز' : 'ورود به پنل فروشگاه'}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1 text-neutral-600 dark:text-neutral-400 hover:text-[#C81E3A] cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                فراموشی / ارسال لینک تغییر رمز
              </button>
              {!isAdmin && onGoSignup && (
                <button
                  type="button"
                  onClick={onGoSignup}
                  className="text-[#C81E3A] font-medium hover:underline cursor-pointer"
                >
                  ثبت‌نام فروشنده جدید
                </button>
              )}
            </div>
          </div>
        )}

        {err && (
          <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50/85 dark:bg-rose-950/35 border border-rose-200/70 dark:border-rose-900/50 rounded-xl p-3 text-center leading-6">
            {err}
          </p>
        )}
        {msg && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50/85 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/50 rounded-xl p-3 text-center leading-6">
            {msg}
          </p>
        )}

        <div className="pt-3 border-t border-neutral-200/70 dark:border-neutral-800/70 text-center">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            بازگشت به فروشگاه اصلی
          </button>
        </div>
      </div>
    </section>
  );
}
