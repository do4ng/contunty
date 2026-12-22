import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sendary } from 'sendary';

export default defineConfig({
  ssr: {
    noExternal: ['sendary'],
  },
  plugins: [
    react(),
    sendary({
      adapter: 'vercel',
      preload: 'idle',
      ssrCache: {
        clientNavigation: 'skip',
      },
      serverHeaders: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    }),
  ],
});
