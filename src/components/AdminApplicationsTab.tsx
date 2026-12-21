import { useState } from 'react';
import {
  Check,
  Clock,
  Inbox,
  KeyRound,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isValidVendorUsername, normalizeVendorUsername } from '../lib/firebase';
import { formatNumberFa } from '../lib/format';
import type { VendorApplication, VendorLimits } from '../types';

export interface ApplicationDecisionPayload {
  note?: string;
  managerMessage?: string;
  username?: string;
  password?: string;
  limits?: VendorLimits;
}

interface AdminApplicationsTabProps {
  applications: VendorApplication[];
  busy: boolean;
  onDecision: (
    app: VendorApplication,
    decision: 'approved' | 'rejected',
    payload?: ApplicationDecisionPayload
  ) => Promise<void>;
  onFeedback: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => void;
}

const STATUS_META: Record<
  VendorApplication['status'],
  { label: string; className: string }
> = {
  pending: {
    label: 'در انتظار بررسی',
    className:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  approved: {
    label: 'تایید شده',
    className:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  rejected: {
    label: 'رد شده',
    className:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
  },
};

function generateStrongPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  let result = '';
  const arr = new Uint32Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
    for (let i = 0; i < length; i += 1) {
      result += chars[arr[i] % chars.length];
    }
  } else {
    for (let i = 0; i < length; i += 1) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return result;
}

function suggestUsername(app: VendorApplication): string {
  const emailPart = (app.email || '').split('@')[0] || '';
  const normalized = normalizeVendorUsername(emailPart || app.storeName);
  if (isValidVendorUsername(normalized)) return normalized;
  return `shop_${app.id.replace(/[^a-z0-9]/gi, '').slice(-6).toLowerCase()}`;
}

export function AdminApplicationsTab({
  applications,
  busy,
  onDecision,
  onFeedback,
  onRefresh,
}: AdminApplicationsTabProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | VendorApplication['status']>('all');
  const [search, setSearch] = useState('');
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [usernames, setUsernames] = useState<Record<string, string>>({});
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [maxProductsMap, setMaxProductsMap] = useState<Record<string, string>>({});
  const [maxDiscountMap, setMaxDiscountMap] = useState<Record<string, string>>({});
  const [commissionMap, setCommissionMap] = useState<Record<string, string>>({});
  const [directPublishMap, setDirectPublishMap] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const pendingCount = applications.filter((a) => a.status === 'pending').length;
  const approvedCount = applications.filter((a) => a.status === 'approved').length;
  const rejectedCount = applications.filter((a) => a.status === 'rejected').length;

  const filtered = applications.filter((a) => {
    if (statusFilter !== 'all' && a.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.storeName.toLowerCase().includes(q) ||
      a.applicantName.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      a.phone.toLowerCase().includes(q) ||
      (a.city || '').toLowerCase().includes(q) ||
      a.storeCategory.toLowerCase().includes(q)
    );
  });

  const handleDelete = async (app: VendorApplication) => {
    setDeletingId(app.id);
    try {
      await deleteDoc(doc(db, 'vendorApplications', app.id));
      setConfirmDeleteId(null);
      onFeedback(`درخواست فروشگاه «${app.storeName}» حذف شد.`, 'success');
      onRefresh();
    } catch {
      onFeedback('حذف درخواست انجام نشد. لطفاً دوباره تلاش کنید.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleUpdateMessageAndCreds = async (app: VendorApplication) => {
    const cleanMsg = (messages[app.id] ?? app.managerMessage ?? app.reviewNote ?? '').trim().slice(0, 1000);
    const cleanUserRaw = usernames[app.id] ?? app.assignedUsername ?? '';
    const cleanUser = cleanUserRaw.trim() ? normalizeVendorUsername(cleanUserRaw) : '';
    const cleanPass = (passwords[app.id] ?? app.assignedPassword ?? '').trim().slice(0, 128);

    if (cleanUser && !isValidVendorUsername(cleanUser)) {
      onFeedback('نام کاربری باید ۳ تا ۳۲ کاراکتر شامل حروف انگلیسی، عدد، خط تیره یا زیرخط باشد.', 'error');
      return;
    }

    try {
      await updateDoc(doc(db, 'vendorApplications', app.id), {
        reviewNote: cleanMsg.slice(0, 500),
        managerMessage: cleanMsg,
        ...(cleanUser ? { assignedUsername: cleanUser } : {}),
        ...(cleanPass ? { assignedPassword: cleanPass } : {}),
        updatedAt: serverTimestamp(),
      });
      onFeedback(`پیام مدیر و مشخصات نمایشی برای «${app.storeName}» بروزرسانی شد.`, 'success');
      onRefresh();
    } catch {
      onFeedback('ذخیره پیام مدیر انجام نشد.', 'error');
    }
  };

  const getDefaultMessage = (app: VendorApplication) =>
    `سلام ${app.applicantName} عزیز، درخواست فروشگاه «${app.storeName}» تایید شد. می‌توانید با نام کاربری و رمز عبور درج‌شده از طریق بخش ورود فروشندگان (/frooshandeghan) وارد پنل اختصاصی خود شوید.`;

  return (
    <div className="space-y-6">
      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <p className="text-xs text-neutral-500">کل درخواست‌ها</p>
          <p className="text-xl font-bold mt-1 tabular-nums">{formatNumberFa(applications.length)}</p>
        </div>
        <div className="bg-white dark:bg-[#12151B] border border-amber-200/80 dark:border-amber-900/60 rounded-xl p-4">
          <p className="text-xs text-amber-700 dark:text-amber-400">در انتظار بررسی</p>
          <p className="text-xl font-bold mt-1 tabular-nums text-amber-700 dark:text-amber-300">
            {formatNumberFa(pendingCount)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#12151B] border border-emerald-200/80 dark:border-emerald-900/60 rounded-xl p-4">
          <p className="text-xs text-emerald-700 dark:text-emerald-400">تایید شده</p>
          <p className="text-xl font-bold mt-1 tabular-nums text-emerald-700 dark:text-emerald-300">
            {formatNumberFa(approvedCount)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
          <p className="text-xs text-neutral-500">رد شده</p>
          <p className="text-xl font-bold mt-1 tabular-nums">{formatNumberFa(rejectedCount)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl">
          {(
            [
              { id: 'all', label: `همه (${formatNumberFa(applications.length)})` },
              { id: 'pending', label: `در انتظار (${formatNumberFa(pendingCount)})` },
              { id: 'approved', label: `تایید شده (${formatNumberFa(approvedCount)})` },
              { id: 'rejected', label: `رد شده (${formatNumberFa(rejectedCount)})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === f.id
                  ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی نام فروشگاه، ایمیل یا شهر..."
            className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center space-y-2">
          <Inbox className="w-10 h-10 text-neutral-300 dark:text-neutral-700 mx-auto" />
          <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
            {applications.length === 0
              ? 'هنوز درخواست همکاری یا ثبت‌نام فروشگاهی ارسال نشده است'
              : 'درخواستی مطابق فیلتر یا جستجوی انتخابی پیدا نشد'}
          </p>
          <p className="text-xs text-neutral-500">
            زمانی که فروشندگان از صفحه «فروشنده شوید» (/sell) فرم را ارسال کنند، درخواست‌ها همین‌جا نمایش داده می‌شوند.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((app) => {
            const meta = STATUS_META[app.status];
            const draftMsg =
              messages[app.id] ?? app.managerMessage ?? app.reviewNote ?? (app.status === 'pending' ? getDefaultMessage(app) : '');
            const draftUsername = usernames[app.id] ?? app.assignedUsername ?? suggestUsername(app);
            const draftPassword = passwords[app.id] ?? app.assignedPassword ?? '';
            const draftMaxProducts = maxProductsMap[app.id] ?? '50';
            const draftMaxDiscount = maxDiscountMap[app.id] ?? '50';
            const draftCommission = commissionMap[app.id] ?? '8';
            const draftDirectPublish = directPublishMap[app.id] ?? true;
            const confirming = confirmDeleteId === app.id;
            const isOpen = expandedId === app.id || app.status === 'pending';

            const submitApprove = () => {
              const cleanUser = draftUsername.trim() ? normalizeVendorUsername(draftUsername) : '';
              if (cleanUser && !isValidVendorUsername(cleanUser)) {
                onFeedback('نام کاربری باید ۳ تا ۳۲ کاراکتر شامل حروف انگلیسی، عدد، خط تیره یا زیرخط باشد.', 'error');
                return;
              }
              if (draftPassword && draftPassword.length < 8) {
                onFeedback('رمز عبور اولیه باید حداقل ۸ کاراکتر باشد (یا خالی بگذارید).', 'error');
                return;
              }
              void onDecision(app, 'approved', {
                note: draftMsg.slice(0, 500),
                managerMessage: draftMsg.slice(0, 1000),
                username: cleanUser || undefined,
                password: draftPassword.trim() || undefined,
                limits: {
                  maxProducts: Math.min(5000, Math.max(0, Number(draftMaxProducts) || 50)),
                  maxDiscountPercent: Math.min(90, Math.max(0, Number(draftMaxDiscount) || 50)),
                  customCommissionRate: Math.min(80, Math.max(0, Number(draftCommission) || 8)),
                  canPublishDirectly: draftDirectPublish,
                },
              });
            };

            return (
              <div
                key={app.id}
                className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StoreIcon className="w-4 h-4 text-[#C81E3A] shrink-0" />
                      <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                        {app.storeName}
                      </h3>
                      <span className="text-xs text-neutral-500">· {app.storeCategory}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                      <span>متقاضی: {app.applicantName}</span>
                      <span className="inline-flex items-center gap-1 font-mono-tabular" dir="ltr">
                        <Phone className="w-3.5 h-3.5" />
                        {app.phone}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-tabular" dir="ltr">
                        <Mail className="w-3.5 h-3.5" />
                        {app.email}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {app.city || 'ایران'}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap ${meta.className}`}
                  >
                    {app.status === 'pending' && <Clock className="w-3 h-3" />}
                    {meta.label}
                  </span>
                </div>

                <p className="text-xs text-neutral-700 dark:text-neutral-300 leading-6 bg-neutral-50 dark:bg-neutral-900/70 rounded-xl p-3.5">
                  {app.description}
                </p>

                {app.status !== 'pending' && (
                  <button
                    type="button"
                    onClick={() => setExpandedId(expandedId === app.id ? null : app.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C81E3A] hover:underline cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {isOpen ? 'بستن فرم پیام مدیر و مشخصات ورود' : 'ارسال / ویرایش پیام مدیر و نام کاربری و رمز'}
                  </button>
                )}

                {isOpen && (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-neutral-800 dark:text-neutral-200">
                      <KeyRound className="w-4 h-4 text-[#C81E3A]" />
                      <span>
                        {app.status === 'pending'
                          ? 'تعیین نام کاربری، رمز عبور اولیه، پیام مدیر و محدودیت‌ها هنگام تایید'
                          : 'ویرایش پیام مدیر و مشخصات نمایش‌شده در صفحه /sell برای متقاضی'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          نام کاربری فروشگاه (انگلیسی)
                        </label>
                        <input
                          dir="ltr"
                          value={draftUsername}
                          onChange={(e) =>
                            setUsernames((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          placeholder="store_username"
                          className="w-full px-3 py-2 text-xs font-mono-tabular text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          رمز عبور اولیه (حداقل ۸ کاراکتر)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            dir="ltr"
                            value={draftPassword}
                            onChange={(e) =>
                              setPasswords((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            placeholder="خالی = ورود فقط با جیمیل"
                            className="flex-1 px-3 py-2 text-xs font-mono-tabular text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setPasswords((prev) => ({
                                ...prev,
                                [app.id]: generateStrongPassword(12),
                              }))
                            }
                            title="تولید رمز عبور تصادفی قوی"
                            className="px-2.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-600 hover:border-[#C81E3A] cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {app.status === 'pending' && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] text-neutral-500 mb-1">سقف تعداد محصول</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={draftMaxProducts}
                            onChange={(e) =>
                              setMaxProductsMap((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-xs tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-500 mb-1">سقف تخفیف (٪)</label>
                          <input
                            type="number"
                            min={0}
                            max={90}
                            value={draftMaxDiscount}
                            onChange={(e) =>
                              setMaxDiscountMap((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-xs tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-500 mb-1">کمیسیون (٪)</label>
                          <input
                            type="number"
                            min={0}
                            max={80}
                            value={draftCommission}
                            onChange={(e) =>
                              setCommissionMap((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-xs tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 pt-5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftDirectPublish}
                            onChange={(e) =>
                              setDirectPublishMap((prev) => ({
                                ...prev,
                                [app.id]: e.target.checked,
                              }))
                            }
                            className="accent-[#C81E3A]"
                          />
                          <span>انتشار مستقیم کالا</span>
                        </label>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        پیام مدیر برای متقاضی (در صفحه /sell فقط برای این کاربر نمایش داده می‌شود)
                      </label>
                      <textarea
                        rows={3}
                        maxLength={1000}
                        value={draftMsg}
                        onChange={(e) =>
                          setMessages((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        placeholder="پیام تبریک، راهنمای شروع، دلیل رد یا توضیحات تکمیلی..."
                        className="w-full px-3 py-2 text-xs leading-6 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      />
                    </div>

                    {app.status !== 'pending' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUpdateMessageAndCreds(app)}
                          className="px-4 py-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 cursor-pointer"
                        >
                          ذخیره پیام مدیر و مشخصات
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center gap-2">
                    {app.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={submitApprove}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          تایید و ارسال نام کاربری/رمز + ساخت فروشگاه
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void onDecision(app, 'rejected', {
                              note: draftMsg.slice(0, 500),
                              managerMessage: draftMsg.slice(0, 1000),
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:text-rose-600 hover:border-rose-400 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          رد درخواست
                        </button>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                        {app.assignedUsername && (
                          <span className="font-mono-tabular px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800" dir="ltr">
                            @{app.assignedUsername}
                          </span>
                        )}
                        <span>
                          {app.managerMessage || app.reviewNote
                            ? `پیام مدیر: ${(app.managerMessage || app.reviewNote || '').slice(0, 90)}`
                            : 'بدون پیام مدیر'}
                        </span>
                      </div>
                    )}
                  </div>

                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === app.id}
                        onClick={() => void handleDelete(app)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        حذف قطعی
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[11px] cursor-pointer"
                      >
                        انصراف
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(app.id)}
                      className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف درخواست
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
