/**
 * Vite for the desktop UI (T3-01): React, the worker as an ES module, a fixed port for Tauri's
 * dev server, and Vitest (jsdom) for the UI tests (Node's own Web Storage off in the test processes). `pnpm tauri ios dev` on an iPhone sets
 * `TAURI_DEV_HOST` (the Mac's address on the local network): the dev server then listens there
 * and hot reload uses port 1421 (T8-01; development only, the built app has no server).
 * @see docs/07_tech_architecture.md §3.3, docs/ios.md
 */
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    ...(host ? { hmr: { protocol: 'ws', host, port: 1421 } } : {}),
    watch: { ignored: ['**/src-tauri/**'] },
  },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Node 25 turns its own Web Storage on: without a `--localstorage-file` it puts a localStorage
    // with no methods on the global, over jsdom's, and every test that uses it fails. The test
    // processes (the forks pool, Vitest's default) start with it off; Node 22–24 accept the flag too.
    poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
  },
});
