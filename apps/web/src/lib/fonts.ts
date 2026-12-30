export const GOOGLE_FONTS_STYLESHEET_URL =
  'https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap';

const FONT_LINK_ATTR = 'data-rp-fonts';

/**
 * Loads the Google Fonts stylesheet asynchronously after initial render so
 * slow or unreachable external font hosts never block first paint.
 * Uses DOM APIs (zero inline script handlers) for strict CSP compatibility
 * and falls back silently to system fonts if the external request fails.
 */
export function loadExternalFonts(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): HTMLLinkElement | null {
  if (!doc?.head) {
    return null;
  }

  const existing = doc.head.querySelector<HTMLLinkElement>(
    `link[${FONT_LINK_ATTR}="google"]`,
  );
  if (existing) {
    return existing;
  }

  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = GOOGLE_FONTS_STYLESHEET_URL;
  link.crossOrigin = 'anonymous';
  link.setAttribute(FONT_LINK_ATTR, 'google');

  link.addEventListener(
    'error',
    () => {
      // Remove failed external link so system-font fallbacks remain clean.
      if (link.isConnected) {
        link.remove();
      }
    },
    { once: true },
  );

  doc.head.appendChild(link);
  return link;
}
