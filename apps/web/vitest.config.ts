import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['lib/**/*.spec.ts'], testTimeout: 60_000 } });
