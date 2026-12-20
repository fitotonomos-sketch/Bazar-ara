import { useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, AlertTriangle, Package, ShoppingBag, Store as StoreIcon, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Order, Product, Store } from '../types';
import { formatNumberFa, formatToman } from '../lib/format';

type Period = '7' | '30' | '90' | 'all';

function timestampOf(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    const candidate = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof candidate.toMillis === 'function') {
      try { return candidate.toMillis(); } catch { return 0; }
    }
    if (typeof candidate.seconds === 'number') return candidate.seconds * 1000;
    if (typeof candidate._seconds === 'number') return candidate._seconds * 1000;
  }
  return 0;
}

interface AdminPerformancePanelProps {
  stores: Store[];
  products: Product[];
  orders: Order[];
}

export function AdminPerformancePanel({ stores, products, orders }: AdminPerformancePanelProps) {
  const [period, setPeriod] = useState<Period>('30');
  const rows = useMemo(() => {
    const cutoff = period === 'all' ? 0 : Date.now() - Number(period) * 86400000;
    return orders.filter((order) => {
      if (order.status === 'cancelled') return false;
      const created = timestampOf(order.createdAt);
      return cutoff === 0 || (created > 0 && created >= cutoff);
    });
  }, [orders, period]);

  const metrics = useMemo(() => {
    const storeRows = stores.map((store) => {
      const relevant = rows.filter((order) => order.storeIds?.includes(store.id));
      let revenue = 0;
      let units = 0;
      for (const order of relevant) {
        for (const item of order.items || []) {
          if (item.storeId !== store.id) continue;
          revenue += Math.max(0, Number(item.price) || 0) * Math.max(0, Number(item.quantity) || 0);
          units += Math.max(0, Number(item.quantity) || 0);
        }
      }
      const lowStock = products.filter((product) => product.storeId === store.id && product.stock <= 5).length;
      return {
        id: store.id,
        name: store.name,
        revenue,
        units,
        orders: relevant.length,
        average: relevant.length ? Math.round(revenue / relevant.length) : 0,
        lowStock,
        products: products.filter((product) => product.storeId === store.id).length,
      };
    }).sort((a, b) => b.revenue - a.revenue);
    const revenue = storeRows.reduce((sum, row) => sum + row.revenue, 0);
    const orderCount = rows.length;
    const units = storeRows.reduce((sum, row) => sum + row.units, 0);
    const activeStores = storeRows.filter((row) => row.orders > 0).length;
    const totalUnits = storeRows.reduce((sum, row) => sum + row.lowStock, 0);
    return { storeRows, revenue, orderCount, units, activeStores, lowStock: totalUnits };
  }, [stores, products, rows]);

  const chartData = metrics.storeRows.slice(0, 8).map((row) => ({
    name: row.name.length > 16 ? `${row.name.slice(0, 15)}…` : row.name,
    فروش: Math.round((row.revenue / 1000000) * 10) / 10,
  }));

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#12151B] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-neutral-900 dark:text-white">
            <Activity className="h-4 w-4 text-[#C81E3A]" /> تحلیل فروش و عملکرد فروشندگان
          </h3>
          <p className="mt-1 text-xs text-neutral-500">محاسبه بر اساس اقلام سفارش‌های ثبت‌شده و غیرلغوشده؛ بدون تخمین بازدید یا نرخ تبدیل.</p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-900">
          {([{ id: '7', label: '۷ روز' }, { id: '30', label: '۳۰ روز' }, { id: '90', label: '۹۰ روز' }, { id: 'all', label: 'همه' }] as const).map((item) => (
            <button key={item.id} type="button" onClick={() => setPeriod(item.id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${period === item.id ? 'bg-white text-neutral-900 shadow-sm dark:bg-neutral-800 dark:text-white' : 'text-neutral-500'}`}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Metric icon={Wallet} title="فروش سهم فروشندگان" value={formatToman(metrics.revenue)} />
        <Metric icon={ShoppingBag} title="سفارش‌های غیرلغوشده" value={formatNumberFa(metrics.orderCount)} />
        <Metric icon={Package} title="تعداد کالای فروخته‌شده" value={formatNumberFa(metrics.units)} />
        <Metric icon={StoreIcon} title="فروشندگان دارای سفارش" value={`${formatNumberFa(metrics.activeStores)} از ${formatNumberFa(stores.length)}`} />
        <Metric icon={AlertTriangle} title="محصولات با موجودی ۵ یا کمتر" value={formatNumberFa(metrics.lowStock)} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <div className="min-w-0 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800 xl:col-span-2">
          <p className="mb-2 text-xs font-bold text-neutral-800 dark:text-neutral-200">فروش فروشندگان برحسب میلیون تومان</p>
          {chartData.length ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 0, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(value) => [`${formatNumberFa(Number(value))} میلیون تومان`, 'فروش']} />
                  <Bar dataKey="فروش" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="py-12 text-center text-xs text-neutral-500">هنوز دادهٔ فروش برای نمایش نمودار وجود ندارد.</p>}
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800 xl:col-span-3">
          <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-3 dark:border-neutral-800">
            <p className="text-xs font-bold text-neutral-800 dark:text-neutral-200">رتبه‌بندی فروشندگان</p>
            <span className="text-[10px] text-neutral-500">بر پایه مبلغ اقلام سفارش</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-right text-xs">
              <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-900/70">
                <tr><th className="px-3 py-2.5">فروشگاه</th><th className="px-3 py-2.5">فروش</th><th className="px-3 py-2.5">سفارش</th><th className="px-3 py-2.5">تعداد کالا</th><th className="px-3 py-2.5">موجودی کم</th></tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {metrics.storeRows.map((row, index) => (
                  <tr key={row.id}>
                    <td className="px-3 py-3"><span className="mr-1 text-neutral-400">{formatNumberFa(index + 1)}.</span><strong className="text-neutral-800 dark:text-neutral-200">{row.name}</strong></td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold tabular-nums">{formatToman(row.revenue)}</td>
                    <td className="px-3 py-3 tabular-nums">{formatNumberFa(row.orders)}</td>
                    <td className="px-3 py-3 tabular-nums">{formatNumberFa(row.units)}</td>
                    <td className={`px-3 py-3 tabular-nums ${row.lowStock ? 'font-semibold text-amber-600' : 'text-neutral-500'}`}>{formatNumberFa(row.lowStock)}</td>
                  </tr>
                ))}
                {!metrics.storeRows.length && <tr><td colSpan={5} className="py-8 text-center text-neutral-500">فروشگاهی ثبت نشده است.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-neutral-100 px-3 py-2.5 text-[10px] text-neutral-500 dark:border-neutral-800">
            <span className="inline-flex items-center gap-1"><ArrowUpRight className="h-3 w-3 text-emerald-600" /> فروش تجمیعی اقلام</span>
            <span className="inline-flex items-center gap-1"><ArrowDownRight className="h-3 w-3 text-amber-600" /> کالاهای با موجودی ۵ یا کمتر</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Metric({ icon: Icon, title, value }: { icon: typeof Wallet; title: string; value: string }) {
  return <div className="min-w-0 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800"><div className="mb-2 flex items-center gap-2 text-neutral-500"><Icon className="h-4 w-4 shrink-0" /><span className="truncate text-[11px]">{title}</span></div><p className="break-words text-base font-bold leading-6 text-neutral-900 dark:text-white sm:text-lg">{value}</p></div>;
}
