import {
  ensureDocumentFilename,
  getBaseName,
  getParentPath,
  getSupportedExtension,
  isPathInsidePrefix,
  joinRelativePath,
  normalizeRelativePath,
  remapPathPrefix,
  sortWorkspaceNodes,
  stripDocumentExtension,
  validateEntryName,
} from '../../utils/workspace/pathUtils';
import {
  BeforeCloseResult,
  ExternalChangeEvent,
  WorkspaceAdapter,
  WorkspaceFileNode,
  WorkspaceFolderNode,
  WorkspaceNode,
  WorkspaceSession,
  WriteFileResult,
} from '../../utils/workspace/types';

interface MemoryFileRecord {
  content: string;
  updatedAt: number;
}

export interface MemoryWorkspaceOptions {
  rootId?: string;
  rootName?: string;
  files?: Record<string, string>;
  folders?: string[];
  autoRestore?: boolean;
  supported?: boolean;
}

export class MemoryWorkspaceAdapter implements WorkspaceAdapter {
  readonly rootId: string;
  readonly rootName: string;
  private files = new Map<string, MemoryFileRecord>();
  private folders = new Set<string>();
  private trashedPaths: string[] = [];
  private listeners = new Set<(event: ExternalChangeEvent) => void>();
  private beforeCloseHandlers = new Set<() => Promise<BeforeCloseResult>>();
  private readGate = new Map<string, () => Promise<void>>();
  private writeHook: (() => Promise<void>) | null = null;
  private autoRestore: boolean;
  private supported: boolean;
  private clock = 1000;

  constructor(options: MemoryWorkspaceOptions = {}) {
    this.rootId = options.rootId ?? '/mock-vault';
    this.rootName = options.rootName ?? 'Mock Vault';
    this.autoRestore = options.autoRestore ?? true;
    this.supported = options.supported ?? true;

    for (const folder of options.folders ?? []) {
      this.ensureFolderChain(folder);
    }

    for (const [rawPath, content] of Object.entries(options.files ?? {})) {
      const cleanPath = normalizeRelativePath(rawPath);
      const parent = getParentPath(cleanPath);
      if (parent) this.ensureFolderChain(parent);
      this.files.set(cleanPath, { content, updatedAt: this.nextTick() });
    }
  }

  private nextTick(): number {
    this.clock += 100;
    return this.clock;
  }

  private ensureFolderChain(folderPath: string): void {
    const clean = normalizeRelativePath(folderPath);
    if (!clean) return;
    const parts = clean.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      this.folders.add(parts.slice(0, i).join('/'));
    }
  }

  isSupported(): boolean {
    return this.supported;
  }

  async pickDirectory(): Promise<WorkspaceSession | null> {
    if (!this.supported) return null;
    this.autoRestore = true;
    return this.createSession();
  }

  async restoreLastDirectory(): Promise<WorkspaceSession | null> {
    if (!this.supported || !this.autoRestore) return null;
    return this.createSession();
  }

  onBeforeClose(handler: () => Promise<BeforeCloseResult>): () => void {
    this.beforeCloseHandlers.add(handler);
    return () => {
      this.beforeCloseHandlers.delete(handler);
    };
  }

  async triggerBeforeClose(): Promise<BeforeCloseResult> {
    for (const handler of this.beforeCloseHandlers) {
      const result = await handler();
      if (!result.ok) return result;
    }
    return { ok: true };
  }

  setReadGate(filePath: string, gate: (() => Promise<void>) | null): void {
    const clean = normalizeRelativePath(filePath);
    if (gate) {
      this.readGate.set(clean, gate);
    } else {
      this.readGate.delete(clean);
    }
  }

  setWriteHook(hook: (() => Promise<void>) | null): void {
    this.writeHook = hook;
  }

  getDiskContent(filePath: string): string | undefined {
    return this.files.get(normalizeRelativePath(filePath))?.content;
  }

  getTrashedPaths(): string[] {
    return [...this.trashedPaths];
  }

  simulateExternalEdit(filePath: string, nextContent: string): void {
    const clean = normalizeRelativePath(filePath);
    const parent = getParentPath(clean);
    if (parent) this.ensureFolderChain(parent);
    this.files.set(clean, { content: nextContent, updatedAt: this.nextTick() });
    for (const listener of this.listeners) {
      listener({ type: 'tree-changed', changedPath: clean });
    }
  }

  private buildTreeAt(parentPath: string): WorkspaceNode[] {
    const nodes: WorkspaceNode[] = [];

    for (const folderPath of this.folders) {
      if (getParentPath(folderPath) === parentPath) {
        const folderNode: WorkspaceFolderNode = {
          kind: 'directory',
          path: folderPath,
          name: getBaseName(folderPath),
          parentPath,
          children: this.buildTreeAt(folderPath),
        };
        nodes.push(folderNode);
      }
    }

    for (const [filePath, record] of this.files.entries()) {
      if (getParentPath(filePath) === parentPath) {
        const name = getBaseName(filePath);
        const ext = getSupportedExtension(name);
        if (!ext) continue;
        const fileNode: WorkspaceFileNode = {
          kind: 'file',
          path: filePath,
          name,
          title: stripDocumentExtension(name),
          extension: ext,
          parentPath,
          updatedAt: record.updatedAt,
        };
        nodes.push(fileNode);
      }
    }

    return sortWorkspaceNodes(nodes);
  }

  private createSession(): WorkspaceSession {
    return {
      rootId: this.rootId,
      rootName: this.rootName,

      listTree: async () => this.buildTreeAt(''),

      readFile: async (filePath: string) => {
        const clean = normalizeRelativePath(filePath);
        const gate = this.readGate.get(clean);
        if (gate) {
          await gate();
        }
        const record = this.files.get(clean);
        if (!record) throw new Error(`File not found: ${clean}`);
        return { content: record.content, updatedAt: record.updatedAt };
      },

      writeFile: async (
        filePath: string,
        content: string,
        options?: { expectedUpdatedAt?: number; force?: boolean },
      ): Promise<WriteFileResult> => {
        if (this.writeHook) {
          await this.writeHook();
        }
        const clean = normalizeRelativePath(filePath);
        const existing = this.files.get(clean);
        if (!existing) {
          return { ok: false, reason: 'not_found' };
        }
        if (
          options?.expectedUpdatedAt !== undefined &&
          !options.force &&
          Math.abs(existing.updatedAt - options.expectedUpdatedAt) > 0.5
        ) {
          return { ok: false, reason: 'conflict', diskUpdatedAt: existing.updatedAt };
        }
        const updatedAt = this.nextTick();
        this.files.set(clean, { content, updatedAt });
        return { ok: true, updatedAt };
      },

      createFile: async (parentPath: string, rawFilename: string, initialContent = '') => {
        const err = validateEntryName(rawFilename);
        if (err) throw new Error(err);
        const filename = ensureDocumentFilename(rawFilename, '.md');
        const cleanParent = normalizeRelativePath(parentPath);
        const fullPath = joinRelativePath(cleanParent, filename);
        if (this.files.has(fullPath)) throw new Error(`文件「${filename}」已存在`);
        if (cleanParent) this.ensureFolderChain(cleanParent);
        const updatedAt = this.nextTick();
        this.files.set(fullPath, { content: initialContent, updatedAt });
        return {
          kind: 'file',
          path: fullPath,
          name: filename,
          title: stripDocumentExtension(filename),
          extension: getSupportedExtension(filename) ?? '.md',
          parentPath: cleanParent,
          updatedAt,
        };
      },

      createFolder: async (parentPath: string, rawFolderName: string) => {
        const folderName = rawFolderName.trim();
        const err = validateEntryName(folderName);
        if (err) throw new Error(err);
        const cleanParent = normalizeRelativePath(parentPath);
        const fullPath = joinRelativePath(cleanParent, folderName);
        if (this.folders.has(fullPath)) throw new Error(`文件夹「${folderName}」已存在`);
        this.ensureFolderChain(fullPath);
        return {
          kind: 'directory',
          path: fullPath,
          name: folderName,
          parentPath: cleanParent,
          children: [],
        };
      },

      renameEntry: async (entryPath: string, kind: 'file' | 'directory', rawNewName: string) => {
        const cleanOld = normalizeRelativePath(entryPath);
        const oldName = getBaseName(cleanOld);
        const parent = getParentPath(cleanOld);
        const err = validateEntryName(rawNewName);
        if (err) throw new Error(err);
        const finalName =
          kind === 'file'
            ? ensureDocumentFilename(rawNewName, getSupportedExtension(oldName) ?? '.md')
            : rawNewName.trim();
        const nextPath = joinRelativePath(parent, finalName);
        if (nextPath === cleanOld) return cleanOld;

        if (kind === 'file') {
          if (this.files.has(nextPath)) throw new Error(`「${finalName}」已存在`);
          const record = this.files.get(cleanOld);
          if (!record) throw new Error('文件不存在');
          this.files.delete(cleanOld);
          this.files.set(nextPath, record);
          return nextPath;
        }

        if (this.folders.has(nextPath)) throw new Error(`「${finalName}」已存在`);
        const nextFolders = new Set<string>();
        for (const folder of this.folders) {
          nextFolders.add(remapPathPrefix(folder, cleanOld, nextPath));
        }
        this.folders = nextFolders;

        const nextFiles = new Map<string, MemoryFileRecord>();
        for (const [pathKey, value] of this.files.entries()) {
          nextFiles.set(remapPathPrefix(pathKey, cleanOld, nextPath), value);
        }
        this.files = nextFiles;
        return nextPath;
      },

      deleteEntry: async (entryPath: string, kind: 'file' | 'directory') => {
        const clean = normalizeRelativePath(entryPath);
        this.trashedPaths.push(clean);
        if (kind === 'file') {
          this.files.delete(clean);
          return;
        }
        for (const folder of Array.from(this.folders)) {
          if (isPathInsidePrefix(folder, clean)) {
            this.folders.delete(folder);
          }
        }
        for (const fileKey of Array.from(this.files.keys())) {
          if (isPathInsidePrefix(fileKey, clean)) {
            this.files.delete(fileKey);
          }
        }
      },

      onExternalChange: (listener) => {
        this.listeners.add(listener);
        return () => {
          this.listeners.delete(listener);
        };
      },
    };
  }
}
