/**
 * Validates that a dynamic asset URL (datasheet, pinout, product image) uses
 * strictly `http://`, `https://`, or a single-slash relative path `/...`,
 * blocking `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and backslashes.
 */
export function isSafeAssetUrl(url: string | null | undefined): url is string {
  if (typeof url !== 'string') {
    return false;
  }
  const trimmed = url.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes('\\') ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
