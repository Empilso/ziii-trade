import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(() => {
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
      proxy: {
        '/api/bingx': {
          target: 'https://open-api.bingx.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/bingx/, ''),
          secure: true
        }
      }
    },
    plugins: [
      react(),
      tailwindcss()
    ],

    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
