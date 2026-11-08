'use client';

import { animate, useInView, useReducedMotion } from 'motion/react';
import { useLocale } from 'next-intl';
import { useEffect, useRef } from 'react';
import { formatMoney, formatNumber } from '@/lib/format';

/**
 * Moves each card's spotlight to follow the pointer. One listener serves the whole page, and work
 * is limited to one update per frame. Touch screens and reduced motion get no spotlight.
 */
export function CardSpotlight() {
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
      return;
    }
    let frame = 0;
    let last: PointerEvent | null = null;

    const update = () => {
      frame = 0;
      const event = last;
      if (!event || !(event.target instanceof Element)) return;
      const card = event.target.closest<HTMLElement>('.case-sheen');
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${String(event.clientX - box.left)}px`);
      card.style.setProperty('--my', `${String(event.clientY - box.top)}px`);
    };

    const onMove = (event: PointerEvent) => {
      last = event;
      if (!frame) frame = requestAnimationFrame(update);
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}

/**
 * Counts up to a figure the first time it scrolls into view. The server renders the final value,
 * so the number is right without JavaScript, and reduced motion shows it straight away.
 */
export function CountUp({ value, format }: { value: number; format: 'money' | 'number' }) {
  const locale = useLocale();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduced = useReducedMotion();
  const render = (current: number) =>
    format === 'money' ? formatMoney(current, locale) : formatNumber(current, locale);

  useEffect(() => {
    const element = ref.current;
    if (!element || !inView || reduced) return;
    const controls = animate(0, value, {
      duration: 1.1,
      ease: [0.22, 0.61, 0.21, 1],
      onUpdate: (current) => {
        element.textContent = render(Math.round(current));
      },
    });
    return () => {
      controls.stop();
    };
    // `render` depends only on `locale` and `format`, which are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduced, value, locale, format]);

  return <span ref={ref}>{render(value)}</span>;
}
