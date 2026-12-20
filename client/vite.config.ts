import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '');
  const target = env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000';

  return {
    plugins: [react(), tailwindcss()],
    server: {
      // Opens as localhost and as 127.0.0.1. Those have separate cookies, so one browser can
      // be signed in as two people.
      host: '127.0.0.1',
      port: 5173,
      // The server's CORS allow-list names this port, so fail instead of picking another.
      strictPort: true,
      proxy: {
        '/api': { target },
        '/socket.io': { target, ws: true },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.{ts,tsx}'],
      setupFiles: ['tests/setup.ts'],
    },
  };
});
