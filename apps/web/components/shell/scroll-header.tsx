'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

function subscribe(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true });
  return () => {
    window.removeEventListener('scroll', onChange);
  };
}

/** Marks the header once the page has scrolled, which turns it transparent in the stylesheet. */
export function ScrollHeader({ className, children }: { className?: string; children: ReactNode }) {
  const scrolled = useSyncExternalStore(
    subscribe,
    () => window.scrollY > 12,
    () => false,
  );
  return (
    <header data-scrolled={scrolled ? '' : undefined} className={cn('site-header', className)}>
      {children}
    </header>
  );
}
