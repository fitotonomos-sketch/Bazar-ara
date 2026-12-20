import { useEffect, useState } from 'react';
import { Bot, Maximize2, MessageSquare, X } from 'lucide-react';
import type { IntegrationConfig, Product, SiteSettings } from '../types';
import { AiAssistantPanel } from './AiAssistantPanel';

interface FloatingAiWidgetProps {
  products: Product[];
  siteSettings: SiteSettings;
  integrationConfig: IntegrationConfig;
  onExpandFullPage: () => void;
}

export function FloatingAiWidget({
  products,
  siteSettings,
  integrationConfig,
  onExpandFullPage,
}: FloatingAiWidgetProps) {
  const [open, setOpen] = useState(false);

  const aiEnabled =
    siteSettings.aiEnabled !== false && siteSettings.aiModesShoppingEnabled !== false;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!aiEnabled) return null;

  return (
    <>
      {/* Floating Chat Drawer */}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={siteSettings.aiTitle || 'دستیار خرید هوشمند'}
          className="fixed bottom-20 left-4 right-4 sm:right-auto sm:left-5 sm:w-[400px] h-[540px] max-h-[75vh] z-50 glass-surface border border-white/80 dark:border-neutral-700 rounded-3xl overflow-hidden shadow-2xl flex flex-col smooth-enter"
        >
          <div className="brand-btn px-4 py-3 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {siteSettings.aiTitle || 'دستیار خرید هوشمند'}
                </p>
                <p className="text-[10px] text-white/85 truncate">
                  مقایسه سریع و پیشنهاد خرید
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onExpandFullPage();
                }}
                title="باز کردن در صفحه کامل"
                aria-label="باز کردن در صفحه کامل"
                className="p-1.5 rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="بستن دستیار هوشمند"
                aria-label="بستن دستیار هوشمند"
                className="p-1.5 rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col bg-white/90 dark:bg-[#10141D]/95">
            <AiAssistantPanel
              compact
              products={products}
              siteSettings={siteSettings}
              integrationConfig={integrationConfig}
            />
          </div>
        </div>
      )}

      {/* Corner Floating Trigger Button */}
      <div className="fixed bottom-5 left-5 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? 'بستن دستیار هوشمند' : siteSettings.aiTitle || 'باز کردن دستیار خرید هوشمند'}
          className="group relative brand-btn h-13 w-13 rounded-full text-white shadow-xl flex items-center justify-center cursor-pointer ring-4 ring-white/75 dark:ring-neutral-900/80 transition-transform duration-200 hover:scale-105"
        >
          {open ? <X className="w-5 h-5" /> : <MessageSquare className="w-5 h-5" />}
          {!open && (
            <span
              className="pointer-events-none hidden sm:block absolute left-16 whitespace-nowrap rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[11px] font-semibold px-3 py-1.5 shadow-lg opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200"
            >
              {siteSettings.aiTitle || 'دستیار خرید هوشمند'}
            </span>
          )}
        </button>
      </div>
    </>
  );
}
