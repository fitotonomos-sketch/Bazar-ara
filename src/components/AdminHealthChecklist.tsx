import { AlertTriangle, CheckCircle2, ChevronLeft, Download, ShieldCheck } from 'lucide-react';
import { formatNumberFa, resolveCategories } from '../lib/format';
import type { Order, Product, Settlement, SiteSettings, Store, VendorApplication } from '../types';
import { exportFullBackupJson, exportProductsCsv } from '../lib/exportUtils';

interface AdminHealthChecklistProps {
  siteSettings: SiteSettings;
  stores: Store[];
  products: Product[];
  orders: Order[];
  settlements: Settlement[];
  applications: VendorApplication[];
  onJump: (tab: string) => void;
}

export function AdminHealthChecklist({
  siteSettings,
  stores,
  products,
  orders,
  settlements,
  applications,
  onJump,
}: AdminHealthChecklistProps) {
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= 3).length;
  const outOfStockCount = products.filter((p) => p.stock <= 0).length;
  const draftCount = products.filter((p) => p.status === 'draft').length;
  const pendingApps = applications.filter((a) => a.status === 'pending').length;
  const activeSections = (siteSettings.customSections || []).filter((s) => s.active).length;
  const categoriesCount = resolveCategories(siteSettings).length;
  const hasOgImage = Boolean(siteSettings.ogImageUrl?.trim());
  const hasEnamad = Boolean(siteSettings.enamadVerifyUrl?.trim());

  const checks = [
    {
      label: 'تصویر پیش‌نمایش لینک سایت (OG)',
      ok: hasOgImage,
      detail: hasOgImage
        ? 'تنظیم شده و آماده اشتراک در تلگرام، واتساپ و گوگل'
        : 'تصویر اختصاصی انتخاب نشده (از پیش‌فرض استفاده می‌شود)',
      tab: 'branding',
    },
    {
      label: 'بخش‌های ویژه صفحه اصلی',
      ok: activeSections > 0,
      detail:
        activeSections > 0
          ? `${formatNumberFa(activeSections)} بخش ویژه فعال در صفحه اصلی`
          : 'هیچ بخش ویژه (مثل فروش عید یا منطقه آزاد) فعال نیست',
      tab: 'sections',
    },
    {
      label: 'دسته‌بندی‌های فروشگاه',
      ok: categoriesCount > 0,
      detail: `${formatNumberFa(categoriesCount)} دسته‌بندی فعال در کاتالوگ`,
      tab: 'categories',
    },
    {
      label: 'درخواست‌های فروشگاه جدید',
      ok: pendingApps === 0,
      detail:
        pendingApps === 0
          ? 'همه درخواست‌ها بررسی شده‌اند'
          : `${formatNumberFa(pendingApps)} درخواست منتظر تایید مدیر`,
      tab: 'applications',
    },
    {
      label: 'موجودی انبار محصولات',
      ok: lowStockCount === 0 && outOfStockCount === 0,
      detail:
        lowStockCount === 0 && outOfStockCount === 0
          ? 'موجودی تمام محصولات در وضعیت مناسب است'
          : `${formatNumberFa(lowStockCount)} کم‌موجود · ${formatNumberFa(outOfStockCount)} ناموجود · ${formatNumberFa(draftCount)} پیش‌نویس`,
      tab: 'products',
    },
    {
      label: 'لینک رسمی استعلام اینماد',
      ok: hasEnamad,
      detail: hasEnamad
        ? 'لینک استعلام اینماد متصل است'
        : 'آماده ثبت لینک رسمی اینماد پس از دریافت',
      tab: 'branding',
    },
  ];

  const passedCount = checks.filter((c) => c.ok).length;

  return (
    <div className="bg-white dark:bg-[#12151B] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2 text-neutral-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-[#C8A24A]" />
            چک‌لیست سلامت و آمادگی سایت
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
            {formatNumberFa(passedCount)} از {formatNumberFa(checks.length)} مورد در وضعیت ایده‌آل است
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportProductsCsv(products)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C81E3A] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            خروجی اکسل محصولات
          </button>
          <button
            type="button"
            onClick={() =>
              exportFullBackupJson({
                siteSettings,
                stores,
                products,
                orders,
                settlements,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            پشتیبان کامل JSON
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {checks.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onJump(c.tab)}
            className="group text-right border border-neutral-200 dark:border-neutral-800 hover:border-[#C81E3A]/50 rounded-xl p-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer bg-neutral-50/50 dark:bg-neutral-900/40"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {c.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                  {c.label}
                </p>
                <p className="text-[11px] text-neutral-500 truncate mt-0.5">{c.detail}</p>
              </div>
            </div>
            <ChevronLeft className="w-4 h-4 text-neutral-400 group-hover:text-[#C81E3A] shrink-0 transition-transform group-hover:-translate-x-0.5" />
          </button>
        ))}
      </div>
    </div>
  );
}
