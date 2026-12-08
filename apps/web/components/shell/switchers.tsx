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
      className="hl control-text inline-flex min-h-11 items-center px-3"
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

/**
 * One button that flips between light and dark, for the public header. Which icon shows is decided
 * in the stylesheet, so it is right before any script runs, also when the device chooses.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations('common');

  function toggle() {
    const chosen = document.documentElement.dataset['theme'];
    const dark = chosen
      ? chosen === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(dark ? 'light' : 'dark');
  }

  return (
    <button
      type="button"
      aria-label={t('themeToggle')}
      title={t('themeToggle')}
      onClick={toggle}
      className={className}
    >
      <Moon aria-hidden className="theme-moon size-4.5" />
      <Sun aria-hidden className="theme-sun size-4.5" />
    </button>
  );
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
              'hl flex size-11 cursor-pointer items-center justify-center',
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
              className="peer-focus-visible:outline-focus pointer-events-none absolute inset-0 rounded-lg peer-focus-visible:outline-2"
            />
          </label>
        );
      })}
    </div>
  );
}
