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

it('preserves scroll position when toggling between WYSIWYG and Markdown source mode', async () => {
  const longDoc = Array.from(
    { length: 40 },
    (_, i) => `## Section ${i + 1}\n\nParagraph ${i + 1}`,
  ).join('\n\n');
  const adapter = new MemoryWorkspaceAdapter({
    rootName: 'Vault',
    files: { 'long.md': longDoc },
  });

  const originalScrollHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollHeight',
  );
  const originalClientHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'clientHeight',
  );

  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get() {
      return 2000;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 500;
    },
  });

  try {
    const { container } = render(<App workspaceAdapter={adapter} />);
    await screen.findByRole('heading', { level: 2, name: 'Section 1' });

    // Scroll halfway down in WYSIWYG (750 / 1500 = 50%)
    const wysiwygScroll = container.querySelector('.wysiwyg-scroll') as HTMLDivElement;
    wysiwygScroll.scrollTop = 750;

    // Switch to Markdown source mode: scrollTop should stay at 750 instead of resetting to 0
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Markdown source mode' }));
    const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;
    expect(textarea.scrollTop).toBe(750);

    // Scroll to 75% in Source mode (1125 / 1500), then switch back to WYSIWYG
    textarea.scrollTop = 1125;
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    await screen.findByRole('heading', { level: 2, name: 'Section 1' });

    const wysiwygScrollAfter = container.querySelector('.wysiwyg-scroll') as HTMLDivElement;
    expect(wysiwygScrollAfter.scrollTop).toBe(1125);
  } finally {
    if (originalScrollHeight) {
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', originalScrollHeight);
    } else {
      delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    }
    if (originalClientHeight) {
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight);
    } else {
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
    }
  }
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

it('enters immersive writing mode with focus, typewriter, collapsed sidebar, and fullscreen, then restores prior state without mutating saved settings', async () => {
  let fullScreen = false;
  const setFullScreen = vi.fn(async (flag: boolean) => {
    fullScreen = flag;
    return fullScreen;
  });
  const isFullScreen = vi.fn(async () => fullScreen);
  const onFullScreenChange = vi.fn(() => () => {});

  const prevDesktop = window.write0Desktop;
  window.write0Desktop = {
    ...(prevDesktop ?? {}),
    isFullScreen,
    setFullScreen,
    onFullScreenChange,
  } as typeof window.write0Desktop;

  try {
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'draft.md': '# Draft\n\nParagraph text.' },
    });
    const { container } = render(<App workspaceAdapter={adapter} />);
    await screen.findByRole('heading', { level: 1, name: 'Draft' });

    expect(container.querySelector('.wysiwyg-focus-mode')).toBeNull();
    expect(container.querySelector('.wysiwyg-typewriter')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Toggle sidebar' }).getAttribute('aria-expanded'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Enter immersive writing mode' }));

    expect(screen.getByRole('button', { name: 'Exit immersive writing mode' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull();
    expect(container.querySelector('.wysiwyg-focus-mode')).toBeTruthy();
    expect(container.querySelector('.wysiwyg-typewriter')).toBeTruthy();
    await waitFor(() => {
      expect(setFullScreen).toHaveBeenCalledWith(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Exit immersive writing mode' }));

    expect(screen.queryByRole('button', { name: 'Exit immersive writing mode' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Toggle sidebar' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(container.querySelector('.wysiwyg-focus-mode')).toBeNull();
    expect(container.querySelector('.wysiwyg-typewriter')).toBeNull();
    await waitFor(() => {
      expect(setFullScreen).toHaveBeenCalledWith(false);
    });

    const storedRaw = localStorage.getItem(STORAGE_KEYS.settings);
    if (storedRaw) {
      const stored = JSON.parse(storedRaw) as Record<string, unknown>;
      expect(stored.focusMode).toBe(false);
      expect(stored.typewriterMode).toBe(false);
      expect(stored.showSidebar).toBe(true);
    }
  } finally {
    window.write0Desktop = prevDesktop;
  }
});

it('toggles immersive mode with Ctrl+Shift+F and preserves pre-existing fullscreen state on exit', async () => {
  const setFullScreen = vi.fn(async (flag: boolean) => flag);
  const isFullScreen = vi.fn(async () => true);
  const onFullScreenChange = vi.fn(() => () => {});

  const prevDesktop = window.write0Desktop;
  window.write0Desktop = {
    ...(prevDesktop ?? {}),
    isFullScreen,
    setFullScreen,
    onFullScreenChange,
  } as typeof window.write0Desktop;

  try {
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'draft.md': '# Draft' },
    });
    render(<App workspaceAdapter={adapter} />);
    await screen.findByRole('heading', { level: 1, name: 'Draft' });

    fireEvent.keyDown(window, { key: 'F', ctrlKey: true, shiftKey: true });
    expect(screen.getByRole('button', { name: 'Exit immersive writing mode' })).toBeTruthy();
    await waitFor(() => {
      expect(isFullScreen).toHaveBeenCalledTimes(1);
    });
    expect(setFullScreen).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'F', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('button', { name: 'Exit immersive writing mode' })).toBeNull();
    expect(setFullScreen).not.toHaveBeenCalled();
  } finally {
    window.write0Desktop = prevDesktop;
  }
});

it('exits immersive mode automatically when fullscreen is left externally', async () => {
  let fullScreenListener: ((isFullScreen: boolean) => void) | null = null;
  const setFullScreen = vi.fn(async (flag: boolean) => flag);
  const isFullScreen = vi.fn(async () => false);
  const onFullScreenChange = vi.fn((listener: (isFullScreen: boolean) => void) => {
    fullScreenListener = listener;
    return () => {
      fullScreenListener = null;
    };
  });

  const prevDesktop = window.write0Desktop;
  window.write0Desktop = {
    ...(prevDesktop ?? {}),
    isFullScreen,
    setFullScreen,
    onFullScreenChange,
  } as typeof window.write0Desktop;

  try {
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'draft.md': '# Draft' },
    });
    render(<App workspaceAdapter={adapter} />);
    await screen.findByRole('heading', { level: 1, name: 'Draft' });

    fireEvent.click(screen.getByRole('button', { name: 'Enter immersive writing mode' }));
    await waitFor(() => {
      expect(setFullScreen).toHaveBeenCalledWith(true);
    });
    expect(fullScreenListener).not.toBeNull();

    act(() => {
      fullScreenListener?.(false);
    });

    expect(screen.queryByRole('button', { name: 'Exit immersive writing mode' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(setFullScreen).toHaveBeenCalledTimes(1);
  } finally {
    window.write0Desktop = prevDesktop;
  }
});
