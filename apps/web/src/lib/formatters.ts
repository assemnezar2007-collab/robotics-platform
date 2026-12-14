import type { PreferredLanguage } from '@robotics-platform/shared';

const ALLOWED_API_PROTOCOLS = new Set(['http:', 'https:']);
const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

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

/**
 * Resolves and validates the API base URL.
 * When VITE_API_BASE_URL is unset or blank, returns an empty string so requests
 * use relative `/api/...` URLs (served via the Vite dev proxy in development
 * or same-origin reverse proxy in production).
 * When provided, only absolute http:// and https:// URLs are permitted.
 */
export function getApiBaseUrl(
  explicitBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
): string {
  const trimmed = explicitBaseUrl?.trim() ?? '';
  if (!trimmed) {
    return '';
  }

  if (trimmed.startsWith('//')) {
    throw new Error(
      'Invalid VITE_API_BASE_URL: protocol-relative URLs are not allowed; use http:// or https://.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Invalid VITE_API_BASE_URL: expected a valid absolute http:// or https:// URL.',
    );
  }

  if (!ALLOWED_API_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      `Invalid VITE_API_BASE_URL: unsupported protocol "${parsed.protocol}"; only http: and https: are allowed.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      'Invalid VITE_API_BASE_URL: embedded credentials are not allowed.',
    );
  }

  if (parsed.search || parsed.hash) {
    throw new Error(
      'Invalid VITE_API_BASE_URL: query strings and fragments are not allowed in the API base URL.',
    );
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

/**
 * Joins the resolved API base URL with a validated relative API path (e.g. `/api/v1/health`).
 * Rejects protocol-relative paths (`//...`) and full URLs with schemes.
 */
export function resolveApiUrl(
  path: string,
  explicitBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
): string {
  const trimmedPath = path.trim();
  if (!trimmedPath) {
    throw new Error('Invalid API path: path must be a non-empty relative path.');
  }

  if (
    trimmedPath.startsWith('//') ||
    trimmedPath.includes('\\') ||
    SCHEME_PREFIX_PATTERN.test(trimmedPath)
  ) {
    throw new Error(
      'Invalid API path: must be a relative path and must not include a URL scheme or protocol-relative host.',
    );
  }

  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  const baseUrl = getApiBaseUrl(explicitBaseUrl);

  return `${baseUrl}${normalizedPath}`;
}
