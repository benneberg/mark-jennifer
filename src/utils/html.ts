const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes untrusted text for safe insertion into HTML text nodes and double/single-quoted attributes.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Validates and normalizes an external booking or contact URL for email/landing CTAs.
 * Allows only https:, http:, and mailto: URLs; returns fallback if empty or unsafe (e.g. javascript:, data:).
 */
export function sanitizeBookingUrl(rawUrl?: string, fallback = ''): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return fallback;

  // Reject control characters / ASCII whitespace injection inside schemes
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}
