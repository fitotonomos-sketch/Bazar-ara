import { useState } from 'react';
import { MapPin, PackageCheck } from 'lucide-react';
import type { Order } from '../types';
import { formatNumberFa, formatToman, ORDER_STATUS_LABELS } from '../lib/format';
import { SafeImage } from './SafeImage';

interface CustomerOrdersViewProps {
  orders: Order[];
  onOrderUpdated: (orderId: string, status: Order['status']) => void;
}

export function CustomerOrdersView({ orders, onOrderUpdated }: CustomerOrdersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const handleCancel = async (order: Order) => {
    setBusyId(order.id);
    setFeedback('');
    try {
      const [fb, fs] = await Promise.all([
        import('../lib/firebase'),
        import('firebase/firestore'),
      ]);
      await fs.updateDoc(fs.doc(fb.db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: fs.serverTimestamp(),
      });
      onOrderUpdated(order.id, 'cancelled');
      setFeedback(`سفارش با کد پیگیری ${order.trackingCode} لغو شد.`);
    } catch (err) {
      try {
        const fb = await import('../lib/firebase');
        fb.handleFirestoreError(err, fb.OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        setFeedback('لغو سفارش انجام نشد.');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="max-w-5xl mx-auto px-4 md:px-6 py-10 space-y-6 smooth-enter">
      <div className="flex items-center gap-2.5">
        <PackageCheck className="w-6 h-6 text-[#C81E3A]" />
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">سفارش‌های من</h1>
      </div>

      {feedback && (
        <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-2xl px-4 py-3 text-xs font-medium text-neutral-800 dark:text-neutral-200">
          {feedback}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-12 text-center">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            هنوز سفارشی در حساب شما ثبت نشده است.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const st = ORDER_STATUS_LABELS[order.status] || ORDER_STATUS_LABELS.pending;
            return (
              <div
                key={order.id}
                className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-5 md:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-neutral-200/70 dark:border-neutral-800/80">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
                    <span>
                      کد پیگیری:{' '}
                      <strong className="font-mono-tabular text-neutral-900 dark:text-white">
                        {order.trackingCode}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${st.color}`}>{st.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {order.paymentMethod === 'cod' ? 'پرداخت در محل' : 'درگاه پرداخت'}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-sm font-bold text-neutral-900 dark:text-white tabular-nums">
                      {formatToman(order.totalAmount)}
                    </span>
                    {order.status === 'pending' && (
                      <button
                        disabled={busyId === order.id}
                        onClick={() => void handleCancel(order)}
                        className="text-xs text-rose-600 hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {busyId === order.id ? 'در حال لغو...' : 'لغو سفارش'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {order.items.map((item, i) => (
                    <div key={`${item.productId}-${i}`} className="flex items-center gap-3">
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.title}
                        className="w-12 h-12 rounded-xl object-cover bg-neutral-100 dark:bg-neutral-900 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-neutral-800 dark:text-neutral-200 truncate">
                          {item.title}
                        </p>
                        {(item.selectedColor || item.selectedSize) && (
                          <p className="text-[10px] text-neutral-500 mt-0.5">
                            {[
                              item.selectedColor ? `رنگ: ${item.selectedColor}` : '',
                              item.selectedSize ? `سایز: ${item.selectedSize}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <p className="text-neutral-500 mt-0.5 tabular-nums">
                          {item.storeName} · {formatNumberFa(item.quantity)} عدد · {formatToman(item.price * item.quantity)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {order.shippingAddress && (
                  <p className="flex items-center gap-1.5 text-[11px] text-neutral-500 pt-2 border-t border-neutral-100 dark:border-neutral-800/70">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      گیرنده: {order.customerName} — {order.shippingAddress}
                    </span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
