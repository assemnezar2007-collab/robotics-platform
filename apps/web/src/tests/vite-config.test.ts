// @vitest-environment node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../vite.config';

const WEB_DIR = fileURLToPath(new URL('../..', import.meta.url));
const REPO_ROOT_DIR = path.resolve(WEB_DIR, '../..');

function resolveSyncViteConfig() {
  const resolved =
    typeof viteConfig === 'function'
      ? viteConfig({ command: 'serve', mode: 'development' })
      : viteConfig;

  if (resolved instanceof Promise) {
    throw new Error('Expected synchronous Vite config');
  }

  return resolved;
}

describe('Vite development API proxy configuration', () => {
  it('enables /api proxy to http://127.0.0.1:4000 when VITE_API_BASE_URL is unset', () => {
    const previousValue = process.env.VITE_API_BASE_URL;
    delete process.env.VITE_API_BASE_URL;

    try {
      const resolved = resolveSyncViteConfig();

      expect(resolved.server?.port).toBe(5173);
      expect(resolved.server?.proxy).toEqual({
        '/api': {
          target: 'http://127.0.0.1:4000',
          changeOrigin: false,
        },
      });
    } finally {
      if (previousValue === undefined) {
        delete process.env.VITE_API_BASE_URL;
      } else {
        process.env.VITE_API_BASE_URL = previousValue;
      }
    }
  });

  it('enables /api proxy when VITE_API_BASE_URL is whitespace-only', () => {
    const previousValue = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = '   \t  ';

    try {
      const resolved = resolveSyncViteConfig();

      expect(resolved.server?.proxy).toEqual({
        '/api': {
          target: 'http://127.0.0.1:4000',
          changeOrigin: false,
        },
      });
    } finally {
      if (previousValue === undefined) {
        delete process.env.VITE_API_BASE_URL;
      } else {
        process.env.VITE_API_BASE_URL = previousValue;
      }
    }
  });

  it('omits the /api proxy when VITE_API_BASE_URL is explicitly configured', () => {
    const previousValue = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = 'https://api.robotics-platform.example';

    try {
      const resolved = resolveSyncViteConfig();

      expect(resolved.server?.proxy).toBeUndefined();
    } finally {
      if (previousValue === undefined) {
        delete process.env.VITE_API_BASE_URL;
      } else {
        process.env.VITE_API_BASE_URL = previousValue;
      }
    }
  });

  it('resolves Vite config consistently even when process.cwd() differs from apps/web', () => {
    const previousCwd = process.cwd();
    const previousValue = process.env.VITE_API_BASE_URL;
    delete process.env.VITE_API_BASE_URL;

    try {
      process.chdir(REPO_ROOT_DIR);
      expect(path.resolve(process.cwd())).toBe(REPO_ROOT_DIR);

      const resolved = resolveSyncViteConfig();
      expect(resolved.server?.port).toBe(5173);
      expect(resolved.server?.proxy).toEqual({
        '/api': {
          target: 'http://127.0.0.1:4000',
          changeOrigin: false,
        },
      });
    } finally {
      process.chdir(previousCwd);
      if (previousValue === undefined) {
        delete process.env.VITE_API_BASE_URL;
      } else {
        process.env.VITE_API_BASE_URL = previousValue;
      }
    }
  });
});
