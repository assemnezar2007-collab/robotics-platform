import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const DEFAULT_API_PROXY_TARGET = 'http://127.0.0.1:4000';
const CONFIG_DIR = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, CONFIG_DIR, 'VITE_');
  const explicitApiBaseUrl = env.VITE_API_BASE_URL?.trim();

  return {
    plugins: [react(), tailwindcss()],
    ...(command === 'serve'
      ? {
          resolve: {
            conditions: ['@robotics-platform/source'],
          },
          optimizeDeps: {
            exclude: ['@robotics-platform/shared'],
          },
        }
      : {}),
    build: {
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (
              id.includes('react-router') ||
              id.includes('react-dom') ||
              /[\\/]react[\\/]/.test(id)
            ) {
              return 'vendor-react';
            }
            if (id.includes('@tanstack/react-query')) {
              return 'vendor-query';
            }
            if (id.includes('i18next')) {
              return 'vendor-i18n';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('zod')) {
              return 'vendor-zod';
            }
            return 'vendor-misc';
          },
        },
      },
    },
    server: {
      port: 5173,
      ...(explicitApiBaseUrl
        ? {}
        : {
            proxy: {
              '/api': {
                target: DEFAULT_API_PROXY_TARGET,
                changeOrigin: false,
              },
            },
          }),
    },
  };
});
