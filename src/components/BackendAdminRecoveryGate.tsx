import { apiUrl } from '../lib/api';
import { useState } from 'react';
import { ArrowRight, KeyRound, ShieldAlert } from 'lucide-react';

interface BackendAdminRecoveryGateProps {
  siteName?: string;
  onBackHome: () => void;
}

/**
 * Shown on /sistanwolf when Firebase is disabled, so the site owner can sign in
 * with the backend admin password/token and turn the Firebase connection back on.
 */
export function BackendAdminRecoveryGate({
  siteName,
  onBackHome,
}: BackendAdminRecoveryGateProps) {
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secret.trim()) {
      setError('رمز مدیریت بک‌اند را وارد کنید.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const loginResp = await fetch(apiUrl('/api/backend/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
      });
      const loginData = (await loginResp.json()) as { token?: string; error?: string };
      if (!loginResp.ok || !loginData.token) {
        setError(loginData.error || 'رمز مدیریت بک‌اند اشتباه است.');
        return;
      }
      const patchResp = await fetch(apiUrl('/api/runtime-config'), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginData.token}`,
        },
        body: JSON.stringify({ firebaseEnabled: true }),
      });
      const patchData = (await patchResp.json()) as { ok?: boolean; error?: string };
      if (!patchResp.ok || !patchData.ok) {
        setError(patchData.error || 'فعال‌سازی مجدد فایربیس انجام نشد.');
        return;
      }
      try {
        localStorage.setItem('bazarara_firebase_enabled', '1');
      } catch {
        // ignore storage errors
      }
      window.location.href = '/sistanwolf';
    } catch {
      setError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-14">
      <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-7 md:p-9 space-y-5 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
            اتصال فایربیس غیرفعال است
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-7">
            مدیر اصلی سایت، اتصال {siteName || 'سایت'} به فایربیس را غیرفعال کرده است و سایت
            مستقیم از دیتابیس مستقل سرور اجرا می‌شود. برای فعال‌سازی مجدد، رمز مدیریت بک‌اند
            (مقدار BACKEND_ADMIN_TOKEN در سرور یا رمزی که در پنل ثبت کرده‌اید) را وارد کنید.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-right">
          <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            رمز مدیریت بک‌اند
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input type="text" name="username" autoComplete="username" value="super-admin" readOnly hidden />
            <input
              type="password"
              dir="ltr"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="BACKEND_ADMIN_TOKEN یا رمز ثبت‌شده"
              autoComplete="current-password"
              className="flex-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm outline-none focus:border-[#C81E3A]"
            />
            <button
              type="submit"
              disabled={busy}
              className="brand-btn inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              {busy ? 'در حال بررسی...' : 'فعال‌سازی فایربیس'}
            </button>
          </div>
          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </form>

        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-[#C81E3A] cursor-pointer"
        >
          <ArrowRight className="w-3.5 h-3.5" />
          بازگشت به فروشگاه
        </button>
      </div>
    </div>
  );
}
