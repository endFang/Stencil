import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import App from '../App';
import { STORAGE_KEYS } from '../utils/storageUtils';

it('keeps a deleted library empty after reloading', () => {
  vi.useFakeTimers();
  const view = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete document' }));
  fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }));
  act(() => {
    vi.advanceTimersByTime(250);
  });
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.documents)!)).toEqual([]);
  view.unmount();
  render(<App />);
  expect(screen.queryByRole('textbox', { name: 'Editor' })).toBeNull();
  expect(screen.getByText('Select or create a document to start writing')).toBeTruthy();
});

it('never undoes content from another document into the active document', () => {
  localStorage.setItem(
    STORAGE_KEYS.documents,
    JSON.stringify([
      {
        id: 'one',
        title: 'One',
        content: 'first',
        folderId: 'root',
        updatedAt: 1,
        hasCustomTitle: true,
      },
      {
        id: 'two',
        title: 'Two',
        content: 'second',
        folderId: 'root',
        updatedAt: 2,
        hasCustomTitle: true,
      },
    ]),
  );
  localStorage.setItem(STORAGE_KEYS.activeDocumentId, JSON.stringify('one'));
  render(<App />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Editor' }), {
    target: { value: 'first edited', selectionStart: 12 },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Two/ }));
  const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;
  fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
  expect(textarea.value).toBe('second');
});

it('shows a visible warning when browser storage rejects a save', () => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  render(<App />);
  act(() => {
    vi.advanceTimersByTime(250);
  });
  expect(screen.getByRole('alert').textContent).toContain('not saved');
});

it('renders with missing or invalid saved settings', () => {
  localStorage.setItem(STORAGE_KEYS.settings, 'null');
  render(<App />);
  expect(screen.getByRole('button', { name: 'Enable typewriter mode' })).toBeTruthy();
});

it.each(['{', 'null', '[{"content":"recover me"}]'])(
  'protects unreadable stored writing from fallback autosaves (%s)',
  (raw) => {
    vi.useFakeTimers();
    localStorage.setItem(STORAGE_KEYS.documents, raw);
    const view = render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Editor' }), {
      target: { value: 'New draft' },
    });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.getByRole('alert').textContent).toContain('Autosave is paused');
    view.unmount();
    expect(localStorage.getItem(STORAGE_KEYS.documents)).toBe(raw);
  },
);

it('protects newer writing from an idle tab and warns before a stale edit can overwrite it', () => {
  vi.useFakeTimers();
  const view = render(<App />);
  act(() => {
    vi.advanceTimersByTime(250);
  });
  const newer = JSON.stringify([
    { id: 'new', title: 'New', content: 'other tab', folderId: 'root', updatedAt: 3 },
  ]);
  localStorage.setItem(STORAGE_KEYS.documents, newer);
  act(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(localStorage.getItem(STORAGE_KEYS.documents)).toBe(newer);
  fireEvent.change(screen.getByRole('textbox', { name: 'Editor' }), {
    target: { value: 'local edit' },
  });
  act(() => {
    vi.advanceTimersByTime(250);
  });
  expect(screen.getByRole('alert').textContent).toContain('another tab');
  view.unmount();
  expect(localStorage.getItem(STORAGE_KEYS.documents)).toBe(newer);
});

it('renders one preview and supports Escape on mobile', async () => {
  const originalWidth = window.innerWidth;
  try {
    window.innerWidth = 390;
    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    await screen.findByRole('article');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Editor' }).closest('[inert]')).toBeNull();
  } finally {
    window.innerWidth = originalWidth;
  }
});
