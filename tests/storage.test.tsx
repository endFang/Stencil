import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readJson, writeJson, STORAGE_KEYS } from '../utils/storageUtils';
import { DEFAULT_SETTINGS, restoreSettings, restoreWorkspacePrefsMap } from '../utils/stateUtils';
import { usePersistentStorage } from '../hooks/usePersistentStorage';

describe('storage recovery', () => {
  it('reads existing preferences even when storage cannot accept another write', () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ theme: 'dark' }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(readJson(STORAGE_KEYS.settings, {})).toEqual({ theme: 'dark' });
    expect(writeJson(STORAGE_KEYS.settings, {})).toEqual({ ok: false, reason: 'quota' });
  });

  it('does not cache storage errors permanently', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    write.mockImplementationOnce(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(writeJson(STORAGE_KEYS.settings, {})).toEqual({ ok: false, reason: 'unavailable' });
    expect(writeJson(STORAGE_KEYS.settings, {})).toEqual({ ok: true });
  });

  it('handles malformed JSON gracefully', () => {
    localStorage.setItem(STORAGE_KEYS.settings, '{');
    expect(readJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('merges older settings with defaults and ignores invalid values', () => {
    expect(
      restoreSettings({
        theme: 'dark',
        focusMode: true,
        showSidebar: 'false',
        showPreview: true,
        editorMode: 'invalid',
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      focusMode: true,
    });
    expect(restoreSettings({ editorMode: 'source' })).toEqual({
      ...DEFAULT_SETTINGS,
      editorMode: 'source',
    });
    expect(restoreSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('restores valid workspace UI prefs and drops malformed entries', () => {
    expect(
      restoreWorkspacePrefsMap({
        '/vault': {
          lastFilePath: 'notes/hello.md',
          expandedFolders: ['notes', '', 42],
        },
        bad: null,
      }),
    ).toEqual({
      '/vault': {
        lastFilePath: 'notes/hello.md',
        expandedFolders: ['notes'],
      },
    });
    expect(restoreWorkspacePrefsMap(null)).toEqual({});
  });
});

describe('debounced persistence', () => {
  function Writer({ value }: { value: string }) {
    usePersistentStorage(STORAGE_KEYS.settings, value, () => {});
    return null;
  }

  it('flushes the latest edit on pagehide before the debounce expires', () => {
    vi.useFakeTimers();
    const view = render(<Writer value="first" />);
    view.rerender(<Writer value="latest" />);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(readJson(STORAGE_KEYS.settings, '')).toBe('latest');
  });

  it('debounces updates and flushes on unmount', () => {
    vi.useFakeTimers();
    const view = render(<Writer value="first" />);
    view.rerender(<Writer value="second" />);
    expect(localStorage.getItem(STORAGE_KEYS.settings)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(readJson(STORAGE_KEYS.settings, '')).toBe('second');
    view.rerender(<Writer value="third" />);
    view.unmount();
    expect(readJson(STORAGE_KEYS.settings, '')).toBe('third');
  });
});

it('retries a failed save on pagehide but does not repeat a successful write', () => {
  vi.useFakeTimers();
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  function Draft() {
    usePersistentStorage(STORAGE_KEYS.settings, 'draft', () => {});
    return null;
  }
  const view = render(<Draft />);
  act(() => {
    vi.advanceTimersByTime(250);
  });
  expect(localStorage.getItem(STORAGE_KEYS.settings)).toBeNull();
  window.dispatchEvent(new Event('pagehide'));
  expect(readJson(STORAGE_KEYS.settings, '')).toBe('draft');
  view.unmount();
  expect(write).toHaveBeenCalledTimes(2);
});
