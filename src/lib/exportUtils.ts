import type { Order, Product, Settlement, SiteSettings, Store } from '../types';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.includes(',') || str.includes('"') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  // Include UTF-8 BOM so Persian text opens cleanly in Microsoft Excel
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  triggerDownload(filename, `\uFEFF${lines.join('\r\n')}`, 'text/csv;charset=utf-8;');
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportProductsCsv(products: Product[]) {
  downloadCsv(
    `bazarara-products-${todayStamp()}.csv`,
    ['شناسه', 'نام محصول', 'فروشگاه', 'دسته‌بندی', 'برند', 'قیمت (تومان)', 'قیمت قبل تخفیف', 'موجودی', 'وضعیت', 'منتخب', 'امتیاز'],
    products.map((p) => [
      p.id,
      p.title,
      p.storeName,
      p.category,
      p.brand || '',
      p.price,
      p.compareAtPrice || '',
      p.stock,
      p.status === 'published' ? 'منتشر شده' : 'پیش‌نویس',
      p.featured ? 'بله' : 'خیر',
      p.rating,
    ])
  );
}

export function exportStoresCsv(stores: Store[]) {
  downloadCsv(
    `bazarara-stores-${todayStamp()}.csv`,
    ['شناسه', 'نام فروشگاه', 'دسته‌بندی', 'شهر', 'ایمیل', 'کمیسیون (%)', 'فروش', 'امتیاز', 'وضعیت'],
    stores.map((s) => [
      s.id,
      s.name,
      s.category,
      s.city || '',
      s.ownerEmail || '',
      s.commissionRate,
      s.salesCount,
      s.rating,
      s.status,
    ])
  );
}

export function exportOrdersCsv(orders: Order[]) {
  downloadCsv(
    `bazarara-orders-${todayStamp()}.csv`,
    ['کد پیگیری', 'خریدار', 'شماره تماس', 'آدرس', 'مبلغ کل (تومان)', 'روش پرداخت', 'وضعیت پرداخت', 'وضعیت سفارش'],
    orders.map((o) => [
      o.trackingCode,
      o.customerName,
      o.customerPhone,
      o.shippingAddress,
      o.totalAmount,
      o.paymentMethod === 'cod' ? 'پرداخت در محل' : 'درگاه بانکی',
      o.paymentStatus,
      o.status,
    ])
  );
}

export function exportSettlementsCsv(settlements: Settlement[]) {
  downloadCsv(
    `bazarara-settlements-${todayStamp()}.csv`,
    ['شناسه', 'فروشگاه', 'مبلغ (تومان)', 'کد پیگیری بانکی', 'وضعیت', 'یادداشت'],
    settlements.map((s) => [
      s.id,
      s.storeName,
      s.amount,
      s.referenceCode || '',
      s.status === 'paid' ? 'تسویه‌شده' : 'در انتظار',
      s.note || '',
    ])
  );
}

export function exportFullBackupJson(payload: {
  siteSettings: SiteSettings;
  stores: Store[];
  products: Product[];
  orders: Order[];
  settlements: Settlement[];
}) {
  const backup = {
    exportedAt: new Date().toISOString(),
    app: 'bazarara',
    version: 2,
    ...payload,
  };
  triggerDownload(
    `bazarara-backup-${todayStamp()}.json`,
    JSON.stringify(backup, null, 2),
    'application/json;charset=utf-8;'
  );
}
