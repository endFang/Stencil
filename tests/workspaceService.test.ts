// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkspaceFile,
  createWorkspaceFolder,
  importWorkspaceImageFile,
  listWorkspaceTree,
  readWorkspaceFile,
  renameWorkspaceEntry,
  resolveSafePath,
  saveWorkspaceImageAsset,
  trashWorkspaceEntry,
  writeWorkspaceFile,
} from '../electron/workspaceService';

describe('electron workspaceService (real filesystem)', () => {
  let rootDir: string;

  beforeEach(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'write0-ws-'));
  });

  afterEach(async () => {
    await fs.rm(rootDir, { recursive: true, force: true });
  });

  it('scans nested folders, filters supported extensions, ignores hidden/node_modules, and sorts naturally', async () => {
    await fs.mkdir(path.join(rootDir, '.git'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'node_modules', 'pkg'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'notes', 'daily'), { recursive: true });
    await fs.writeFile(path.join(rootDir, '.git', 'HEAD.md'), 'ignore', 'utf8');
    await fs.writeFile(path.join(rootDir, 'node_modules', 'pkg', 'readme.md'), 'ignore', 'utf8');
    await fs.writeFile(path.join(rootDir, '.hidden.md'), 'ignore', 'utf8');
    await fs.writeFile(path.join(rootDir, 'cover.png'), 'binary', 'utf8');
    await fs.writeFile(path.join(rootDir, 'Chapter 10.md'), '# 10', 'utf8');
    await fs.writeFile(path.join(rootDir, 'Chapter 2.md'), '# 2', 'utf8');
    await fs.writeFile(path.join(rootDir, 'memo.txt'), 'plain', 'utf8');
    await fs.writeFile(path.join(rootDir, 'notes', 'daily', '日记.markdown'), '# 今日', 'utf8');

    const tree = await listWorkspaceTree(rootDir);

    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'directory:notes',
      'file:Chapter 2.md',
      'file:Chapter 10.md',
      'file:memo.txt',
    ]);

    const notesDir = tree[0];
    expect(notesDir.kind).toBe('directory');
    if (notesDir.kind === 'directory') {
      expect(notesDir.children).toHaveLength(1);
      const daily = notesDir.children[0];
      expect(daily.kind).toBe('directory');
      if (daily.kind === 'directory') {
        expect(daily.children[0]).toMatchObject({
          kind: 'file',
          path: 'notes/daily/日记.markdown',
          title: '日记',
          extension: '.markdown',
        });
      }
    }
  });

  it('reads, writes, detects external conflicts, and supports forced overwrite', async () => {
    await createWorkspaceFile(rootDir, '', 'draft', '# Hello');
    const initial = await readWorkspaceFile(rootDir, 'draft.md');
    expect(initial.content).toBe('# Hello');

    // Simulate external editor modifying the file with a newer timestamp
    const targetFull = path.join(rootDir, 'draft.md');
    await fs.writeFile(targetFull, '# External edit', 'utf8');
    const bumpedTime = new Date(initial.updatedAt + 5000);
    await fs.utimes(targetFull, bumpedTime, bumpedTime);

    const conflictResult = await writeWorkspaceFile(rootDir, 'draft.md', '# Local edit', {
      expectedUpdatedAt: initial.updatedAt,
    });
    expect(conflictResult.ok).toBe(false);
    if (!conflictResult.ok) {
      expect(conflictResult.reason).toBe('conflict');
    }

    const forcedResult = await writeWorkspaceFile(rootDir, 'draft.md', '# Local edit', {
      expectedUpdatedAt: initial.updatedAt,
      force: true,
    });
    expect(forcedResult.ok).toBe(true);
    expect((await readWorkspaceFile(rootDir, 'draft.md')).content).toBe('# Local edit');
  });

  it('creates and renames files and folders while preserving non-markdown attachments inside folders', async () => {
    await createWorkspaceFolder(rootDir, '', 'book');
    await createWorkspaceFile(rootDir, 'book', 'intro', 'Intro text');
    await fs.writeFile(path.join(rootDir, 'book', 'diagram.png'), 'PNGDATA', 'utf8');

    const renamedFilePath = await renameWorkspaceEntry(rootDir, 'book/intro.md', 'file', 'preface');
    expect(renamedFilePath).toBe('book/preface.md');

    const renamedFolderPath = await renameWorkspaceEntry(
      rootDir,
      'book',
      'directory',
      'manuscript',
    );
    expect(renamedFolderPath).toBe('manuscript');

    expect(await fs.readFile(path.join(rootDir, 'manuscript', 'preface.md'), 'utf8')).toBe(
      'Intro text',
    );
    expect(await fs.readFile(path.join(rootDir, 'manuscript', 'diagram.png'), 'utf8')).toBe(
      'PNGDATA',
    );
  });

  it('delegates deletion to trashItem and blocks path traversal or deleting root', async () => {
    await createWorkspaceFile(rootDir, '', 'temp.md', 'bye');
    const trashMock = vi.fn(async (fullPath: string) => {
      await fs.rm(fullPath, { recursive: true, force: true });
    });

    await trashWorkspaceEntry(rootDir, 'temp.md', trashMock);
    expect(trashMock).toHaveBeenCalledWith(path.join(rootDir, 'temp.md'));

    await expect(trashWorkspaceEntry(rootDir, '', trashMock)).rejects.toThrow();
    expect(() => resolveSafePath(rootDir, '../outside.md')).toThrow();
    expect(() => resolveSafePath(rootDir, 'notes/../../escape.md')).toThrow();
  });

  it('saves pasted images into sibling assets/ with collision-safe names and validates extensions', async () => {
    await createWorkspaceFolder(rootDir, '', 'journal');
    await createWorkspaceFile(rootDir, 'journal', 'entry', '# Entry');

    const bytes1 = new Uint8Array([137, 80, 78, 71]);
    const bytes2 = new Uint8Array([137, 80, 78, 72]);

    const first = await saveWorkspaceImageAsset(rootDir, 'journal/entry.md', bytes1, 'shot.png');
    const second = await saveWorkspaceImageAsset(rootDir, 'journal/entry.md', bytes2, 'shot.png');

    expect(first).toBe('assets/shot.png');
    expect(second).toBe('assets/shot-1.png');

    const saved1 = await fs.readFile(path.join(rootDir, 'journal', 'assets', 'shot.png'));
    const saved2 = await fs.readFile(path.join(rootDir, 'journal', 'assets', 'shot-1.png'));
    expect(Array.from(saved1)).toEqual([137, 80, 78, 71]);
    expect(Array.from(saved2)).toEqual([137, 80, 78, 72]);

    await expect(
      saveWorkspaceImageAsset(rootDir, 'journal/entry.md', bytes1, 'evil.exe'),
    ).rejects.toThrow();
    await expect(
      saveWorkspaceImageAsset(rootDir, '../escape.md', bytes1, 'shot.png'),
    ).rejects.toThrow();
  });

  it('references in-workspace images relatively without copying and copies external images into sibling assets/', async () => {
    await createWorkspaceFolder(rootDir, '', 'notes');
    await createWorkspaceFolder(rootDir, '', 'shared');
    await createWorkspaceFile(rootDir, 'notes', 'post', '# Post');

    const inWorkspaceImg = path.join(rootDir, 'shared', 'diagram.png');
    await fs.writeFile(inWorkspaceImg, Buffer.from([1, 2, 3]));

    const internalRef = await importWorkspaceImageFile(rootDir, 'notes/post.md', inWorkspaceImg);
    expect(internalRef).toBe('../shared/diagram.png');
    await expect(fs.access(path.join(rootDir, 'notes', 'assets'))).rejects.toThrow();

    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'write0-ext-'));
    try {
      const externalImg = path.join(externalDir, 'cover.webp');
      await fs.writeFile(externalImg, Buffer.from([9, 8, 7]));

      const externalRef = await importWorkspaceImageFile(rootDir, 'notes/post.md', externalImg);
      expect(externalRef).toBe('assets/cover.webp');
      const copied = await fs.readFile(path.join(rootDir, 'notes', 'assets', 'cover.webp'));
      expect(Array.from(copied)).toEqual([9, 8, 7]);
    } finally {
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });
});
