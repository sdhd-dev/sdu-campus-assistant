import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('../', import.meta.url)), 'SDU_DEV_');
  const target = process.env.SDU_DEV_API_TARGET || env.SDU_DEV_API_TARGET || 'http://127.0.0.1:8000';
  const url = new URL(target);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SDU_DEV_API_TARGET must be an HTTP origin without credentials, path or query.');
  }
  return {
    plugins: [react()],
    test: { exclude: ['e2e/**', 'e2e-live/**', 'e2e-public/**', '.local/**', 'node_modules/**'] },
    server: {
      host: '127.0.0.1', port: 5173, strictPort: true,
      proxy: {
        '/api': { target, changeOrigin: true },
        '/admin': { target, changeOrigin: true },
        '/static': { target, changeOrigin: true },
      },
    },
  };
});
