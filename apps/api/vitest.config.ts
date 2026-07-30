import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'test/**/*e2e-spec.ts'],
    exclude: ['dist/**', 'node_modules/**'],
  },
});
