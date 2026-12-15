import { defineConfig, loadEnv } from 'vite'
import tsconfigPaths from 'vite-tsconfig-paths'
import path from 'node:path'

// Sends real notifications built by the app's own code to the admin, to preview them.
//   npx vitest run --config scripts/notification-preview/vitest.config.ts <spec>
export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths({ root: path.resolve(__dirname, '../..') })],
  // '@' spelled out too: vite-tsconfig-paths stopped resolving it for this config.
  resolve: { alias: { 'server-only': path.resolve(__dirname, '../stripe-test-mode/empty.ts'), '@': path.resolve(__dirname, '../..') } },
  test: {
    root: path.resolve(__dirname, '../..'),
    include: ['scripts/notification-preview/**/*.preview.ts'],
    environment: 'node',
    env: loadEnv(mode, path.resolve(__dirname, '../..'), ''),
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
}))
