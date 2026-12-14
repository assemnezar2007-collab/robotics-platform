import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  setAppLanguage,
} from '../i18n';

afterEach(async () => {
  if (typeof document !== 'undefined') {
    cleanup();
  }
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    await setAppLanguage(DEFAULT_LANGUAGE, { persist: false });
  }
});
