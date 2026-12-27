import { useCallback, useLayoutEffect, useRef } from 'react';
import { SaveResult, StorageKey, writeJson } from '../utils/storageUtils';

/** Debounce changes and flush only pending or previously failed writes. */
export function usePersistentStorage<T>(
  key: StorageKey,
  value: T,
  onResult: (result: SaveResult, key: StorageKey) => void,
  write: (key: StorageKey, value: T) => SaveResult = writeJson,
) {
  const latest = useRef({ value, onResult, write });
  const pending = useRef(false);

  useLayoutEffect(() => {
    latest.current = { value, onResult, write };
  });

  const flush = useCallback(() => {
    if (!pending.current) return;
    const result = latest.current.write(key, latest.current.value);
    pending.current = !result.ok;
    latest.current.onResult(result, key);
  }, [key]);
  useLayoutEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
      flush();
    };
  }, [flush]);

  useLayoutEffect(() => {
    pending.current = true;
    const timer = window.setTimeout(flush, 250);
    return () => window.clearTimeout(timer);
  }, [flush, value]);
}
