import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'ur'],
  defaultLocale: 'en',
  localePrefix: 'always',
});

export type Locale = (typeof routing.locales)[number];

export function directionOf(locale: string): 'ltr' | 'rtl' {
  return locale === 'ur' ? 'rtl' : 'ltr';
}
