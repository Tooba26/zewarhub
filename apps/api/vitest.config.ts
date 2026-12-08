import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// esbuild cannot emit decorator metadata, which Nest's dependency injection relies on.
const decorators = swc.vite({
  module: { type: 'es6' },
  jsc: {
    target: 'es2023',
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
  },
});

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [decorators],
        // Image tests are slow on a small build machine.
        test: { name: 'unit', include: ['src/**/*.spec.ts'], testTimeout: 30_000 },
      },
      {
        plugins: [decorators],
        test: {
          name: 'integration',
          include: ['test/**/*.int.spec.ts'],
          globalSetup: ['test/global-setup.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          fileParallelism: false,
        },
      },
      {
        plugins: [decorators],
        test: {
          name: 'clamav',
          include: ['test/**/*.clamav.spec.ts'],
          testTimeout: 120_000,
          hookTimeout: 600_000,
        },
      },
    ],
  },
});
