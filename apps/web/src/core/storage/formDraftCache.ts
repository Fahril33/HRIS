/**
 * Modular form draft cache backed by `localStorage` with TTL & sensitive-field exclusion.
 *
 * Keeps non-sensitive form inputs intact across page refreshes or accidental navigation
 * while ensuring passwords/tokens are never written to browser storage.
 */

const STORAGE_PREFIX = 'hris:form-draft:v1:';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SENSITIVE_KEY = /password|token|secret|authorization|credential|^pin$|^cookie$/i;

interface StoredDraftEnvelope<T> {
  updatedAt: number;
  expiresAt: number;
  data: T;
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeDraftData<T extends Record<string, unknown>>(data: T): Partial<T> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!SENSITIVE_KEY.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key)) {
      cleaned[key] = sanitizeValue(value);
    }
  }
  return cleaned as Partial<T>;
}

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === 'object')
    return sanitizeDraftData(value as Record<string, unknown>);
  return value;
}

/**
 * Loads a cached form draft merged with `fallback` defaults.
 * Expired or malformed entries are removed automatically.
 */
export function loadFormDraft<T extends Record<string, unknown>>(formKey: string, fallback: T): T {
  const storage = getStorage();
  if (!storage) return fallback;

  const fullKey = `${STORAGE_PREFIX}${formKey}`;
  try {
    const raw = storage.getItem(fullKey);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<StoredDraftEnvelope<Partial<T>>>;
    if (
      !parsed ||
      typeof parsed.expiresAt !== 'number' ||
      Date.now() > parsed.expiresAt ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      storage.removeItem(fullKey);
      return fallback;
    }

    const cleaned = sanitizeDraftData(parsed.data as Record<string, unknown>);
    storage.setItem(fullKey, JSON.stringify({ ...parsed, data: cleaned }));
    return { ...fallback, ...cleaned };
  } catch {
    storage.removeItem(fullKey);
    return fallback;
  }
}

/**
 * Saves non-sensitive form fields into the draft cache.
 */
export function saveFormDraft<T extends Record<string, unknown>>(
  formKey: string,
  data: T,
  ttlMs: number = DEFAULT_TTL_MS,
): void {
  const storage = getStorage();
  if (!storage) return;

  const fullKey = `${STORAGE_PREFIX}${formKey}`;
  const now = Date.now();
  const envelope: StoredDraftEnvelope<Partial<T>> = {
    updatedAt: now,
    expiresAt: now + ttlMs,
    data: sanitizeDraftData(data),
  };

  try {
    storage.setItem(fullKey, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Clears a cached form draft (e.g. after successful submission).
 */
export function clearFormDraft(formKey: string): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.removeItem(`${STORAGE_PREFIX}${formKey}`);
  } catch {
    // Ignore storage access errors
  }
}
