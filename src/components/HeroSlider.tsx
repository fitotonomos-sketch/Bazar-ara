import { useEffect, useRef, useState } from 'react';
import { Bot, ChevronLeft, ChevronRight, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import { DEFAULT_SITE_SETTINGS, SITE_IMAGES } from '../data/showcase';
import { formatNumberFa, formatToman } from '../lib/format';
import type { SiteSettings } from '../types';
import { SafeImage } from './SafeImage';

interface HeroSliderProps {
  siteSettings: SiteSettings;
  storesCount: number;
  productsCount: number;
  onOpenAi: () => void;
  onOpenStores: () => void;
}

interface SlideItem {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  ctaText: string;
  image: string;
  action: 'catalog' | 'stores' | 'ai';
}

export function HeroSlider({
  siteSettings,
  storesCount,
  productsCount,
  onOpenAi,
  onOpenStores,
}: HeroSliderProps) {
  const aiAllowed =
    siteSettings.aiEnabled !== false && siteSettings.aiModesShoppingEnabled !== false;

  const slides: SlideItem[] = [
    {
      id: 'main',
      label: 'ویژه بازارآرا',
      title: siteSettings.heroTitle || DEFAULT_SITE_SETTINGS.heroTitle || '',
      subtitle: siteSettings.heroSubtitle || DEFAULT_SITE_SETTINGS.heroSubtitle || '',
      ctaText: siteSettings.heroCtaText || 'مشاهده محصولات',
      image: siteSettings.heroBannerUrl || SITE_IMAGES.hero,
      action: 'catalog',
    },
    {
      id: 'audio',
      label: 'منتخب فروشگاه‌ها',
      title: 'تخفیف‌های منتخب دیجیتال، صوتی و گجت‌ها',
      subtitle:
        'مقایسه مستقیم قیمت و موجودی از بین فروشگاه‌های معتبر تاییدشده با گارانتی اصالت و ارسال سریع سراسری.',
      ctaText: 'مشاهده فروشگاه‌ها',
      image: siteSettings.secondaryBannerUrl || SITE_IMAGES.headphones,
      action: 'stores',
    },
    {
      id: 'tech',
      label: 'خرید هوشمند',
      title: 'انتخاب دقیق‌تر با کمک دستیار خرید هوشمند',
      subtitle:
        'کافیست بودجه و نیاز خود را بنویسید تا بهترین لپ‌تاپ، گوشی یا اسپرسوساز را بین کالاهای موجود به شما معرفی کند.',
      ctaText: aiAllowed ? siteSettings.aiTitle || 'مشاوره هوشمند' : 'بررسی کاتالوگ',
      image: SITE_IMAGES.laptop,
      action: aiAllowed ? 'ai' : 'catalog',
    },
  ];

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [mounted, setMounted] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setMounted(true));
    const preloadTimer = window.setTimeout(() => {
      for (const slide of slides) {
        if (slide.image) {
          const img = new window.Image();
          img.referrerPolicy = 'no-referrer';
          img.src = /^\/images\/[^?]+\.jpe?g$/i.test(slide.image)
            ? slide.image.replace(/\.jpe?g$/i, '.webp')
            : slide.image;
        }
      }
    }, 600);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(preloadTimer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteSettings.heroBannerUrl, siteSettings.secondaryBannerUrl]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, index]);

  const active = slides[index];

  const handleCta = () => {
    if (active.action === 'ai') {
      onOpenAi();
    } else if (active.action === 'stores') {
      onOpenStores();
    } else {
      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handlePrev = () => setIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const handleNext = () => setIndex((prev) => (prev + 1) % slides.length);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    setPaused(true);
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const endX = e.changedTouches[0]?.clientX ?? null;
    if (touchStartX.current !== null && endX !== null) {
      const delta = endX - touchStartX.current;
      if (Math.abs(delta) > 45) {
        // In RTL, swiping right advances to next
        if (delta > 0) handleNext();
        else handlePrev();
      }
    }
    touchStartX.current = null;
    setPaused(false);
  };

  return (
    <section
      aria-label="بنرهای ویژه"
      className="max-w-7xl mx-auto px-4 md:px-6 pt-6 pb-6 space-y-4"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div
        className="glass-surface relative grid grid-cols-1 lg:grid-cols-12 items-stretch border border-white/70 dark:border-neutral-800/80 rounded-3xl overflow-hidden"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* Subtle ambient animated glow behind text side */}
        <div
          aria-hidden="true"
          className="hero-aura pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-45"
          style={{
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--brand-primary) 32%, transparent) 0%, transparent 70%)',
          }}
        />
        <div
          aria-hidden="true"
          className="hero-aura pointer-events-none absolute -bottom-24 right-1/3 w-64 h-64 rounded-full blur-3xl opacity-35"
          style={{
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--brand-secondary) 28%, transparent) 0%, transparent 70%)',
          }}
        />

        {/* Text side with locked dimensions so CLS stays 0.000 across font swaps & slide changes */}
        <div
          className={`relative z-10 lg:col-span-5 p-6 sm:p-8 lg:p-10 h-[440px] sm:h-[380px] lg:h-[456px] flex flex-col justify-between gap-4 overflow-hidden ${
            mounted && index > 0 ? 'hero-slide-enter' : ''
          }`}
        >
          <div className="space-y-3.5">
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 h-5 leading-5 truncate">
              {active.label} · {formatNumberFa(storesCount)} فروشگاه فعال
            </p>

            <h1 className="text-[1.6rem] sm:text-3xl lg:text-[2.2rem] font-bold text-neutral-900 dark:text-white leading-[1.32] line-clamp-3 lg:line-clamp-2 text-balance">
              {active.title}
            </h1>

            <p className="text-sm md:text-[15px] text-neutral-600 dark:text-neutral-300 leading-7 lg:leading-8 line-clamp-4 lg:line-clamp-3">
              {active.subtitle}
            </p>
          </div>

          <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleCta}
              className="brand-btn px-6 py-3 rounded-xl text-white text-sm font-semibold whitespace-nowrap cursor-pointer shadow-lg shadow-[#C81E3A]/20"
            >
              {active.ctaText}
            </button>
            {aiAllowed && active.action !== 'ai' && (
              <button
                type="button"
                onClick={onOpenAi}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-neutral-300/80 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 text-sm font-medium hover:border-[#C81E3A] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Bot className="w-4 h-4 text-[#C81E3A]" />
                {siteSettings.aiTitle || 'مشاوره خرید هوشمند'}
              </button>
            )}
          </div>

          {/* Slide controls with accessible touch targets and animated progress bar */}
          <div className="flex items-center justify-between pt-3">
            <div className="flex items-center gap-1" role="tablist" aria-label="اسلایدهای بنر">
              {slides.map((s, i) => {
                const isActive = i === index;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`اسلاید ${formatNumberFa(i + 1)}: ${s.label}`}
                    onClick={() => setIndex(i)}
                    className="min-w-[32px] min-h-[32px] px-1 flex items-center justify-center rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C81E3A]"
                  >
                    <span
                      className={`relative block h-2 rounded-full overflow-hidden transition-all duration-300 ${
                        isActive
                          ? 'w-10 bg-neutral-300/80 dark:bg-neutral-700/80'
                          : 'w-2.5 bg-neutral-300 dark:bg-neutral-700 hover:bg-neutral-400'
                      }`}
                    >
                      {isActive && (
                        <span
                          key={`prog-${index}-${paused ? 'p' : 'r'}`}
                          className={`block h-full w-full rounded-full ${
                            paused ? '' : 'hero-progress-bar'
                          }`}
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                className="w-10 h-10 rounded-full border border-neutral-200 dark:border-neutral-700 bg-white/80 dark:bg-neutral-900/80 flex items-center justify-center hover:border-[#C81E3A] hover:scale-105 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C81E3A]"
                aria-label="اسلاید قبلی"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="w-10 h-10 rounded-full border border-neutral-200 dark:border-neutral-700 bg-white/80 dark:bg-neutral-900/80 flex items-center justify-center hover:border-[#C81E3A] hover:scale-105 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C81E3A]"
                aria-label="اسلاید بعدی"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
        </div>

        {/* Media side with explicit responsive height matching text column exactly (0.000 CLS) */}
        <div className="lg:col-span-7 relative h-[260px] sm:h-[340px] lg:h-[456px] bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
          <div key={`img-${active.id}`} className={`w-full h-full ${mounted && index > 0 ? 'hero-slide-enter' : ''}`}>
            <div className={`w-full h-full ${mounted && !paused ? 'hero-ken-burns' : ''}`}>
              <SafeImage
                src={active.image}
                alt={active.title || siteSettings.siteName}
                priority={true}
                width={1200}
                height={675}
                sizes="(max-width: 1024px) 100vw, 58vw"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-white/25 dark:from-black/25 to-transparent hidden lg:block" />
        </div>
      </div>

      {/* Balanced 4-column Highlights Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            icon: ShieldCheck,
            title: 'تضمین اصالت کالا',
            desc: 'فروشگاه‌های بررسی‌شده و آماده اینماد',
            tint: 'text-emerald-600 dark:text-emerald-400',
            bg: 'bg-emerald-500/10',
          },
          {
            icon: Truck,
            title: 'ارسال سریع سراسری',
            desc: `رایگان بالای ${formatToman(siteSettings.freeShippingThreshold ?? 1500000)}`,
            tint: 'text-blue-600 dark:text-blue-400',
            bg: 'bg-blue-500/10',
          },
          {
            icon: Sparkles,
            title: `${formatNumberFa(productsCount)} کالای منتخب`,
            desc: 'مقایسه شفاف قیمت فروشندگان',
            tint: 'text-amber-600 dark:text-amber-400',
            bg: 'bg-amber-500/10',
          },
          {
            icon: Bot,
            title: 'انتخاب هوشمند',
            desc: 'پیشنهاد خرید بر اساس بودجه شما',
            tint: 'text-[#C81E3A]',
            bg: 'bg-[#C81E3A]/10',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="glass-surface card-interactive border border-white/60 dark:border-neutral-800/80 rounded-2xl px-4 py-3.5 flex items-center gap-3"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.bg}`}>
                <Icon className={`w-5 h-5 ${item.tint}`} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                  {item.title}
                </p>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5 tabular-nums">
                  {item.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
