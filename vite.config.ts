import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  publicDir: 'assets',
  server: { port: 5196, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8196' } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.{ts,mjs}'], environment: 'node' }
});
