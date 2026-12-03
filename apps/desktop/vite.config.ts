/**
 * Vite for the desktop UI (T3-01): React, the worker as an ES module, a fixed port for Tauri's
 * dev server, and Vitest (jsdom) for the UI tests.
 * @see docs/07_tech_architecture.md §3.3
 */
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
});
