import { baseConfig } from '@zewarhub/config/eslint';

export default [
  ...baseConfig(import.meta.dirname),
  { ignores: ['playwright-report/**', 'test-results/**'] },
];
