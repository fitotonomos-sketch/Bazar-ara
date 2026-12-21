import { useEffect, useRef, useState } from 'react';

export function useRevealOnScroll<T extends HTMLElement>(options?: {
  rootMargin?: string;
  threshold?: number;
}) {
  const ref = useRef<T | null>(null);
  const [isVisible, setIsVisible] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return !('IntersectionObserver' in window);
  });

  useEffect(() => {
    if (isVisible) return;
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        rootMargin: options?.rootMargin ?? '80px 0px',
        threshold: options?.threshold ?? 0.08,
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [isVisible, options?.rootMargin, options?.threshold]);

  return { ref, isVisible };
}
