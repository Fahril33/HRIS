/**
 * Modular form draft cache backed by `sessionStorage` with short TTL & sensitive-field exclusion.
 *
 * Uses tab-scoped `sessionStorage` (never `localStorage`) so PII such as NIK, email, or phone
 * numbers cannot leak across sessions on shared/kiosk devices, and exposes `clearAllFormDrafts()`
 * for AuthContext logout/account-switch cleanup.
 */

const STORAGE_PREFIX = 'hris:form-draft:v1:';
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours within active tab session
const SENSITIVE_KEY = /password|token|secret|authorization|credential|^pin$|^cookie$/i;

interface StoredDraftEnvelope<T> {
  updatedAt: number;
  expiresAt: number;
  data: T;
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function getLegacyLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function purgePrefixedKeys(storage: Storage | null): void {
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function sanitizeDraftData<T extends object>(data: T): Partial<T> {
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
 * Returns true if a non-expired draft exists in tab-scoped `sessionStorage`.
 */
export function hasFormDraft(formKey: string): boolean {
  const storage = getStorage();
  if (!storage) return false;
  const fullKey = `${STORAGE_PREFIX}${formKey}`;
  try {
    const raw = storage.getItem(fullKey);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StoredDraftEnvelope<unknown>>;
    if (
      !parsed ||
      typeof parsed.expiresAt !== 'number' ||
      Date.now() > parsed.expiresAt ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      storage.removeItem(fullKey);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads a cached form draft merged with `fallback` defaults.
 * Expired or malformed entries are removed automatically, and any legacy
 * `localStorage` entry is scrubbed immediately to prevent PII persistence.
 */
export function loadFormDraft<T extends object>(formKey: string, fallback: T): T {
  const fullKey = `${STORAGE_PREFIX}${formKey}`;
  try {
    getLegacyLocalStorage()?.removeItem(fullKey);
  } catch {
    // Ignore legacy cleanup errors
  }

  const storage = getStorage();
  if (!storage) return fallback;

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
 * Saves non-sensitive form fields into the tab-scoped draft cache.
 */
export function saveFormDraft<T extends object>(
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
  const fullKey = `${STORAGE_PREFIX}${formKey}`;
  try {
    getStorage()?.removeItem(fullKey);
  } catch {
    // Ignore storage access errors
  }
  try {
    getLegacyLocalStorage()?.removeItem(fullKey);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Clears ALL form drafts across both `sessionStorage` and legacy `localStorage`.
 * Called on logout and user/role switches to prevent cross-account PII leakage.
 */
export function clearAllFormDrafts(): void {
  purgePrefixedKeys(getStorage());
  purgePrefixedKeys(getLegacyLocalStorage());
}
