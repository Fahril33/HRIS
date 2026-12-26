/**
 * Validates that a URL from API/storage is safe to bind to `<a href>` or `<iframe src>`.
 * Allows only `https:`, `http:`, or same-origin relative paths starting with `/` (not `//`).
 * Rejects `javascript:`, `data:`, `vbscript:`, and malformed strings.
 */
export function toSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sanitizes a download filename by removing path traversal sequences, path separators,
 * control characters, and OS-forbidden filename characters (`<>:"/\|?*`).
 */
export function sanitizeDownloadFilename(raw: string, fallback = 'dokumen'): string {
  const cleaned = raw
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  return cleaned || fallback;
}
