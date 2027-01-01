export type SupportedExtension = '.md' | '.markdown' | '.txt';

export interface WorkspaceFolderNode {
  kind: 'directory';
  path: string;
  name: string;
  parentPath: string;
  children: WorkspaceNode[];
}

export interface WorkspaceFileNode {
  kind: 'file';
  path: string;
  name: string;
  title: string;
  extension: SupportedExtension;
  parentPath: string;
  updatedAt: number;
}

export type WorkspaceNode = WorkspaceFolderNode | WorkspaceFileNode;

export type WriteFileResult =
  | { ok: true; updatedAt: number }
  | {
      ok: false;
      reason: 'conflict' | 'not_found' | 'permission' | 'unknown';
      message?: string;
      diskUpdatedAt?: number;
    };

export interface ExternalChangeEvent {
  type: 'tree-changed';
  changedPath?: string;
}

export interface BeforeCloseResult {
  ok: boolean;
  reason?: 'conflict' | 'error';
}

export interface WorkspaceSession {
  rootId: string;
  rootName: string;
  listTree(): Promise<WorkspaceNode[]>;
  readFile(path: string): Promise<{ content: string; updatedAt: number }>;
  writeFile(
    path: string,
    content: string,
    options?: { expectedUpdatedAt?: number; force?: boolean },
  ): Promise<WriteFileResult>;
  createFile(
    parentPath: string,
    filename: string,
    initialContent?: string,
  ): Promise<WorkspaceFileNode>;
  createFolder(parentPath: string, folderName: string): Promise<WorkspaceFolderNode>;
  renameEntry(path: string, kind: 'file' | 'directory', newName: string): Promise<string>;
  deleteEntry(path: string, kind: 'file' | 'directory'): Promise<void>;
  revealInFolder?(path: string): Promise<void>;
  saveImageAsset?(activeFilePath: string, data: Uint8Array, filename: string): Promise<string>;
  importImageFile?(activeFilePath: string, sourceFilePath: string): Promise<string>;
  onExternalChange?(listener: (event: ExternalChangeEvent) => void): () => void;
}

export interface WorkspaceAdapter {
  isSupported(): boolean;
  pickDirectory(): Promise<WorkspaceSession | null>;
  restoreLastDirectory(): Promise<WorkspaceSession | null>;
  onBeforeClose?(handler: () => Promise<BeforeCloseResult>): () => void;
}

export interface DesktopWorkspaceInfo {
  rootId: string;
  rootName: string;
}

export interface Write0DesktopBridge {
  pickDirectory(): Promise<DesktopWorkspaceInfo | null>;
  restoreLastDirectory(): Promise<DesktopWorkspaceInfo | null>;
  listTree(): Promise<WorkspaceNode[]>;
  readFile(path: string): Promise<{ content: string; updatedAt: number }>;
  writeFile(
    path: string,
    content: string,
    options?: { expectedUpdatedAt?: number; force?: boolean },
  ): Promise<WriteFileResult>;
  createFile(
    parentPath: string,
    filename: string,
    initialContent?: string,
  ): Promise<WorkspaceFileNode>;
  createFolder(parentPath: string, folderName: string): Promise<WorkspaceFolderNode>;
  renameEntry(path: string, kind: 'file' | 'directory', newName: string): Promise<string>;
  deleteEntry(path: string, kind: 'file' | 'directory'): Promise<void>;
  revealInFolder(path: string): Promise<void>;
  saveImageAsset(activeFilePath: string, data: Uint8Array, filename: string): Promise<string>;
  importImageFile(activeFilePath: string, sourceFilePath: string): Promise<string>;
  getPathForFile(file: File): string;
  isFullScreen?(): Promise<boolean>;
  setFullScreen?(flag: boolean): Promise<boolean>;
  onFullScreenChange?(listener: (isFullScreen: boolean) => void): () => void;
  onExternalChange(listener: (event: ExternalChangeEvent) => void): () => void;
  onBeforeClose(listener: () => void): () => void;
  sendBeforeCloseResult(result: BeforeCloseResult): void;
}

declare global {
  interface Window {
    write0Desktop?: Write0DesktopBridge;
  }
}
