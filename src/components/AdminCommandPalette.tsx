import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, LayoutGrid, Package, Search, Store as StoreIcon, X } from 'lucide-react';
import type { Product, Store } from '../types';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  tab: string;
  query?: string;
}

interface AdminCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: { id: string; label: string }[];
  stores: Store[];
  products: Product[];
  onNavigate: (tab: string, search?: string) => void;
}

export function AdminCommandPalette({
  open,
  onClose,
  navItems,
  stores,
  products,
  onNavigate,
}: AdminCommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const items = useMemo<CommandItem[]>(() => {
    const tabEntries: CommandItem[] = navItems.map((n) => ({
      id: `tab-${n.id}`,
      group: 'بخش‌های پنل',
      label: n.label,
      tab: n.id,
    }));
    const storeEntries: CommandItem[] = stores.slice(0, 12).map((s) => ({
      id: `store-${s.id}`,
      group: 'فروشگاه‌ها',
      label: s.name,
      sublabel: s.category,
      tab: 'stores',
    }));
    const productEntries: CommandItem[] = products.slice(0, 20).map((p) => ({
      id: `prod-${p.id}`,
      group: 'محصولات',
      label: p.title,
      sublabel: p.storeName,
      tab: 'products',
      query: p.title,
    }));
    return [...tabEntries, ...storeEntries, ...productEntries];
  }, [navItems, stores, products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          (i.sublabel || '').toLowerCase().includes(q) ||
          i.group.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-start justify-center p-4 pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="جستجوی سریع پنل مدیریت"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#12161F] border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="پرش سریع به بخش، فروشگاه یا محصول..."
            className="flex-1 bg-transparent text-sm outline-none text-neutral-900 dark:text-white"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-500">نتیجه‌ای پیدا نشد.</p>
          ) : (
            filtered.map((item) => {
              const Icon =
                item.group === 'فروشگاه‌ها'
                  ? StoreIcon
                  : item.group === 'محصولات'
                  ? Package
                  : LayoutGrid;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.tab, item.query);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-right transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-[#C81E3A] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-neutral-500 truncate">
                        {item.group}
                        {item.sublabel ? ` · ${item.sublabel}` : ''}
                      </p>
                    </div>
                  </div>
                  <ChevronLeft className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
