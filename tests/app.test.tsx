import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import App from '../App';
import { STORAGE_KEYS } from '../utils/storageUtils';
import { MemoryWorkspaceAdapter } from './helpers/memoryFsAdapter';

it('moves the only file to Trash and shows the empty editor state', async () => {
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Desk',
    files: {
      'welcome.md': '# Welcome',
    },
  });

  render(<App workspaceAdapter={adapter} />);
  await screen.findByRole('heading', { level: 1, name: 'Welcome' });

  fireEvent.click(screen.getByRole('button', { name: 'Delete welcome' }));
  fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }));

  expect(
    await screen.findByText('Select a file from the sidebar or create a new one.'),
  ).toBeTruthy();
  expect(adapter.getTrashedPaths()).toEqual(['welcome.md']);
});

it('never undoes content from another document into the active document', async () => {
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: {
      'one.md': 'first',
      'two.md': 'second',
    },
  });

  render(<App workspaceAdapter={adapter} />);

  const editorOne = (await screen.findByRole('textbox', { name: 'Editor' })) as HTMLTextAreaElement;
  expect(editorOne.value).toBe('first');

  fireEvent.change(editorOne, {
    target: { value: 'first edited', selectionStart: 12 },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
  fireEvent.click(screen.getByRole('button', { name: 'two' }));

  await waitFor(() => {
    expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
      'second',
    );
  });

  const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;
  fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
  expect(textarea.value).toBe('second');
});

it('shows a visible warning when browser settings storage rejects a save', async () => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });

  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: { 'note.md': '# Hello' },
  });

  render(<App workspaceAdapter={adapter} />);

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(300);
  });

  expect(screen.getByRole('alert').textContent).toContain('Unable to save app preferences');
});

it('renders with missing or invalid saved settings', async () => {
  localStorage.setItem(STORAGE_KEYS.settings, 'null');
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: { 'note.md': '# Hello' },
  });
  render(<App workspaceAdapter={adapter} />);
  expect(await screen.findByRole('button', { name: 'Enable typewriter mode' })).toBeTruthy();
});

it('defaults to WYSIWYG mode and toggles cleanly with Markdown source mode via button and Ctrl+/', async () => {
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: {
      'welcome.md': '# Welcome to Stencil\n\nBody text.',
    },
  });

  render(<App workspaceAdapter={adapter} />);

  // Default WYSIWYG renders formatted heading without raw "#" syntax and hides source-only buttons
  const heading = await screen.findByRole('heading', { level: 1, name: 'Welcome to Stencil' });
  expect(heading).toBeTruthy();
  expect(screen.queryByRole('button', { name: /style check/i })).toBeNull();
  expect(screen.queryByRole('button', { name: /pasted text/i })).toBeNull();

  // Switch to Markdown source mode via toolbar button
  fireEvent.click(screen.getByRole('button', { name: 'Switch to Markdown source mode' }));
  const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;
  expect(textarea.tagName).toBe('TEXTAREA');
  expect(textarea.value).toContain('# Welcome to Stencil');
  expect(screen.getByRole('button', { name: /style check/i })).toBeTruthy();

  // Edit in Markdown source mode, then switch back to WYSIWYG with Ctrl+/
  fireEvent.change(textarea, {
    target: { value: '# 中文所见即所得\n\n这是**加粗**内容。', selectionStart: 20 },
  });
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });

  expect(screen.getByRole('heading', { level: 1, name: '中文所见即所得' })).toBeTruthy();
  expect(screen.getByText('加粗').tagName).toBe('STRONG');
});

it('does not show word count or reading time in the top toolbar', async () => {
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: { 'note.md': '# Hello' },
  });
  render(<App workspaceAdapter={adapter} />);
  await screen.findByRole('heading', { level: 1, name: 'Hello' });
  expect(screen.queryByText(/\d+\s+words/i)).toBeNull();
  expect(screen.queryByText(/\d+\s+min read/i)).toBeNull();
});

it('collapses the sidebar on typing, keeps it closed after pausing/moving pointer, and leaves Ctrl+B unbound from sidebar', async () => {
  vi.useFakeTimers();
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: { 'note.md': 'Initial' },
  });
  render(<App workspaceAdapter={adapter} />);

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  const toggleButton = screen.getByRole('button', { name: 'Toggle sidebar' });
  const textarea = screen.getByRole('textbox', { name: 'Editor' });

  expect(toggleButton.getAttribute('aria-expanded')).toBe('true');

  // Typing collapses the sidebar immediately
  fireEvent.change(textarea, { target: { value: 'Hello', selectionStart: 5 } });
  expect(toggleButton.getAttribute('aria-expanded')).toBe('false');

  // Waiting past the old 1.5s timeout does NOT pop the sidebar back out
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(toggleButton.getAttribute('aria-expanded')).toBe('false');

  // Moving the pointer reveals the top bar but still keeps the sidebar closed
  fireEvent.pointerMove(window);
  expect(toggleButton.getAttribute('aria-expanded')).toBe('false');

  // Ctrl+B must NOT toggle the sidebar (reserved for bold formatting)
  fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
  expect(toggleButton.getAttribute('aria-expanded')).toBe('false');

  // Clicking the sidebar button opens it explicitly
  fireEvent.click(toggleButton);
  expect(toggleButton.getAttribute('aria-expanded')).toBe('true');
});
