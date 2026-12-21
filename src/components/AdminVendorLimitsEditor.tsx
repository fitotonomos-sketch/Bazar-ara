import { useState } from 'react';
import { KeyRound, RefreshCw, Save, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import {
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  createVendorAuthUser,
  db,
  isValidVendorUsername,
  normalizeVendorUsername,
} from '../lib/firebase';
import type { AdminMember, Store, VendorApplication, VendorInvite } from '../types';

interface AdminVendorLimitsEditorProps {
  invite: VendorInvite;
  linkedAdmin?: AdminMember;
  linkedStore?: Store;
  linkedApplication?: VendorApplication;
  onSendPasswordReset: (email: string) => Promise<void>;
  onFeedback: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onSaved: () => void;
  onClose: () => void;
}

function generatePassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  const arr = new Uint32Array(length);
  let out = '';
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
    for (let i = 0; i < length; i += 1) out += chars[arr[i] % chars.length];
  } else {
    for (let i = 0; i < length; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function AdminVendorLimitsEditor({
  invite,
  linkedAdmin,
  linkedStore,
  linkedApplication,
  onSendPasswordReset,
  onFeedback,
  onSaved,
  onClose,
}: AdminVendorLimitsEditorProps) {
  const source = linkedAdmin || invite;

  const [status, setStatus] = useState<'active' | 'suspended'>(invite.status);
  const [syncStoreStatus, setSyncStoreStatus] = useState(true);
  const [username, setUsername] = useState(invite.username || linkedAdmin?.username || '');
  const [newPassword, setNewPassword] = useState('');
  const [credentialNote, setCredentialNote] = useState(source.credentialNote || '');

  const [maxProducts, setMaxProducts] = useState(String(source.maxProducts ?? 50));
  const [maxFeaturedProducts, setMaxFeaturedProducts] = useState(String(source.maxFeaturedProducts ?? 5));
  const [maxDiscountPercent, setMaxDiscountPercent] = useState(String(source.maxDiscountPercent ?? 50));
  const [maxStockPerProduct, setMaxStockPerProduct] = useState(String(source.maxStockPerProduct ?? 1000));
  const [maxDailyAiRequests, setMaxDailyAiRequests] = useState(String(source.maxDailyAiRequests ?? 20));
  const [maxImagesPerProduct, setMaxImagesPerProduct] = useState(String(source.maxImagesPerProduct ?? 4));
  const [customCommissionRate, setCustomCommissionRate] = useState(
    String(source.customCommissionRate ?? linkedStore?.commissionRate ?? 8)
  );

  const [canManageProducts, setCanManageProducts] = useState(source.canManageProducts !== false);
  const [canManageOrders, setCanManageOrders] = useState(source.canManageOrders !== false);
  const [canUseAi, setCanUseAi] = useState(source.canUseAi !== false);
  const [canEditPrices, setCanEditPrices] = useState(source.canEditPrices !== false);
  const [canDeleteProducts, setCanDeleteProducts] = useState(source.canDeleteProducts !== false);
  const [canPublishDirectly, setCanPublishDirectly] = useState(source.canPublishDirectly !== false);
  const [canViewCustomerPhone, setCanViewCustomerPhone] = useState(source.canViewCustomerPhone !== false);
  const [canImportFromDigikala, setCanImportFromDigikala] = useState(source.canImportFromDigikala !== false);
  const [canManageBranding, setCanManageBranding] = useState(linkedAdmin?.canManageBranding === true);

  const [saving, setSaving] = useState(false);

  const clampNum = (val: string, min: number, max: number, fallback: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(n)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNewUser = username.trim() ? normalizeVendorUsername(username) : '';
    if (cleanNewUser && !isValidVendorUsername(cleanNewUser)) {
      onFeedback('نام کاربری باید ۳ تا ۳۲ کاراکتر شامل حروف انگلیسی، عدد، خط تیره یا زیرخط باشد.', 'error');
      return;
    }
    if (newPassword && newPassword.length < 8) {
      onFeedback('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.', 'error');
      return;
    }

    setSaving(true);
    try {
      let authUid = invite.authUid || linkedAdmin?.uid || '';
      let authNote = '';
      if (newPassword) {
        const res = await createVendorAuthUser(invite.email, newPassword);
        if (res.uid) authUid = res.uid;
        if (res.reason) authNote = res.reason;
      }

      const limitsPayload = {
        maxProducts: clampNum(maxProducts, 0, 5000, 50),
        maxFeaturedProducts: clampNum(maxFeaturedProducts, 0, 500, 5),
        maxDiscountPercent: clampNum(maxDiscountPercent, 0, 90, 50),
        maxStockPerProduct: clampNum(maxStockPerProduct, 0, 1000000, 1000),
        maxDailyAiRequests: clampNum(maxDailyAiRequests, 0, 500, 20),
        maxImagesPerProduct: clampNum(maxImagesPerProduct, 1, 4, 4),
        customCommissionRate: clampNum(customCommissionRate, 0, 80, 8),
        canManageProducts,
        canManageOrders,
        canUseAi,
        canEditPrices,
        canDeleteProducts,
        canPublishDirectly,
        canViewCustomerPhone,
        canImportFromDigikala,
        credentialNote: credentialNote.trim().slice(0, 300),
      };

      const batch = writeBatch(db);
      const oldUsername = (invite.username || '').trim();
      const cleanEmail = invite.email.trim().toLowerCase();

      // Update vendorInvites
      batch.update(doc(db, 'vendorInvites', invite.id), {
        username: cleanNewUser,
        status,
        ...(authUid ? { authUid } : {}),
        ...(newPassword ? { hasPasswordAuth: true } : {}),
        ...limitsPayload,
        updatedAt: serverTimestamp(),
      });

      // Atomic username handle update
      if (oldUsername && oldUsername !== cleanNewUser) {
        batch.delete(doc(db, 'vendorHandles', oldUsername));
      }
      if (cleanNewUser) {
        batch.set(doc(db, 'vendorHandles', cleanNewUser), {
          username: cleanNewUser,
          email: cleanEmail,
          status,
          role: 'vendor_admin',
          updatedAt: serverTimestamp(),
        });
      }

      // Update linked admin doc if exists
      const targetAdminUid = linkedAdmin?.uid || authUid;
      if (targetAdminUid && linkedAdmin) {
        batch.update(doc(db, 'admins', targetAdminUid), {
          username: cleanNewUser,
          status,
          canManageBranding,
          ...limitsPayload,
          updatedAt: serverTimestamp(),
        });
      } else if (authUid && newPassword) {
        batch.set(doc(db, 'admins', authUid), {
          uid: authUid,
          email: cleanEmail,
          name: invite.name.slice(0, 100),
          role: 'vendor_admin',
          vendorId: invite.vendorId,
          username: cleanNewUser,
          inviteId: invite.id,
          status,
          canManageBranding: false,
          ...limitsPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Sync commission rate and optionally status on linked store
      if (linkedStore) {
        const storeUpdate: Record<string, unknown> = {
          commissionRate: limitsPayload.customCommissionRate,
          updatedAt: serverTimestamp(),
        };
        if (syncStoreStatus) {
          storeUpdate.status = status === 'active' ? 'active' : 'suspended';
        }
        batch.update(doc(db, 'stores', linkedStore.id), storeUpdate);
      }

      await batch.commit();

      // Update private manager message / displayed credentials on linked application if present
      if (linkedApplication && (cleanNewUser || newPassword || credentialNote.trim())) {
        try {
          await updateDoc(doc(db, 'vendorApplications', linkedApplication.id), {
            ...(cleanNewUser ? { assignedUsername: cleanNewUser } : {}),
            ...(newPassword ? { assignedPassword: newPassword } : {}),
            ...(credentialNote.trim() ? { managerMessage: credentialNote.trim().slice(0, 1000) } : {}),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // non-blocking update to application record
        }
      }

      onFeedback(
        authNote
          ? `محدودیت‌ها و نام کاربری «${invite.name}» ذخیره شد. ${authNote}`
          : `محدودیت‌ها، وضعیت و مشخصات ورود «${invite.name}» با موفقیت ذخیره شد.`,
        'success'
      );
      setNewPassword('');
      onSaved();
      onClose();
    } catch (err) {
      console.error('AdminVendorLimitsEditor save error:', err);
      onFeedback('ذخیره تنظیمات و محدودیت‌های فروشنده انجام نشد.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="bg-neutral-50/90 dark:bg-neutral-900/60 border-t border-neutral-200 dark:border-neutral-800 p-5 space-y-5 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-neutral-900 dark:text-white text-sm">
          <SlidersHorizontal className="w-4 h-4 text-[#C81E3A]" />
          <span>تنظیم دقیق مشخصات ورود، وضعیت و محدودیت‌های «{invite.storeName}»</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
          aria-label="بستن"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Section 1: Status & Credentials */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            وضعیت دسترسی فروشنده
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'active' | 'suspended')}
            className="w-full px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          >
            <option value="active">فعال (دسترسی کامل به پنل)</option>
            <option value="suspended">غیرفعال / تعلیق موقت</option>
          </select>
          <label className="flex items-center gap-2 text-[11px] text-neutral-500 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={syncStoreStatus}
              onChange={(e) => setSyncStoreStatus(e.target.checked)}
              className="accent-[#C81E3A]"
            />
            <span>اعمال وضعیت روی نمایش عمومی فروشگاه</span>
          </label>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            نام کاربری فروشگاه (قابل تغییر)
          </label>
          <input
            dir="ltr"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="store_username"
            className="w-full px-3 py-2 font-mono-tabular text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
          />
          <p className="text-[10px] text-neutral-500">۳ تا ۳۲ کاراکتر انگلیسی، عدد، - یا _</p>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            تعیین رمز عبور جدید / ارسال ریست رمز
          </label>
          <div className="flex gap-1.5">
            <input
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="حداقل ۸ کاراکتر"
              className="flex-1 px-3 py-2 font-mono-tabular text-left rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
            />
            <button
              type="button"
              onClick={() => setNewPassword(generatePassword(12))}
              title="تولید رمز تصادفی"
              className="px-2.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void onSendPasswordReset(invite.email)}
            className="inline-flex items-center gap-1 text-[10px] text-[#C81E3A] hover:underline cursor-pointer"
          >
            <KeyRound className="w-3 h-3" />
            ارسال لینک امن تغییر رمز به ایمیل ({invite.email})
          </button>
        </div>
      </div>

      {/* Section 2: Numeric Limits */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
          سقف‌ها و محدودیت‌های عددی فروشگاه
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">حداکثر محصول</label>
            <input
              type="number"
              min={0}
              max={5000}
              value={maxProducts}
              onChange={(e) => setMaxProducts(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">کالای ویژه</label>
            <input
              type="number"
              min={0}
              max={500}
              value={maxFeaturedProducts}
              onChange={(e) => setMaxFeaturedProducts(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">سقف تخفیف (٪)</label>
            <input
              type="number"
              min={0}
              max={90}
              value={maxDiscountPercent}
              onChange={(e) => setMaxDiscountPercent(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">سقف موجودی</label>
            <input
              type="number"
              min={0}
              max={1000000}
              value={maxStockPerProduct}
              onChange={(e) => setMaxStockPerProduct(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">سهمیه AI روزانه</label>
            <input
              type="number"
              min={0}
              max={500}
              value={maxDailyAiRequests}
              onChange={(e) => setMaxDailyAiRequests(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">تصویر هر کالا</label>
            <input
              type="number"
              min={1}
              max={4}
              value={maxImagesPerProduct}
              onChange={(e) => setMaxImagesPerProduct(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-1">کمیسیون (٪)</label>
            <input
              type="number"
              min={0}
              max={80}
              value={customCommissionRate}
              onChange={(e) => setCustomCommissionRate(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Section 3: Permission toggles */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#C81E3A]" />
          مجوزهای دقیق عملیات فروشنده
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'مدیریت محصولات', val: canManageProducts, set: setCanManageProducts },
            { label: 'مدیریت سفارش‌ها', val: canManageOrders, set: setCanManageOrders },
            { label: 'استفاده از هوش مصنوعی', val: canUseAi, set: setCanUseAi },
            { label: 'ویرایش قیمت کالاها', val: canEditPrices, set: setCanEditPrices },
            { label: 'حذف محصولات', val: canDeleteProducts, set: setCanDeleteProducts },
            { label: 'انتشار مستقیم (بدون تایید)', val: canPublishDirectly, set: setCanPublishDirectly },
            { label: 'مشاهده شماره مشتری', val: canViewCustomerPhone, set: setCanViewCustomerPhone },
            { label: 'دریافت خودکار از دیجیکالا', val: canImportFromDigikala, set: setCanImportFromDigikala },
            { label: 'مدیریت برندینگ فروشگاه', val: canManageBranding, set: setCanManageBranding },
          ].map((item) => (
            <label
              key={item.label}
              className="flex items-center gap-2 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                className="accent-[#C81E3A]"
              />
              <span className="text-[11px] text-neutral-800 dark:text-neutral-200">{item.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Credential Note / Manager Message */}
      <div>
        <label className="block text-[11px] text-neutral-500 mb-1">
          یادداشت / پیام مدیر درباره این حساب (در صورت وجود درخواست، در پیام مدیر صفحه /sell هم بروز می‌شود)
        </label>
        <input
          maxLength={300}
          value={credentialNote}
          onChange={(e) => setCredentialNote(e.target.value)}
          placeholder="مثال: حساب تا پایان جشنواره یلدا با سقف ۱۰۰ کالا فعال است."
          className="w-full px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer"
        >
          انصراف
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'در حال ذخیره...' : 'ذخیره محدودیت‌ها و دسترسی‌ها'}
        </button>
      </div>
    </form>
  );
}
