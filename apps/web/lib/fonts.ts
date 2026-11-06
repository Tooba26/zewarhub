import localFont from 'next/font/local';

// Fonts are bundled and served from this origin. Builds need no network access to a font service,
// and the content security policy can stay at `font-src 'self'`.

export const cormorant = localFont({
  src: '../node_modules/@fontsource-variable/cormorant/files/cormorant-latin-wght-normal.woff2',
  weight: '300 700',
  variable: '--font-cormorant',
  display: 'swap',
  fallback: ['Georgia', 'serif'],
});

export const instrumentSans = localFont({
  src: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
  weight: '400 700',
  variable: '--font-instrument',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
});

// English pages never use the two Urdu fonts, so browsers only download them on Urdu pages.
export const nastaliq = localFont({
  src: '../node_modules/@fontsource-variable/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-wght-normal.woff2',
  weight: '400 700',
  variable: '--font-nastaliq',
  display: 'swap',
  preload: false,
});

export const naskh = localFont({
  src: '../node_modules/@fontsource-variable/noto-naskh-arabic/files/noto-naskh-arabic-arabic-wght-normal.woff2',
  weight: '400 700',
  variable: '--font-naskh',
  display: 'swap',
  preload: false,
});

export const fontVariables = [cormorant, instrumentSans, nastaliq, naskh]
  .map((font) => font.variable)
  .join(' ');
