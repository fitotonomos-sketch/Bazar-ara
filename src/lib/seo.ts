import type { AppView, Product, SeoMetaEntry, SiteSettings, Store } from '../types';
import { MARKETPLACE_FAQS } from '../data/faq';
import { isSafeHttpUrl, isSafeImageUrl, resolveCategoryNames } from './format';
import { getProductPricing } from './promotions';

export interface SeoRouteContext {
  view?: AppView;
  selectedCategory?: string;
  selectedProduct?: Product | null;
  stores?: Store[];
}

const SECTION_FALLBACKS: Record<string, SeoMetaEntry> = {
  stores: {
    title: 'فروشگاه‌های معتبر و تاییدشده',
    description: 'فهرست کامل فروشگاه‌های تاییدشده و غرفه‌های تخصصی با امکان مقایسه امتیاز، تنوع کالا و ارسال سریع.',
    keywords: 'فروشگاه های معتبر، غرفه آنلاین، خرید مستقیم از فروشنده',
  },
  sell: {
    title: 'فروشنده شوید — ثبت نام فروشگاه جدید',
    description: 'فروشگاه آنلاین خود را در بازارآرا راه‌اندازی کنید، محصولات را با کمک هوش مصنوعی مدیریت نمایید و فروش خود را چند برابر کنید.',
    keywords: 'ثبت نام فروشنده، ایجاد فروشگاه اینترنتی، فروشندگی آنلاین',
  },
  ai: {
    title: 'دستیار خرید هوشمند',
    description: 'مشاوره رایگان و هوشمند برای انتخاب بهترین کالا بر اساس بودجه، کاربری و مقایسه موجودی فروشگاه‌ها.',
    keywords: 'دستیار خرید هوشمند، مقایسه کالا، مشاوره خرید آنلاین',
  },
  orders: {
    title: 'پیگیری سفارش‌ها',
    description: 'مشاهده وضعیت سفارش‌های ثبت‌شده، کد پیگیری و اطلاعات ارسال مرسوله‌ها.',
    keywords: 'پیگیری سفارش، وضعیت ارسال، سفارش های من',
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function toAbsoluteUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || !isSafeImageUrl(rawUrl)) return undefined;
  if (rawUrl.startsWith('/')) {
    return `${window.location.origin}${rawUrl}`;
  }
  return rawUrl;
}

function buildCanonicalUrl(baseCanonical: string, route: SeoRouteContext): string {
  const origin = baseCanonical.replace(/\/$/, '').split('?')[0];
  if (route.selectedProduct) {
    return `${origin}/?product=${encodeURIComponent(route.selectedProduct.id)}`;
  }
  if (route.view === 'stores') return `${origin}/stores`;
  if (route.view === 'sell') return `${origin}/sell`;
  if (route.view === 'ai') return `${origin}/ai`;
  if (route.view === 'orders') return `${origin}/orders`;
  if (route.selectedCategory && route.selectedCategory !== 'همه') {
    return `${origin}/?category=${encodeURIComponent(route.selectedCategory)}`;
  }
  return `${origin}/`;
}

function getAvailabilityUrl(product: Product): string {
  if (product.availabilityLabel === 'out_of_stock' || product.stock <= 0) {
    return 'https://schema.org/OutOfStock';
  }
  if (product.availabilityLabel === 'preorder' || product.availabilityLabel === 'coming_soon') {
    return 'https://schema.org/PreOrder';
  }
  return 'https://schema.org/InStock';
}

export function applyDynamicSeo(
  settings: SiteSettings,
  products: Product[] = [],
  route: SeoRouteContext = {}
) {
  const siteName = settings.siteName || 'بازارآرا';
  const baseTitle =
    settings.seoTitle || `${siteName} — ${settings.siteTagline || 'بازار چندفروشندگی آنلاین'}`;
  const baseDescription = settings.seoDescription || settings.heroSubtitle || '';
  const baseKeywords = settings.seoKeywords || '';
  const originBase = (settings.canonicalUrl || window.location.origin).replace(/\/$/, '');

  const path = window.location.pathname.toLowerCase();
  const isPrivatePortal =
    path.startsWith('/sistanwolf') ||
    path.startsWith('/frooshandeghan') ||
    route.view === 'admin' ||
    route.view === 'vendor';

  let title = baseTitle;
  let description = baseDescription;
  let keywords = baseKeywords;
  let ogTitle = settings.ogTitle || title;
  let ogDesc = settings.ogDescription || description;
  let ogImage = toAbsoluteUrl(settings.ogImageUrl || '/og-preview.jpg');
  let ogType = 'website';

  const activeCategory =
    route.selectedCategory && route.selectedCategory !== 'همه' ? route.selectedCategory : '';

  if (isPrivatePortal) {
    title =
      path.startsWith('/sistanwolf') || route.view === 'admin'
        ? `پنل مدیریت اصلی | ${siteName}`
        : `پنل مدیران فروشگاه‌ها | ${siteName}`;
    description = `بخش خصوصی مدیریت ${siteName}`;
    ogTitle = title;
    ogDesc = description;
  } else if (route.selectedProduct) {
    const p = route.selectedProduct;
    title = p.seoTitle?.trim() || `${p.title} | قیمت و خرید در ${siteName}`;
    description =
      p.seoDescription?.trim() ||
      p.description.slice(0, 155) ||
      baseDescription;
    keywords =
      p.seoKeywords?.trim() ||
      [p.title, p.brand, p.category, p.storeName, siteName].filter(Boolean).join('، ');
    ogTitle = title;
    ogDesc = description;
    ogImage = toAbsoluteUrl(p.imageUrl || p.galleryUrls?.[0] || settings.ogImageUrl);
    ogType = 'product';
  } else if (route.view && route.view !== 'home' && route.view !== 'admin' && route.view !== 'vendor') {
    const sectionKey = route.view;
    const custom = settings.sectionSeo?.[sectionKey];
    const fallback = SECTION_FALLBACKS[sectionKey];
    const resolvedTitle =
      custom?.title?.trim() || (fallback?.title ? `${fallback.title} | ${siteName}` : '');
    title = resolvedTitle || baseTitle;
    description = custom?.description?.trim() || fallback?.description || baseDescription;
    keywords = custom?.keywords?.trim() || fallback?.keywords || baseKeywords;
    ogTitle = custom?.ogTitle?.trim() || title;
    ogDesc = custom?.ogDescription?.trim() || description;
  } else if (activeCategory) {
    const catSeo = settings.categorySeo?.[activeCategory];
    title = catSeo?.title?.trim() || `خرید ${activeCategory} با بهترین قیمت | ${siteName}`;
    description =
      catSeo?.description?.trim() ||
      `مقایسه قیمت، مشخصات و خرید انواع ${activeCategory} از فروشگاه‌های معتبر ${siteName} با تضمین اصالت کالا و ارسال سریع.`;
    keywords =
      catSeo?.keywords?.trim() ||
      `خرید ${activeCategory}، قیمت ${activeCategory}، بهترین ${activeCategory}، ${siteName}`;
    ogTitle = catSeo?.ogTitle?.trim() || title;
    ogDesc = catSeo?.ogDescription?.trim() || description;
  }

  const canonical = isPrivatePortal
    ? `${window.location.origin}${window.location.pathname}`
    : buildCanonicalUrl(originBase, route);

  document.title = title;
  upsertMeta('name', 'description', description);
  if (settings.googleSiteVerification?.trim()) {
    upsertMeta('name', 'google-site-verification', settings.googleSiteVerification.trim());
  }
  if (keywords) {
    upsertMeta('name', 'keywords', keywords);
  }
  upsertMeta('property', 'og:type', ogType);
  upsertMeta('property', 'og:locale', 'fa_IR');
  upsertMeta('property', 'og:site_name', siteName);
  upsertMeta('property', 'og:title', ogTitle);
  upsertMeta('property', 'og:description', ogDesc);
  upsertMeta('property', 'og:url', canonical);
  upsertMeta('name', 'twitter:title', ogTitle);
  upsertMeta('name', 'twitter:description', ogDesc);

  if (ogImage) {
    upsertMeta('property', 'og:image', ogImage);
    upsertMeta('property', 'og:image:secure_url', ogImage);
    upsertMeta('property', 'og:image:alt', ogTitle);
    upsertMeta('property', 'og:image:width', '1200');
    upsertMeta('property', 'og:image:height', '630');
    upsertMeta('name', 'twitter:image', ogImage);
    upsertMeta('name', 'twitter:image:alt', ogTitle);
  }

  // Canonical link
  let canonicalEl = document.querySelector('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement('link');
    canonicalEl.setAttribute('rel', 'canonical');
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.setAttribute('href', canonical);

  // Dynamic favicon & Apple touch icon
  if (settings.faviconUrl && isSafeImageUrl(settings.faviconUrl)) {
    const faviconEl = document.getElementById('dynamic-favicon') as HTMLLinkElement | null;
    if (faviconEl) {
      faviconEl.href = settings.faviconUrl;
    }
    const appleIconEl = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
    if (appleIconEl) {
      appleIconEl.href = settings.faviconUrl;
    }
  }

  // Brand theme CSS variables
  if (settings.primaryColor && /^#[0-9a-fA-F]{6}$/.test(settings.primaryColor)) {
    const hex = settings.primaryColor.slice(1);
    const r = Math.max(0, Math.round(parseInt(hex.slice(0, 2), 16) * 0.82));
    const g = Math.max(0, Math.round(parseInt(hex.slice(2, 4), 16) * 0.82));
    const b = Math.max(0, Math.round(parseInt(hex.slice(4, 6), 16) * 0.82));
    const hoverHex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    document.documentElement.style.setProperty('--brand-primary', settings.primaryColor);
    document.documentElement.style.setProperty('--brand-primary-hover', hoverHex);
    upsertMeta('name', 'theme-color', settings.primaryColor);
  }
  if (settings.secondaryColor && /^#[0-9a-fA-F]{6}$/.test(settings.secondaryColor)) {
    document.documentElement.style.setProperty('--brand-secondary', settings.secondaryColor);
  }
  const colorScheme =
    settings.forceTheme === true || settings.darkModeAllowed === false
      ? settings.defaultTheme === 'dark'
        ? 'dark'
        : settings.defaultTheme === 'system'
        ? 'light dark'
        : 'light'
      : 'light dark';
  upsertMeta('name', 'color-scheme', colorScheme);
  document.documentElement.classList.toggle('no-glass', settings.glassEffectEnabled === false);

  // Prevent search engines from indexing private admin/vendor portal paths
  upsertMeta(
    'name',
    'robots',
    isPrivatePortal || route.view === 'orders'
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large'
  );

  // Schema.org JSON-LD @graph (safe textContent assignment)
  const jsonLdEl = document.getElementById('dynamic-jsonld');
  if (jsonLdEl && !isPrivatePortal) {
    const graph: Record<string, unknown>[] = [
      {
        '@type': 'Organization',
        '@id': `${originBase}/#organization`,
        name: siteName,
        url: `${originBase}/`,
        logo: toAbsoluteUrl(settings.logoUrl || settings.faviconUrl || '/icon.svg'),
        image: toAbsoluteUrl(settings.ogImageUrl || '/og-preview.jpg'),
        description: baseDescription,
        areaServed: 'IR',
        knowsAbout: resolveCategoryNames(settings),
        sameAs: [settings.socialTelegram, settings.socialInstagram].filter((u) => isSafeHttpUrl(u)),
        contactPoint: settings.contactPhone
          ? {
              '@type': 'ContactPoint',
              telephone: settings.contactPhone,
              contactType: 'customer service',
              availableLanguage: ['fa', 'en'],
            }
          : undefined,
      },
      {
        '@type': 'WebSite',
        '@id': `${originBase}/#website`,
        name: siteName,
        url: `${originBase}/`,
        inLanguage: 'fa-IR',
        description: baseDescription,
        publisher: { '@id': `${originBase}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${originBase}/?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ];

    const breadcrumbItems: Record<string, unknown>[] = [
      {
        '@type': 'ListItem',
        position: 1,
        name: siteName,
        item: `${originBase}/`,
      },
    ];

    if (route.selectedProduct) {
      const p = route.selectedProduct;
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: p.category,
        item: `${originBase}/?category=${encodeURIComponent(p.category)}`,
      });
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 3,
        name: p.title,
        item: `${originBase}/?product=${encodeURIComponent(p.id)}`,
      });

      const productImages = [p.imageUrl, ...(p.galleryUrls || [])]
        .map((img) => toAbsoluteUrl(img))
        .filter(Boolean);

      const pricing = getProductPricing(p, settings.campaigns || []);
      const offerPrice = pricing.finalPrice;
      const freeShipThreshold = settings.freeShippingThreshold ?? 1500000;
      const isFreeShipping = offerPrice >= freeShipThreshold;

      graph.push({
        '@type': 'Product',
        name: p.title,
        image: productImages.length ? productImages : undefined,
        description: p.seoDescription || p.description.slice(0, 300),
        sku: p.id,
        category: p.category,
        brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
        color: p.colors && p.colors.length > 0 ? p.colors.map((c) => c.name).join('، ') : undefined,
        additionalProperty:
          p.specs && p.specs.length > 0
            ? p.specs.slice(0, 12).map((s) => ({
                '@type': 'PropertyValue',
                name: s.title,
                value: s.value,
              }))
            : undefined,
        offers: {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'IRR',
          price: offerPrice * 10,
          priceValidUntil: pricing.campaign?.endsAt ? pricing.campaign.endsAt.slice(0, 10) : undefined,
          itemCondition: 'https://schema.org/NewCondition',
          availability: getAvailabilityUrl(p),
          seller: { '@type': 'Organization', name: p.storeName },
          hasMerchantReturnPolicy: {
            '@type': 'MerchantReturnPolicy',
            applicableCountry: 'IR',
            returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
            merchantReturnDays: 7,
          },
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingRate: {
              '@type': 'MonetaryAmount',
              value: isFreeShipping ? 0 : 750000,
              currency: 'IRR',
            },
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'IR',
            },
            deliveryTime: {
              '@type': 'ShippingDeliveryTime',
              handlingTime: {
                '@type': 'QuantitativeValue',
                minValue: 0,
                maxValue: 1,
                unitCode: 'DAY',
              },
              transitTime: {
                '@type': 'QuantitativeValue',
                minValue: 1,
                maxValue: 3,
                unitCode: 'DAY',
              },
            },
          },
        },
      });
    } else if (activeCategory) {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: activeCategory,
        item: canonical,
      });

      const catProducts = products.filter((p) => p.category === activeCategory).slice(0, 12);
      graph.push({
        '@type': 'CollectionPage',
        name: title,
        description,
        url: canonical,
        inLanguage: 'fa-IR',
        isPartOf: { '@id': `${originBase}/#website` },
        mainEntity: catProducts.length
          ? {
              '@type': 'ItemList',
              numberOfItems: catProducts.length,
              itemListElement: catProducts.map((p, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                name: p.title,
                url: `${originBase}/?product=${encodeURIComponent(p.id)}`,
              })),
            }
          : undefined,
      });
    } else if (route.view && route.view !== 'home') {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: title,
        item: canonical,
      });
      const storesList = route.view === 'stores' && route.stores ? route.stores : [];
      graph.push({
        '@type': 'CollectionPage',
        name: title,
        description,
        url: canonical,
        inLanguage: 'fa-IR',
        isPartOf: { '@id': `${originBase}/#website` },
        mainEntity:
          storesList.length > 0
            ? {
                '@type': 'ItemList',
                numberOfItems: storesList.length,
                itemListElement: storesList.map((s, idx) => ({
                  '@type': 'ListItem',
                  position: idx + 1,
                  item: {
                    '@type': 'OnlineStore',
                    name: s.name,
                    description: s.description,
                    address: s.city
                      ? { '@type': 'PostalAddress', addressLocality: s.city, addressCountry: 'IR' }
                      : undefined,
                  },
                })),
              }
            : undefined,
      });
    } else if (products.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: `محصولات منتخب ${siteName}`,
        itemListElement: products.slice(0, 10).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          item: {
            '@type': 'Product',
            name: p.title,
            url: `${originBase}/?product=${encodeURIComponent(p.id)}`,
            description: p.seoDescription || p.description.slice(0, 160),
            brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
            offers: {
              '@type': 'Offer',
              price: getProductPricing(p, settings.campaigns || []).finalPrice * 10,
              priceCurrency: 'IRR',
              availability: getAvailabilityUrl(p),
              seller: { '@type': 'Organization', name: p.storeName },
            },
          },
        })),
      });
    }

    // Matching FAQPage structured data for visible home FAQ accordion (improves AI Search & rich snippets)
    if (!route.selectedProduct && !activeCategory && (!route.view || route.view === 'home')) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: MARKETPLACE_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      });
    }

    if (breadcrumbItems.length > 1) {
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      });
    }

    jsonLdEl.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': graph,
    });
  }
}
