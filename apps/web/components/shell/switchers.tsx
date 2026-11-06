'use client';

import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { THEME_COOKIE, type Theme } from '@/lib/theme';

export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('common');
  const target = locale === 'ur' ? 'en' : 'ur';

  return (
    <Link
      href={pathname}
      locale={target}
      lang={target}
      hrefLang={target}
      aria-label={`${t('language')}: ${target === 'ur' ? 'اردو' : 'English'}`}
      className="control-text hover:bg-sunken inline-flex min-h-11 items-center rounded-[2px] px-3 no-underline"
    >
      {target === 'ur' ? 'اردو' : 'English'}
    </Link>
  );
}

const themeIcons: Record<Theme, LucideIcon> = { system: Monitor, light: Sun, dark: Moon };
const ONE_YEAR = 60 * 60 * 24 * 365;

function applyTheme(theme: Theme) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${String(ONE_YEAR)}; SameSite=Lax${secure}`;
  if (theme === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = theme;
}

export function ThemeSwitcher({ initial }: { initial: Theme }) {
  const t = useTranslations('common');
  const [theme, setTheme] = useState(initial);
  const labels: Record<Theme, string> = {
    system: t('themeSystem'),
    light: t('themeLight'),
    dark: t('themeDark'),
  };

  function choose(next: Theme) {
    setTheme(next);
    applyTheme(next);
  }

  return (
    <div role="radiogroup" aria-label={t('theme')} className="flex items-center">
      {(['system', 'light', 'dark'] as const).map((option) => {
        const Icon = themeIcons[option];
        return (
          <label
            key={option}
            title={labels[option]}
            className={cn(
              'relative flex size-11 cursor-pointer items-center justify-center rounded-[2px]',
              theme === option ? 'bg-sunken text-ink' : 'text-muted hover:text-ink',
            )}
          >
            <input
              type="radio"
              name="theme"
              aria-label={labels[option]}
              checked={theme === option}
              onChange={() => {
                choose(option);
              }}
              className="peer absolute inset-0 m-0 cursor-pointer opacity-0"
            />
            <Icon aria-hidden className="size-4.5" />
            <span
              aria-hidden
              className="peer-focus-visible:outline-focus pointer-events-none absolute inset-0 rounded-[2px] peer-focus-visible:outline-2"
            />
          </label>
        );
      })}
    </div>
  );
}
