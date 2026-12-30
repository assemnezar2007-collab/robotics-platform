import type { PreferredLanguage } from '@robotics-platform/shared';
export { getApiBaseUrl, resolveApiUrl } from '../api/url';

function getIntlLocale(language: PreferredLanguage): string {
  return language === 'ar' ? 'ar-EG' : 'en-EG';
}

/**
 * Formats an integer amount in Egyptian piasters (100 piasters = 1 EGP)
 * according to the active UI language.
 */
export function formatEgp(
  amountInPiasters: number,
  language: PreferredLanguage = 'ar',
): string {
  if (!Number.isFinite(amountInPiasters)) {
    return '';
  }

  const egpAmount = amountInPiasters / 100;

  return new Intl.NumberFormat(getIntlLocale(language), {
    style: 'currency',
    currency: 'EGP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(egpAmount);
}

/**
 * Formats an ISO date string or Date instance for display in the active language.
 */
export function formatDate(
  value: string | Date,
  language: PreferredLanguage = 'ar',
  options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat(getIntlLocale(language), options).format(date);
}
