import i18next, { type i18n as I18nInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import {
  PREFERRED_LANGUAGES,
  type PreferredLanguage,
} from '@robotics-platform/shared';
import { accountAr } from './locales/ar/account';
import { adminOpsAr } from './locales/ar/admin-ops';
import { assessmentsAr } from './locales/ar/assessments';
import { authAr } from './locales/ar/auth';
import { catalogAr } from './locales/ar/catalog';
import { commerceAr } from './locales/ar/commerce';
import { commonAr } from './locales/ar/common';
import { errorsAr } from './locales/ar/errors';
import { lmsAr } from './locales/ar/lms';
import { navigationAr } from './locales/ar/navigation';
import { validationAr } from './locales/ar/validation';
import { accountEn } from './locales/en/account';
import { adminOpsEn } from './locales/en/admin-ops';
import { assessmentsEn } from './locales/en/assessments';
import { authEn } from './locales/en/auth';
import { catalogEn } from './locales/en/catalog';
import { commerceEn } from './locales/en/commerce';
import { commonEn } from './locales/en/common';
import { errorsEn } from './locales/en/errors';
import { lmsEn } from './locales/en/lms';
import { navigationEn } from './locales/en/navigation';
import { validationEn } from './locales/en/validation';

export const DEFAULT_LANGUAGE: PreferredLanguage = 'ar';
export const LANGUAGE_STORAGE_KEY = 'rp_ui_lang';

export const I18N_NAMESPACES = [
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
] as const;

export type I18nNamespace = (typeof I18N_NAMESPACES)[number];
export type DocumentDirection = 'rtl' | 'ltr';

export const resources = {
  ar: {
    common: commonAr,
    auth: authAr,
    account: accountAr,
    navigation: navigationAr,
    errors: errorsAr,
    validation: validationAr,
    catalog: catalogAr,
    lms: lmsAr,
    commerce: commerceAr,
    assessments: assessmentsAr,
    adminOps: adminOpsAr,
  },
  en: {
    common: commonEn,
    auth: authEn,
    account: accountEn,
    navigation: navigationEn,
    errors: errorsEn,
    validation: validationEn,
    catalog: catalogEn,
    lms: lmsEn,
    commerce: commerceEn,
    assessments: assessmentsEn,
    adminOps: adminOpsEn,
  },
} as const;

export function isSupportedLanguage(value: unknown): value is PreferredLanguage {
  return (
    typeof value === 'string' &&
    (PREFERRED_LANGUAGES as readonly string[]).includes(value)
  );
}

export function getLanguageDirection(language: PreferredLanguage): DocumentDirection {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export function readPersistedLanguage(): PreferredLanguage | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isSupportedLanguage(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function persistLanguage(language: PreferredLanguage): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
}

export function applyDocumentLanguage(language: PreferredLanguage): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  root.lang = language;
  root.dir = getLanguageDirection(language);
}

export function resolveInitialLanguage(): PreferredLanguage {
  return readPersistedLanguage() ?? DEFAULT_LANGUAGE;
}

export function getCurrentLanguage(instance: I18nInstance = i18n): PreferredLanguage {
  const active = instance.resolvedLanguage ?? instance.language;
  return isSupportedLanguage(active) ? active : DEFAULT_LANGUAGE;
}

const initialLanguage = resolveInitialLanguage();

export const i18n: I18nInstance = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...PREFERRED_LANGUAGES],
  defaultNS: 'common',
  ns: [...I18N_NAMESPACES],
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
});

applyDocumentLanguage(initialLanguage);

i18n.on('languageChanged', (nextLanguage) => {
  if (isSupportedLanguage(nextLanguage)) {
    applyDocumentLanguage(nextLanguage);
  }
});

/**
 * Updates the active application language, synchronizes <html lang dir>,
 * and persists the non-sensitive UI preference in localStorage.
 */
export async function setAppLanguage(
  language: PreferredLanguage,
  options: { persist?: boolean } = {},
): Promise<PreferredLanguage> {
  const { persist = true } = options;

  if (i18n.language !== language) {
    await i18n.changeLanguage(language);
  } else {
    applyDocumentLanguage(language);
  }

  if (persist) {
    persistLanguage(language);
  }

  return language;
}

/**
 * Synchronizes the UI language with an authenticated user's persisted
 * preferredLanguage (used in Stage 4+ on session hydration and profile updates).
 */
export async function syncUserPreferredLanguage(
  preferredLanguage: PreferredLanguage | null | undefined,
): Promise<PreferredLanguage> {
  if (!isSupportedLanguage(preferredLanguage)) {
    return getCurrentLanguage();
  }

  return setAppLanguage(preferredLanguage, { persist: true });
}
