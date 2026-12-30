const ALLOWED_API_PROTOCOLS = new Set(['http:', 'https:']);
const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;
// eslint-disable-next-line no-control-regex
const ASCII_CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;
const TRAILING_API_SEGMENT_PATTERN = /\/api$/i;
const LEADING_API_SEGMENT_PATTERN = /^\/api(?=\/|\?|#|$)/i;

/**
 * Resolves and strictly validates the configured API base URL.
 * - Unset or space-only blank values return `''` so callers use same-origin
 *   `/api/...` paths (proxied by Vite in development or reverse-proxied in prod).
 * - Explicit values must be valid absolute `http://` or `https://` URLs with
 *   no ASCII control characters, credentials, query strings, or fragments.
 */
export function getApiBaseUrl(
  explicitBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
): string {
  if (explicitBaseUrl === undefined) {
    return '';
  }

  if (ASCII_CONTROL_CHAR_PATTERN.test(explicitBaseUrl)) {
    throw new Error(
      'Invalid VITE_API_BASE_URL: ASCII control characters are not allowed.',
    );
  }

  const trimmed = explicitBaseUrl.trim();
  if (!trimmed) {
    return '';
  }

  if (trimmed.startsWith('//') || trimmed.includes('\\')) {
    throw new Error(
      'Invalid VITE_API_BASE_URL: protocol-relative or backslash URLs are not allowed; use http:// or https://.',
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
 * Resolves a relative API path against the validated API base URL.
 * - Rejects empty paths, ASCII control characters, backslashes, protocol-relative
 *   hosts (`//...`), and scheme-prefixed external URLs.
 * - Prevents accidental double `/api/api/...` prefixes when the configured base
 *   URL already ends with `/api`.
 */
export function resolveApiUrl(
  path: string,
  explicitBaseUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
): string {
  if (ASCII_CONTROL_CHAR_PATTERN.test(path)) {
    throw new Error(
      'Invalid API path: ASCII control characters are not allowed.',
    );
  }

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

  let normalizedPath = trimmedPath.startsWith('/')
    ? trimmedPath
    : `/${trimmedPath}`;
  const baseUrl = getApiBaseUrl(explicitBaseUrl);

  if (
    baseUrl &&
    TRAILING_API_SEGMENT_PATTERN.test(baseUrl) &&
    LEADING_API_SEGMENT_PATTERN.test(normalizedPath)
  ) {
    normalizedPath = normalizedPath.replace(LEADING_API_SEGMENT_PATTERN, '');
  }

  return `${baseUrl}${normalizedPath}`;
}
