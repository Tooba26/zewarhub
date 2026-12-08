import { baseConfig } from '@zewarhub/config/eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';

// Physical sides break right-to-left layouts. Use `ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`,
// `border-s`, `rounded-s` and `text-start` instead.
const PHYSICAL_CLASS =
  '(^|[\\s:])-?(m[lr]-|p[lr]-|left-|right-|border-[lr](-|\\s|$)|rounded-[lr](-|\\s|$)|rounded-[tb][lr](-|\\s|$)|text-(left|right)(\\s|$)|float-(left|right)(\\s|$)|scroll-[mp][lr]-)';
const message =
  'Use logical classes (ms-, pe-, start-, text-start...) so that the layout mirrors in Urdu.';

/** Exported so a unit test can prove the rule catches what it should, without a full lint run. */
export const rtlClassRule = [
  'error',
  { selector: `Literal[value=/${PHYSICAL_CLASS}/]`, message },
  { selector: `TemplateElement[value.raw=/${PHYSICAL_CLASS}/]`, message },
];

const config = [
  // The face model's runtime, copied from its package on every build. Not ours to lint.
  { ignores: ['public/mediapipe/**'] },
  ...baseConfig(import.meta.dirname),
  ...nextVitals,
  {
    files: ['**/*.tsx'],
    rules: {
      'no-restricted-syntax': rtlClassRule,
    },
  },
];

export default config;
