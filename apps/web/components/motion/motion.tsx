'use client';

import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { domAnimation, LazyMotion, m, MotionConfig } from 'motion/react';
import { useLocale } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { directionOf } from '@/i18n/routing';

const EASE = [0.22, 0.61, 0.21, 1] as const;

/** `reducedMotion="user"` turns off transform animations when the device asks for less motion. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/**
 * Fades content in as it scrolls into view. `from="start"` slides from the side where reading
 * begins, which mirrors in Urdu. Use it below the fold only: the hero uses CSS so that the largest
 * content on the page never waits for JavaScript.
 */
export function Reveal({
  children,
  index = 0,
  from = 'below',
  className,
}: {
  children: ReactNode;
  index?: number;
  from?: 'below' | 'start';
  className?: string;
}) {
  const locale = useLocale();
  const startSide = directionOf(locale) === 'rtl' ? 32 : -32;
  const hidden = from === 'below' ? { opacity: 0, y: 20 } : { opacity: 0, x: startSide };
  return (
    <m.div
      data-reveal
      className={className}
      initial={hidden}
      whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.7, ease: EASE, delay: index * 0.09 }}
    >
      {children}
    </m.div>
  );
}

// The first page arrives fully painted by the server. Only later navigations animate, so the first
// paint is never held back by a transition.
let hasMounted = false;

export function PageTransition({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const [animateIn] = useState(() => hasMounted);
  useEffect(() => {
    hasMounted = true;
  }, []);
  const offset = directionOf(locale) === 'rtl' ? -12 : 12;
  return (
    <m.div
      className="flex flex-1 flex-col"
      initial={animateIn ? { opacity: 0, x: offset } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      {children}
    </m.div>
  );
}

/** Smooth scrolling for public pages only. Dashboards keep native scrolling. */
export function SmoothScroll() {
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lenis: Lenis | null = null;

    const apply = () => {
      if (query.matches) {
        lenis?.destroy();
        lenis = null;
      } else {
        lenis ??= new Lenis({ autoRaf: true, anchors: true, lerp: 0.12 });
      }
    };

    apply();
    query.addEventListener('change', apply);
    return () => {
      query.removeEventListener('change', apply);
      lenis?.destroy();
    };
  }, []);

  return null;
}
