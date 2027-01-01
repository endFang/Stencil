export const STORAGE_KEYS = {
  settings: 'write0_settings',
  workspacePrefs: 'write0_workspace_prefs',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export function readJson<T>(key: StorageKey, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export type SaveResult = { ok: true } | { ok: false; reason: 'unavailable' | 'quota' | 'unknown' };

export function writeJson(key: StorageKey, value: unknown): SaveResult {
  try {
    return writeStoredValue(key, JSON.stringify(value));
  } catch {
    return { ok: false, reason: 'unknown' };
  }
}

function writeStoredValue(key: StorageKey, raw: string): SaveResult {
  try {
    window.localStorage.setItem(key, raw);
    return { ok: true };
  } catch (error) {
    const maybeDomException = error as { name?: string };
    if (maybeDomException?.name === 'SecurityError') {
      return { ok: false, reason: 'unavailable' };
    }
    if (maybeDomException?.name === 'QuotaExceededError') {
      return { ok: false, reason: 'quota' };
    }
    return { ok: false, reason: 'unknown' };
  }
}
