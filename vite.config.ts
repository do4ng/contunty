import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sendary } from 'sendary';

export default defineConfig({
  plugins: [
    react(),
    sendary({
      adapter: 'vercel',
    }),
  ],
});
