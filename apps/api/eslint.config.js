import { baseConfig } from '@zewarhub/config/eslint';

export default [
  ...baseConfig(import.meta.dirname),
  {
    rules: {
      // Nest modules are classes with only decorators.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
  {
    // Screening can inform people but never decide (plan section 6). It may not reach the status
    // workflow, the review services or anything else in the applications module.
    files: ['src/modules/screening/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/applications/**', '**/applications/*'],
              message: 'Screening must not import the applications module or the status workflow.',
            },
          ],
        },
      ],
    },
  },
];
