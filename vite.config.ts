import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // The platform sends no CORS headers, so the browser must reach it on this origin.
  const target = env.AIDLC_PLATFORM_TARGET;
  const proxy = target ? { '/invocations': { target, changeOrigin: true } } : undefined;
  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['src/test/setup.ts'],
      testTimeout: 20_000,
      restoreMocks: true,
    },
  };
});
