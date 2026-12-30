import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { API_ERROR_CODES, PASSWORD_MIN_LENGTH } from '@robotics-platform/shared';
import { LanguageSwitcher } from '../components/ui';
import {
  DEFAULT_LANGUAGE,
  I18N_NAMESPACES,
  LANGUAGE_STORAGE_KEY,
  getCurrentLanguage,
  getLanguageDirection,
  i18n,
  persistLanguage,
  readPersistedLanguage,
  resolveInitialLanguage,
  resources,
  setAppLanguage,
  syncUserPreferredLanguage,
} from '../i18n';

function collectLeafKeys(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') {
    return [prefix];
  }

  if (typeof value !== 'object' || value === null) {
    return [];
  }

  const keys: string[] = [];
  for (const [entryKey, entryValue] of Object.entries(value)) {
    const fullKey = prefix ? `${prefix}.${entryKey}` : entryKey;
    keys.push(...collectLeafKeys(entryValue, fullKey));
  }
  return keys.sort();
}

function getValueByPath(root: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, segment) => {
    if (typeof current === 'object' && current !== null && segment in current) {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, root);
}

describe('i18n foundation and RTL/LTR direction management', () => {
  it('maintains 100% recursive key parity across all namespaces for ar and en', () => {
    expect(I18N_NAMESPACES).toEqual([
      'common',
      'auth',
      'account',
      'navigation',
      'errors',
      'validation',
      'catalog',
      'lms',
      'commerce',
      'assessments',
      'adminOps',
    ]);

    for (const namespace of I18N_NAMESPACES) {
      const arResource = resources.ar[namespace];
      const enResource = resources.en[namespace];

      const arKeys = collectLeafKeys(arResource);
      const enKeys = collectLeafKeys(enResource);

      expect(arKeys.length).toBeGreaterThan(0);
      expect(arKeys).toEqual(enKeys);

      for (const key of arKeys) {
        const arValue = getValueByPath(arResource as unknown as Record<string, unknown>, key);
        const enValue = getValueByPath(enResource as unknown as Record<string, unknown>, key);
        expect(typeof arValue).toBe('string');
        expect(typeof enValue).toBe('string');
        expect((arValue as string).trim().length).toBeGreaterThan(0);
        expect((enValue as string).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('provides ar and en translations for every shared API_ERROR_CODES key', () => {
    const sharedCodes = Object.values(API_ERROR_CODES);

    for (const code of sharedCodes) {
      expect(resources.ar.errors.codes).toHaveProperty(code);
      expect(resources.en.errors.codes).toHaveProperty(code);
    }
  });

  it('defaults first-visit language to Arabic (ar) with RTL document attributes', () => {
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);

    expect(DEFAULT_LANGUAGE).toBe('ar');
    expect(resolveInitialLanguage()).toBe('ar');
    expect(getCurrentLanguage()).toBe('ar');
    expect(getLanguageDirection('ar')).toBe('rtl');
    expect(getLanguageDirection('en')).toBe('ltr');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('falls back safely to Arabic when persisted localStorage value is invalid', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');
    expect(readPersistedLanguage()).toBeNull();
    expect(resolveInitialLanguage()).toBe('ar');

    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    expect(readPersistedLanguage()).toBe('en');
    expect(resolveInitialLanguage()).toBe('en');
  });

  it('handles localStorage SecurityError safely during read and write', async () => {
    const securityError = new DOMException('Storage blocked', 'SecurityError');
    const getItemSpy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw securityError;
      });
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw securityError;
      });

    try {
      expect(readPersistedLanguage()).toBeNull();
      expect(resolveInitialLanguage()).toBe('ar');
      expect(() => persistLanguage('en')).not.toThrow();

      await expect(setAppLanguage('en')).resolves.toBe('en');
      expect(getCurrentLanguage()).toBe('en');
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    } finally {
      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });

  it('renders interpolated validation messages accurately in both Arabic and English', async () => {
    await setAppLanguage('ar', { persist: false });
    expect(
      i18n.t('validation:passwordMinLength', { min: PASSWORD_MIN_LENGTH }),
    ).toBe('يجب ألا تقل كلمة المرور عن 8 أحرف.');
    expect(i18n.t('validation:maxLength', { max: 120 })).toBe(
      'يجب ألا يتجاوز النص 120 حرفاً.',
    );

    await setAppLanguage('en', { persist: false });
    expect(
      i18n.t('validation:passwordMinLength', { min: PASSWORD_MIN_LENGTH }),
    ).toBe('Password must be at least 8 characters long.');
    expect(i18n.t('validation:maxLength', { max: 120 })).toBe(
      'Must not exceed 120 characters.',
    );
  });

  it('switches language via LanguageSwitcher with lang attributes, localized labels, <html lang dir>, and rp_ui_lang persistence', async () => {
    const user = userEvent.setup();

    render(
      <I18nextProvider i18n={i18n}>
        <LanguageSwitcher />
      </I18nextProvider>,
    );

    const arButton = screen.getByRole('button', { name: 'التبديل إلى العربية' });
    const enButton = screen.getByRole('button', { name: 'Switch to English' });

    expect(arButton).toHaveAttribute('lang', 'ar');
    expect(enButton).toHaveAttribute('lang', 'en');
    expect(arButton).toHaveAttribute('aria-pressed', 'true');
    expect(enButton).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');

    await user.click(enButton);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    });
    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(arButton).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');

    await user.click(arButton);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('ar');
      expect(document.documentElement.dir).toBe('rtl');
    });
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('ar');
  });

  it('supports syncing authenticated user preferredLanguage via syncUserPreferredLanguage()', async () => {
    await setAppLanguage('ar', { persist: false });
    expect(getCurrentLanguage()).toBe('ar');

    await syncUserPreferredLanguage('en');
    expect(getCurrentLanguage()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');

    // Ignores null/undefined without resetting the active language.
    await syncUserPreferredLanguage(null);
    await syncUserPreferredLanguage(undefined);
    expect(getCurrentLanguage()).toBe('en');
  });
});
