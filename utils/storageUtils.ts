import { Document } from '../types';
import { restoreDocuments } from './stateUtils';

export const STORAGE_KEYS = {
  documents: 'write0_docs',
  activeDocumentId: 'write0_active',
  settings: 'write0_settings',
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

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: 'unavailable' | 'quota' | 'unknown' | 'invalid' | 'conflict' };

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

// Retain the exact snapshot we opened. A fallback must never replace unreadable
// writing, and a stale tab must not silently replace another tab's changes.
export function openLibrary(fallback: Document[]) {
  const key = STORAGE_KEYS.documents;
  let snapshot: string | null;
  try {
    snapshot = window.localStorage.getItem(key);
  } catch {
    return { documents: fallback, save: (): SaveResult => ({ ok: false, reason: 'unavailable' }) };
  }

  let documents = fallback;
  if (snapshot !== null) {
    try {
      documents = restoreDocuments(JSON.parse(snapshot), fallback);
    } catch {
      // Invalid JSON is handled like an unsupported document schema below.
    }
    if (documents === fallback) {
      return { documents, save: (): SaveResult => ({ ok: false, reason: 'invalid' }) };
    }
  }

  let lastSaved = snapshot === null ? null : documents;
  function save(_key: StorageKey, next: Document[]): SaveResult {
    if (next === lastSaved) return { ok: true };
    try {
      if (window.localStorage.getItem(key) !== snapshot) return { ok: false, reason: 'conflict' };
      const raw = JSON.stringify(next);
      const result = writeStoredValue(key, raw);
      if (result.ok) {
        snapshot = raw;
        lastSaved = next;
      }
      return result;
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
  }
  return { documents, save };
}
