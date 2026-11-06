import { baseConfig } from '@zewarhub/config/eslint';

export default [
  ...baseConfig(import.meta.dirname),
  {
    rules: {
      // Nest modules are classes with only decorators.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
];
