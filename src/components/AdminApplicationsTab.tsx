import { useState } from 'react';
import {
  Check,
  Clock,
  Inbox,
  Mail,
  MapPin,
  Phone,
  Search,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatNumberFa } from '../lib/format';
import type { VendorApplication } from '../types';

interface AdminApplicationsTabProps {
  applications: VendorApplication[];
  busy: boolean;
  onDecision: (
    app: VendorApplication,
    decision: 'approved' | 'rejected',
    note?: string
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

export function AdminApplicationsTab({
  applications,
  busy,
  onDecision,
  onFeedback,
  onRefresh,
}: AdminApplicationsTabProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | VendorApplication['status']>('all');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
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

  const handleUpdateNote = async (app: VendorApplication) => {
    const cleanNote = (notes[app.id] ?? app.reviewNote ?? '').trim().slice(0, 500);
    try {
      await updateDoc(doc(db, 'vendorApplications', app.id), {
        reviewNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
      onFeedback(`یادداشت بررسی برای «${app.storeName}» ذخیره شد.`, 'success');
      onRefresh();
    } catch {
      onFeedback('ذخیره یادداشت بررسی انجام نشد.', 'error');
    }
  };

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
            const draftNote = notes[app.id] ?? app.reviewNote ?? '';
            const confirming = confirmDeleteId === app.id;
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

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    value={draftNote}
                    maxLength={500}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                    }
                    placeholder="یادداشت مدیر برای متقاضی (اختیاری)..."
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                  {app.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleUpdateNote(app)}
                      className="px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer whitespace-nowrap"
                    >
                      ذخیره یادداشت
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center gap-2">
                    {app.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onDecision(app, 'approved', draftNote)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          تایید و ساخت فروشگاه + پنل فروشنده
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onDecision(app, 'rejected', draftNote)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:text-rose-600 hover:border-rose-400 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          رد درخواست
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-neutral-500">
                        {app.reviewNote ? `یادداشت ثبت‌شده: ${app.reviewNote}` : 'بدون یادداشت'}
                      </span>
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
