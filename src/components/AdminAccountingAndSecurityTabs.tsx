import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Lock,
  Plus,
  Receipt,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatNumberFa, formatToman, makeSafeId } from '../lib/format';
import type { AdminMember, Order, Settlement, SiteSettings, Store } from '../types';

interface AdminAccountingTabProps {
  stores: Store[];
  orders: Order[];
  settlements: Settlement[];
  currentUserUid: string;
  onRefresh: () => void;
  setFeedback: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminAccountingTab({
  stores,
  orders,
  settlements,
  currentUserUid,
  onRefresh,
  setFeedback,
}: AdminAccountingTabProps) {
  const [storeId, setStoreId] = useState(stores[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [refCode, setRefCode] = useState('');
  const [note, setNote] = useState('');
  const [settlementStatus, setSettlementStatus] = useState<'paid' | 'pending'>('paid');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!stores.some((s) => s.id === storeId)) {
      setStoreId(stores[0]?.id || '');
    }
  }, [stores, storeId]);

  const summary = useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== 'cancelled');
    const grossTotal = validOrders.reduce((s, o) => s + o.totalAmount, 0);
    const paidTotal = validOrders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((s, o) => s + o.totalAmount, 0);
    const pendingTotal = grossTotal - paidTotal;

    const byStore = stores.map((st) => {
      const storeGross = validOrders.reduce((sum, o) => {
        const sub = o.items
          .filter((i) => i.storeId === st.id)
          .reduce((a, i) => a + i.price * i.quantity, 0);
        return sum + sub;
      }, 0);
      const commission = Math.round((storeGross * (st.commissionRate || 0)) / 100);
      const netVendor = Math.max(0, storeGross - commission);
      const settled = settlements
        .filter((r) => r.storeId === st.id && r.status === 'paid')
        .reduce((a, r) => a + r.amount, 0);
      return {
        store: st,
        gross: storeGross,
        commission,
        netVendor,
        settled,
        balance: Math.max(0, netVendor - settled),
      };
    });

    const totalCommission = byStore.reduce((s, b) => s + b.commission, 0);
    const totalPayable = byStore.reduce((s, b) => s + b.balance, 0);
    const totalSettled = byStore.reduce((s, b) => s + b.settled, 0);

    const statusCounts = {
      pending: orders.filter((o) => o.status === 'pending').length,
      processing: orders.filter((o) => o.status === 'processing').length,
      shipped: orders.filter((o) => o.status === 'shipped').length,
      delivered: orders.filter((o) => o.status === 'delivered').length,
      cancelled: orders.filter((o) => o.status === 'cancelled').length,
    };

    return {
      grossTotal,
      paidTotal,
      pendingTotal,
      totalCommission,
      totalPayable,
      totalSettled,
      byStore,
      statusCounts,
    };
  }, [orders, stores, settlements]);

  const chartData = summary.byStore.slice(0, 8).map((row) => ({
    name: row.store.name.slice(0, 14),
    فروش: row.gross,
    کمیسیون: row.commission,
    سهم_فروشنده: row.netVendor,
  }));

  const exportCsv = () => {
    const headers = ['نام فروشگاه', 'نرخ کمیسیون (%)', 'فروش ناخالص (تومان)', 'کمیسیون پلتفرم', 'سهم خالص فروشنده', 'تسویه‌شده', 'مانده قابل پرداخت'];
    const rows = summary.byStore.map((r) => [
      `"${r.store.name.replace(/"/g, '""')}"`,
      r.store.commissionRate,
      r.gross,
      r.commission,
      r.netVendor,
      r.settled,
      r.balance,
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bazarara-accounting-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('گزارش مالی CSV با موفقیت دانلود شد.', 'success');
  };

  const addSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = stores.find((s) => s.id === storeId) || stores[0];
    const numAmount = Math.floor(Number(amount) || 0);
    if (!target || numAmount <= 0) {
      setFeedback('فروشگاه و مبلغ معتبر وارد کنید.', 'error');
      return;
    }
    setBusy(true);
    try {
      const id = makeSafeId('settle');
      await setDoc(doc(db, 'settlements', id), {
        id,
        storeId: target.id,
        storeName: target.name,
        amount: numAmount,
        referenceCode: refCode.trim().slice(0, 80),
        note: note.trim().slice(0, 300),
        status: settlementStatus,
        createdByUid: currentUserUid,
        createdAt: serverTimestamp(),
      });
      setAmount('');
      setRefCode('');
      setNote('');
      setFeedback(`تسویه حساب برای «${target.name}» ثبت شد.`, 'success');
      onRefresh();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      try {
        handleFirestoreError(err, OperationType.CREATE, 'settlements');
      } catch {
        setFeedback(`ثبت سند تسویه ناموفق بود${code ? ` (${code})` : ''}.`, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#C81E3A]" />
            سیستم حسابداری، کمیسیون و گزارش‌گیری مالی
          </h3>
          <p className="text-xs text-neutral-500 mt-1">
            محاسبه دقیق فروش ناخالص، سهم پلتفرم، تسویه فروشندگان و خروجی اکسل (CSV).
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/80 dark:bg-neutral-900/80 text-xs font-medium hover:border-[#C81E3A] cursor-pointer"
        >
          <Download className="w-4 h-4 text-[#C81E3A]" />
          دانلود گزارش اکسل (CSV)
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'فروش ناخالص کل', value: formatToman(summary.grossTotal), note: `وصول‌شده: ${formatToman(summary.paidTotal)}` },
          { label: 'کمیسیون خالص پلتفرم', value: formatToman(summary.totalCommission), note: 'سهم مدیریت اصلی' },
          { label: 'مانده قابل تسویه', value: formatToman(summary.totalPayable), note: `تسویه‌شده: ${formatToman(summary.totalSettled)}` },
          { label: 'در انتظار پرداخت', value: formatToman(summary.pendingTotal), note: `${formatNumberFa(orders.length)} سفارش کل` },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-4"
          >
            <p className="text-xs text-neutral-500">{kpi.label}</p>
            <p className="text-base md:text-lg font-bold text-neutral-900 dark:text-white mt-1 tabular-nums">
              {kpi.value}
            </p>
            <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* Order status funnel */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        {[
          { label: 'در انتظار تایید', count: summary.statusCounts.pending },
          { label: 'در حال آماده‌سازی', count: summary.statusCounts.processing },
          { label: 'ارسال شده', count: summary.statusCounts.shipped },
          { label: 'تحویل شده', count: summary.statusCounts.delivered },
          { label: 'لغو شده', count: summary.statusCounts.cancelled },
        ].map((s) => (
          <div
            key={s.label}
            className="bg-white/80 dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl px-4 py-3 text-center"
          >
            <p className="text-neutral-500">{s.label}</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{formatNumberFa(s.count)}</p>
          </div>
        ))}
      </div>

      {/* Financial comparison chart */}
      <div className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-6">
        <h4 className="text-sm font-bold mb-4">نمودار مالی فروشگاه‌ها (فروش / کمیسیون / سهم فروشنده)</h4>
        {chartData.length > 0 ? (
          <div className="h-72 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="فروش" fill="#2563EB" radius={[6, 6, 0, 0]} />
                <Bar dataKey="سهم_فروشنده" fill="#10B981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="کمیسیون" fill="#C81E3A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-xs text-neutral-500 py-8 text-center">
            هنوز فروشگاهی در پایگاه داده ثبت نشده است. از بخش «نمای کلی» یا «فروشگاه‌ها» داده‌های اولیه را بارگذاری کنید.
          </p>
        )}
      </div>

      {/* Per-store ledger */}
      <div className="bg-white/85 dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
            <tr>
              <th className="py-3 px-4 font-medium">فروشگاه</th>
              <th className="py-3 px-4 font-medium">کمیسیون</th>
              <th className="py-3 px-4 font-medium">فروش ناخالص</th>
              <th className="py-3 px-4 font-medium">سهم پلتفرم</th>
              <th className="py-3 px-4 font-medium">تسویه‌شده</th>
              <th className="py-3 px-4 font-medium">مانده قابل پرداخت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {summary.byStore.map((row) => (
              <tr key={row.store.id}>
                <td className="py-3 px-4 font-semibold">{row.store.name}</td>
                <td className="py-3 px-4 tabular-nums">{formatNumberFa(row.store.commissionRate)}٪</td>
                <td className="py-3 px-4 tabular-nums">{formatToman(row.gross)}</td>
                <td className="py-3 px-4 tabular-nums text-[#C81E3A] font-medium">
                  {formatToman(row.commission)}
                </td>
                <td className="py-3 px-4 tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatToman(row.settled)}
                </td>
                <td className="py-3 px-4 tabular-nums font-bold">{formatToman(row.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Record Settlement */}
      <form
        onSubmit={addSettlement}
        className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
      >
        <h4 className="text-sm font-bold flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#C81E3A]" />
          ثبت سند تسویه حساب با فروشگاه
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
            className="px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <input
            required
            type="number"
            min={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="مبلغ واریز (تومان)"
            className="px-3.5 py-2.5 text-xs tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
          <input
            dir="ltr"
            value={refCode}
            onChange={(e) => setRefCode(e.target.value)}
            placeholder="شماره پیگیری بانکی"
            className="px-3.5 py-2.5 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="توضیح سند (اختیاری)"
            className="px-3.5 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
          <select
            value={settlementStatus}
            onChange={(e) => setSettlementStatus(e.target.value as 'paid' | 'pending')}
            aria-label="وضعیت سند تسویه"
            className="px-3 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          >
            <option value="paid">پرداخت شده</option>
            <option value="pending">در انتظار پرداخت</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="brand-btn px-5 py-2.5 rounded-xl text-white text-xs font-medium cursor-pointer disabled:opacity-50"
        >
          ثبت سند پرداخت
        </button>

        {settlements.length > 0 && (
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
            {settlements.map((st) => (
              <div
                key={st.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs bg-neutral-50/80 dark:bg-neutral-900/70 rounded-xl px-4 py-2.5"
              >
                <div>
                  <span className="font-semibold">{st.storeName}</span>
                  <span className="mx-2 text-neutral-400">·</span>
                  <span className="tabular-nums">{formatToman(st.amount)}</span>
                  <span
                    className={`mx-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      st.status === 'paid'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {st.status === 'paid' ? 'پرداخت شده' : 'در انتظار پرداخت'}
                  </span>
                  {st.referenceCode && (
                    <>
                      <span className="mx-2 text-neutral-400">·</span>
                      <span className="font-mono-tabular text-neutral-500" dir="ltr">
                        {st.referenceCode}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const nextStatus = st.status === 'paid' ? 'pending' : 'paid';
                      try {
                        await updateDoc(doc(db, 'settlements', st.id), { status: nextStatus });
                        setFeedback(
                          `وضعیت سند تسویه «${st.storeName}» به «${nextStatus === 'paid' ? 'پرداخت شده' : 'در انتظار پرداخت'}» تغییر کرد.`,
                          'success'
                        );
                        onRefresh();
                      } catch (err) {
                        const code = (err as { code?: string })?.code || '';
                        setFeedback(`تغییر وضعیت سند تسویه ناموفق بود${code ? ` (${code})` : ''}.`, 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-[11px] text-[#C81E3A] hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {st.status === 'paid' ? 'برگشت به در انتظار' : 'علامت‌گذاری پرداخت شده'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await deleteDoc(doc(db, 'settlements', st.id));
                        setFeedback(`سند تسویه «${st.storeName}» حذف شد.`, 'success');
                        onRefresh();
                      } catch (err) {
                        const code = (err as { code?: string })?.code || '';
                        setFeedback(`حذف سند تسویه ناموفق بود${code ? ` (${code})` : ''}.`, 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-neutral-400 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                    aria-label="حذف سند"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}

interface AdminSecurityTabProps {
  cms: SiteSettings;
  setCms: React.Dispatch<React.SetStateAction<SiteSettings>>;
  admins: AdminMember[];
  currentUserEmail: string;
  busy: boolean;
  onSaveAll: () => void;
  setFeedback: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminSecurityTab({
  cms,
  setCms,
  admins,
  currentUserEmail,
  busy,
  onSaveAll,
  setFeedback,
}: AdminSecurityTabProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetEmail, setResetEmail] = useState(currentUserEmail);
  const [copiedKey, setCopiedKey] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const adminUrl = `${origin}/sistanwolf`;
  const vendorUrl = `${origin}/frooshandeghan`;

  const user = auth.currentUser;
  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password')
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // clipboard denied
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;
    if (newPassword.length < 8) {
      setFeedback('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.', 'error');
      return;
    }
    setPwBusy(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setFeedback('رمز عبور حساب شما با موفقیت تغییر یافت.', 'success');
    } catch {
      setFeedback('تغییر رمز عبور ناموفق بود. رمز فعلی را بررسی کنید.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  const handleSendReset = async (targetEmail: string) => {
    if (!targetEmail.trim()) return;
    setPwBusy(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail.trim());
      setFeedback(`لینک امن تغییر رمز عبور به «${targetEmail}» ارسال شد.`, 'success');
    } catch {
      setFeedback('ارسال ایمیل بازیابی رمز ناموفق بود.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Dedicated Portal URLs */}
      <div className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Lock className="w-5 h-5 text-[#C81E3A]" />
          لینک‌های اختصاصی ورود مدیران
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {[
            { key: 'admin', title: 'لینک مدیر اصلی', url: adminUrl, note: 'ایندکس‌نشده در گوگل (noindex) + احراز هویت مدیر ارشد' },
            { key: 'vendor', title: 'لینک مشترک مدیران فروشگاه‌ها', url: vendorUrl, note: 'برای ارسال به فروشندگان تاییدشده جهت مدیریت فروشگاه' },
          ].map((item) => (
            <div
              key={item.key}
              className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 bg-white/70 dark:bg-neutral-900/70 space-y-2"
            >
              <p className="font-bold text-neutral-900 dark:text-white">{item.title}</p>
              <div className="flex items-center justify-between gap-2">
                <code dir="ltr" className="text-[11px] font-mono-tabular text-[#C81E3A] truncate">
                  {item.url}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(item.key, item.url)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 shrink-0 cursor-pointer"
                >
                  {copiedKey === item.key ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === item.key ? 'کپی شد' : 'کپی'}
                </button>
              </div>
              <p className="text-[11px] text-neutral-500">{item.note}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Maintenance Mode */}
      <div className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              غیرفعال کردن موقت سایت (حالت تعمیر و نگهداری)
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              هنگام فعال‌سازی، صفحه عمومی فروشگاه به‌طور موقت پیام بروزرسانی نمایش می‌دهد اما مسیر <code dir="ltr">/sistanwolf</code> برای مدیر اصلی باز می‌ماند.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={Boolean(cms.maintenanceMode)}
              onChange={(e) => setCms({ ...cms, maintenanceMode: e.target.checked })}
              className="w-4 h-4 accent-[#C81E3A]"
            />
            فعال‌سازی حالت تعلیق موقت
          </label>
        </div>
        <textarea
          rows={2}
          value={cms.maintenanceMessage || ''}
          onChange={(e) => setCms({ ...cms, maintenanceMessage: e.target.value })}
          placeholder="پیام نمایش داده شده به کاربران در حالت نگهداری..."
          className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
        />
        <button
          type="button"
          disabled={busy}
          onClick={onSaveAll}
          className="brand-btn px-5 py-2.5 rounded-xl text-white text-xs font-medium cursor-pointer disabled:opacity-50"
        >
          ذخیره وضعیت سایت
        </button>
      </div>

      {/* Password Management via Firebase Auth */}
      <div className="glass-surface border border-white/60 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#C81E3A]" />
            تغییر و بازیابی امن رمز عبور مدیران
          </h3>
          <p className="text-xs text-neutral-500 mt-1 leading-6">
            برای حداکثر امنیت، هیچ رمز عبوری در پایگاه داده سایت ذخیره نمی‌شود و مدیریت رمزها مستقیماً توسط سیستم رمزنگاری‌شده Firebase Authentication انجام می‌شود.
          </p>
        </div>

        {hasPasswordProvider ? (
          <form onSubmit={handleChangeOwnPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              type="password"
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="رمز عبور فعلی"
              className="px-3.5 py-2.5 text-xs text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
            <input
              required
              type="password"
              dir="ltr"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
              className="px-3.5 py-2.5 text-xs text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={pwBusy}
              className="brand-btn px-4 py-2.5 rounded-xl text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              تغییر رمز حساب من
            </button>
          </form>
        ) : (
          <div className="bg-neutral-50 dark:bg-neutral-900 rounded-xl p-4 text-xs text-neutral-600 dark:text-neutral-300 leading-6">
            شما با حساب گوگل وارد شده‌اید؛ رمز عبور حساب گوگل مستقیماً از تنظیمات حساب Google مدیریت می‌شود. برای مدیرانی که با ایمیل و رمز وارد می‌شوند، از بخش ارسال لینک تغییر رمز در پایین استفاده کنید.
          </div>
        )}

        <div className="border-t border-neutral-200 dark:border-neutral-800 pt-4 space-y-3">
          <p className="text-xs font-bold">ارسال لینک امن تغییر/تنظیم رمز عبور به ایمیل ادمین‌ها</p>
          <div className="flex flex-wrap gap-2">
            <input
              type="email"
              dir="ltr"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="email@example.com"
              className="flex-1 min-w-[220px] px-3.5 py-2 text-xs text-left font-mono-tabular rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
            <button
              type="button"
              disabled={pwBusy}
              onClick={() => void handleSendReset(resetEmail)}
              className="px-4 py-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              ارسال لینک تغییر رمز
            </button>
          </div>
          {admins.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {admins.map((a) => (
                <button
                  key={a.uid}
                  type="button"
                  disabled={pwBusy}
                  onClick={() => void handleSendReset(a.email)}
                  className="text-[11px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:border-[#C81E3A] cursor-pointer"
                >
                  ارسال به {a.name} ({a.email})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
