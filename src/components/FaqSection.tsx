import { useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { MARKETPLACE_FAQS } from '../data/faq';

interface FaqSectionProps {
  siteName: string;
}

export function FaqSection({ siteName }: FaqSectionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="max-w-7xl mx-auto px-4 md:px-6 pb-16"
    >
      <div className="glass-surface border border-white/70 dark:border-neutral-800/80 rounded-3xl p-6 md:p-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-7">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#C81E3A] mb-1.5">
              <HelpCircle className="w-4 h-4" />
              <span>راهنمای خریداران و فروشندگان</span>
            </div>
            <h2 id="faq-heading" className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-white">
              سوالات متداول درباره {siteName}
            </h2>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md leading-6">
            پاسخ روشن به پرسش‌های پرتکرار درباره اصالت کالا، روش‌های پرداخت، ارسال و همکاری فروشندگان.
          </p>
        </div>

        <div className="divide-y divide-neutral-200/80 dark:divide-neutral-800">
          {MARKETPLACE_FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.question} className="py-3.5 first:pt-0 last:pb-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-right py-1.5 cursor-pointer group"
                >
                  <span className="text-sm font-semibold text-neutral-900 dark:text-white group-hover:text-[#C81E3A] transition-colors">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-neutral-500 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-[#C81E3A]' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="text-xs md:text-sm text-neutral-600 dark:text-neutral-300 leading-7 pt-2 pb-1 pl-8">
                    {item.answer}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
