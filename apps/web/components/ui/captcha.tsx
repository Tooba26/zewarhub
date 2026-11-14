'use client';

import { useLocale } from 'next-intl';
import { useEffect, useRef } from 'react';

/** The development stand-in for a CAPTCHA. The API refuses it in production. */
export const MOCK_TOKEN = 'mock-pass';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => string;
    };
  }
}

/** Cloudflare Turnstile, loaded only when a site key is configured. */
export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string;
  onToken: (token: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const locale = useLocale();
  useEffect(() => {
    const render = () => {
      if (box.current && window.turnstile && !box.current.hasChildNodes()) {
        window.turnstile.render(box.current, {
          sitekey: siteKey,
          language: locale,
          callback: onToken,
        });
      }
    };
    if (window.turnstile) {
      render();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    script.async = true;
    script.addEventListener('load', render);
    document.head.append(script);
  }, [siteKey, locale, onToken]);
  return <div ref={box} />;
}
