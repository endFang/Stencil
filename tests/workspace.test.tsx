import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import { STORAGE_KEYS } from '../utils/storageUtils';
import {
  ensureDocumentFilename,
  filterTreeByQuery,
  getNextUniqueName,
  isIgnoredEntry,
  isSupportedDocumentFile,
  remapPathPrefix,
  validateEntryName,
} from '../utils/workspace/pathUtils';
import { WorkspaceNode } from '../utils/workspace/types';
import { MemoryWorkspaceAdapter } from './helpers/memoryFsAdapter';

describe('workspace path utilities', () => {
  it('filters supported extensions and ignored entries', () => {
    expect(isSupportedDocumentFile('note.md')).toBe(true);
    expect(isSupportedDocumentFile('diary.MARKDOWN')).toBe(true);
    expect(isSupportedDocumentFile('todo.txt')).toBe(true);
    expect(isSupportedDocumentFile('image.png')).toBe(false);
    expect(isSupportedDocumentFile('.md')).toBe(false);

    expect(isIgnoredEntry('.git')).toBe(true);
    expect(isIgnoredEntry('.obsidian')).toBe(true);
    expect(isIgnoredEntry('node_modules')).toBe(true);
    expect(isIgnoredEntry('notes')).toBe(false);
  });

  it('validates filenames, preserves extensions, generates unique names, and remaps prefixes', () => {
    expect(validateEntryName('')).not.toBeNull();
    expect(validateEntryName('a/b')).not.toBeNull();
    expect(validateEntryName('CON')).not.toBeNull();
    expect(validateEntryName('周记 2026')).toBeNull();

    expect(ensureDocumentFilename('周记', '.md')).toBe('周记.md');
    expect(ensureDocumentFilename('memo.txt', '.md')).toBe('memo.txt');

    expect(getNextUniqueName(['Untitled.md', 'Untitled 1.md'], 'Untitled', '.md')).toBe(
      'Untitled 2.md',
    );

    expect(remapPathPrefix('notes/daily/a.md', 'notes', 'journal')).toBe('journal/daily/a.md');
    expect(remapPathPrefix('other/a.md', 'notes', 'journal')).toBe('other/a.md');
  });

  it('filters nested trees while retaining ancestor folders of matched files', () => {
    const sample: WorkspaceNode[] = [
      {
        kind: 'directory',
        path: 'books',
        name: 'books',
        parentPath: '',
        children: [
          {
            kind: 'file',
            path: 'books/dune.md',
            name: 'dune.md',
            title: 'dune',
            extension: '.md',
            parentPath: 'books',
            updatedAt: 1,
          },
        ],
      },
      {
        kind: 'file',
        path: 'shopping.txt',
        name: 'shopping.txt',
        title: 'shopping',
        extension: '.txt',
        parentPath: '',
        updatedAt: 2,
      },
    ];

    const filtered = filterTreeByQuery(sample, 'dune');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].kind).toBe('directory');
    if (filtered[0].kind === 'directory') {
      expect(filtered[0].children.map((c) => c.path)).toEqual(['books/dune.md']);
    }
  });
});

describe('local folder workspace UI flows', () => {
  it('shows the welcome screen when no folder is open, then opens a multi-level folder and autosaves edits', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'My Writing',
      autoRestore: false,
      files: {
        'readme.md': '# 根目录笔记',
        'notes/daily/2026-12-31.md': '# 跨年日记',
        'todo.txt': '买咖啡',
      },
    });

    render(<App workspaceAdapter={adapter} />);

    // Welcome screen appears first
    const openBtn = await screen.findByRole('button', { name: 'Open Local Folder' });
    fireEvent.click(openBtn);

    // Workspace root name and first file load cleanly
    expect(await screen.findByText('My Writing')).toBeTruthy();
    const textarea = (await screen.findByRole('textbox', {
      name: 'Editor',
    })) as HTMLTextAreaElement;
    expect(textarea.value).toBe('# 根目录笔记');

    // Expand nested folders and switch to nested Chinese file
    fireEvent.click(screen.getByRole('button', { name: 'notes' }));
    fireEvent.click(screen.getByRole('button', { name: 'daily' }));
    fireEvent.click(screen.getByRole('button', { name: '2026-12-31' }));

    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
        '# 跨年日记',
      );
    });

    // Edit and force immediate save with Ctrl+S
    const activeTextarea = screen.getByRole('textbox', { name: 'Editor' });
    fireEvent.change(activeTextarea, {
      target: { value: '# 跨年日记\n\n写完桌面版了！', selectionStart: 15 },
    });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => {
      expect(adapter.getDiskContent('notes/daily/2026-12-31.md')).toBe(
        '# 跨年日记\n\n写完桌面版了！',
      );
    });
  });

  it('supports creating, renaming (including active folder path updates), searching, and moving entries to Trash', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Notes',
      files: {
        'journal/entry.md': 'Hello journal',
      },
    });

    render(<App workspaceAdapter={adapter} />);

    // Auto-restores workspace and opens the only nested file
    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
        'Hello journal',
      );
    });

    // Rename the parent folder while its child file is active
    fireEvent.click(screen.getByRole('button', { name: 'Rename folder journal' }));
    const folderInput = screen.getByRole('textbox', { name: 'Folder name' });
    fireEvent.change(folderInput, { target: { value: 'diary' } });
    fireEvent.keyDown(folderInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('diary/entry.md')).toBeTruthy();
    });

    // Create a new folder and confirm inline rename
    fireEvent.click(screen.getByRole('button', { name: 'New Folder' }));
    const newFolderInput = await screen.findByRole('textbox', { name: 'Folder name' });
    fireEvent.change(newFolderInput, { target: { value: 'archive' } });
    fireEvent.keyDown(newFolderInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'archive' })).toBeTruthy();
    });

    // Search filters tree
    const searchInput = screen.getByRole('textbox', { name: 'Search files' });
    fireEvent.change(searchInput, { target: { value: 'entry' } });
    expect(screen.getByRole('button', { name: 'entry' })).toBeTruthy();
    fireEvent.change(searchInput, { target: { value: '' } });

    // Delete file moves it to Trash after confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    expect(screen.getByText(/moved to the system Trash/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }));

    await waitFor(() => {
      expect(adapter.getTrashedPaths()).toContain('diary/entry.md');
    });
    expect(
      await screen.findByText('Select a file from the sidebar or create a new one.'),
    ).toBeTruthy();
  });

  it('detects external disk modifications and supports both Reload Disk Version and Overwrite Disk File', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: {
        'article.md': 'Original line',
      },
    });

    render(<App workspaceAdapter={adapter} />);

    const textarea = (await screen.findByRole('textbox', {
      name: 'Editor',
    })) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Original line');

    // Make a local dirty edit
    fireEvent.change(textarea, { target: { value: 'Local unsaved draft', selectionStart: 19 } });

    // Simulate another app modifying the same file on disk
    act(() => {
      adapter.simulateExternalEdit('article.md', 'External disk version');
    });

    // Conflict alert banner should appear without clobbering disk or local draft
    expect(await screen.findByText(/changed on disk outside Stencil/i)).toBeTruthy();
    expect(adapter.getDiskContent('article.md')).toBe('External disk version');

    // Choose Overwrite Disk File
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite Disk File' }));
    await waitFor(() => {
      expect(adapter.getDiskContent('article.md')).toBe('Local unsaved draft');
    });
    expect(screen.queryByText(/changed on disk outside Stencil/i)).toBeNull();

    // Trigger conflict again and choose Reload Disk Version
    fireEvent.change(screen.getByRole('textbox', { name: 'Editor' }), {
      target: { value: 'Second local edit', selectionStart: 17 },
    });
    act(() => {
      adapter.simulateExternalEdit('article.md', 'Newest disk content');
    });
    expect(await screen.findByText(/changed on disk outside Stencil/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reload Disk Version' }));
    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
        'Newest disk content',
      );
    });
  });

  it('debounces autosave and flushes cleanly when switching files', async () => {
    vi.useFakeTimers();
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: {
        'a.md': 'Alpha',
        'b.md': 'Beta',
      },
    });

    render(<App workspaceAdapter={adapter} />);

    // Flush initial async mount
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Alpha');

    fireEvent.change(textarea, { target: { value: 'Alpha edited', selectionStart: 12 } });
    // Before 400ms debounce, disk still has old content
    expect(adapter.getDiskContent('a.md')).toBe('Alpha');

    // Open sidebar and switch to b.md before debounce expires -> must flush a.md first
    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'b' }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(adapter.getDiskContent('a.md')).toBe('Alpha edited');
    expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
      'Beta',
    );
  });

  it('ignores stale out-of-order readFile results when switching files rapidly', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: {
        'a.md': 'Alpha',
        'slow.md': 'Slow content',
        'fast.md': 'Fast content',
      },
    });

    let releaseSlowRead!: () => void;
    adapter.setReadGate(
      'slow.md',
      () =>
        new Promise<void>((resolve) => {
          releaseSlowRead = resolve;
        }),
    );

    render(<App workspaceAdapter={adapter} />);
    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
        'Alpha',
      );
    });

    // Click slow.md first, then immediately click fast.md before slow.md finishes reading
    fireEvent.click(screen.getByRole('button', { name: 'slow' }));
    fireEvent.click(screen.getByRole('button', { name: 'fast' }));

    await waitFor(() => {
      expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
        'Fast content',
      );
    });

    // Now let the older slow.md read resolve -> must NOT clobber fast.md
    await act(async () => {
      releaseSlowRead();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect((screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement).value).toBe(
      'Fast content',
    );
  });

  it('serializes concurrent flushSave calls without triggering false external conflicts', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'note.md': 'v0' },
    });

    const pendingWrites: Array<() => void> = [];
    adapter.setWriteHook(
      () =>
        new Promise<void>((resolve) => {
          pendingWrites.push(resolve);
        }),
    );

    render(<App workspaceAdapter={adapter} />);
    const textarea = (await screen.findByRole('textbox', {
      name: 'Editor',
    })) as HTMLTextAreaElement;

    // Start first save (blocked in flight)
    fireEvent.change(textarea, { target: { value: 'v1', selectionStart: 2 } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => {
      expect(pendingWrites).toHaveLength(1);
    });

    // Edit again while write #1 is in flight, then fire two concurrent flushes
    fireEvent.change(textarea, { target: { value: 'v2', selectionStart: 2 } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    // Release write #1 and then write #2
    await act(async () => {
      pendingWrites.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(pendingWrites).toHaveLength(1);
    });
    await act(async () => {
      pendingWrites.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(adapter.getDiskContent('note.md')).toBe('v2');
    });
    expect(screen.queryByText(/changed on disk outside Stencil/i)).toBeNull();
  });

  it('flushes dirty edits on beforeClose and reports conflicts instead of closing silently', async () => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ editorMode: 'source' }));
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'draft.md': 'Initial' },
    });

    render(<App workspaceAdapter={adapter} />);
    const textarea = (await screen.findByRole('textbox', {
      name: 'Editor',
    })) as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: 'Edited right before close', selectionStart: 25 },
    });
    const closeOk = await act(async () => adapter.triggerBeforeClose());
    expect(closeOk).toEqual({ ok: true });
    expect(adapter.getDiskContent('draft.md')).toBe('Edited right before close');

    // Now simulate an external conflict -> beforeClose must warn rather than silently succeed
    fireEvent.change(textarea, { target: { value: 'Local conflicting edit', selectionStart: 22 } });
    act(() => {
      adapter.simulateExternalEdit('draft.md', 'External change on disk');
    });
    expect(await screen.findByText(/changed on disk outside Stencil/i)).toBeTruthy();

    const closeConflict = await act(async () => adapter.triggerBeforeClose());
    expect(closeConflict).toEqual({ ok: false, reason: 'conflict' });
    expect(adapter.getDiskContent('draft.md')).toBe('External change on disk');
  });

  it('does not mark a WYSIWYG document with images dirty when an IME composition is cancelled', async () => {
    const original = '# Title\n\n![cover](https://example.com/cover.png)\n\nParagraph';
    const adapter = new MemoryWorkspaceAdapter({
      rootName: 'Vault',
      files: { 'with-image.md': original },
    });

    render(<App workspaceAdapter={adapter} />);
    const textbox = await screen.findByRole('textbox', { name: 'Editor' });

    fireEvent.compositionStart(textbox);
    fireEvent.compositionEnd(textbox);

    const closeResult = await act(async () => adapter.triggerBeforeClose());
    expect(closeResult).toEqual({ ok: true });
    expect(adapter.getDiskContent('with-image.md')).toBe(original);
  });
});
