import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  BeforeCloseResult,
  DesktopWorkspaceInfo,
  ExternalChangeEvent,
  WorkspaceFileNode,
  WorkspaceFolderNode,
  WorkspaceNode,
  Write0DesktopBridge,
  WriteFileResult,
} from '../utils/workspace/types';

const desktopBridge: Write0DesktopBridge = {
  pickDirectory: () =>
    ipcRenderer.invoke('workspace:pickDirectory') as Promise<DesktopWorkspaceInfo | null>,
  restoreLastDirectory: () =>
    ipcRenderer.invoke('workspace:restoreLastDirectory') as Promise<DesktopWorkspaceInfo | null>,
  listTree: () => ipcRenderer.invoke('workspace:listTree') as Promise<WorkspaceNode[]>,
  readFile: (relativePath: string) =>
    ipcRenderer.invoke('workspace:readFile', relativePath) as Promise<{
      content: string;
      updatedAt: number;
    }>,
  writeFile: (
    relativePath: string,
    content: string,
    options?: { expectedUpdatedAt?: number; force?: boolean },
  ) =>
    ipcRenderer.invoke(
      'workspace:writeFile',
      relativePath,
      content,
      options,
    ) as Promise<WriteFileResult>,
  createFile: (parentPath: string, filename: string, initialContent?: string) =>
    ipcRenderer.invoke(
      'workspace:createFile',
      parentPath,
      filename,
      initialContent,
    ) as Promise<WorkspaceFileNode>,
  createFolder: (parentPath: string, folderName: string) =>
    ipcRenderer.invoke(
      'workspace:createFolder',
      parentPath,
      folderName,
    ) as Promise<WorkspaceFolderNode>,
  renameEntry: (relativePath: string, kind: 'file' | 'directory', newName: string) =>
    ipcRenderer.invoke('workspace:renameEntry', relativePath, kind, newName) as Promise<string>,
  deleteEntry: (relativePath: string, kind: 'file' | 'directory') =>
    ipcRenderer.invoke('workspace:deleteEntry', relativePath, kind) as Promise<void>,
  revealInFolder: (relativePath: string) =>
    ipcRenderer.invoke('workspace:revealInFolder', relativePath) as Promise<void>,
  saveImageAsset: (activeFilePath: string, data: Uint8Array, filename: string) =>
    ipcRenderer.invoke(
      'workspace:saveImageAsset',
      activeFilePath,
      data,
      filename,
    ) as Promise<string>,
  importImageFile: (activeFilePath: string, sourceFilePath: string) =>
    ipcRenderer.invoke(
      'workspace:importImageFile',
      activeFilePath,
      sourceFilePath,
    ) as Promise<string>,
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  isFullScreen: () => ipcRenderer.invoke('window:isFullScreen') as Promise<boolean>,
  setFullScreen: (flag: boolean) =>
    ipcRenderer.invoke('window:setFullScreen', Boolean(flag)) as Promise<boolean>,
  onFullScreenChange: (listener: (isFullScreen: boolean) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, isFullScreen: boolean) => {
      listener(Boolean(isFullScreen));
    };
    ipcRenderer.on('window:fullScreenChanged', wrapped);
    return () => {
      ipcRenderer.removeListener('window:fullScreenChanged', wrapped);
    };
  },
  onExternalChange: (listener: (event: ExternalChangeEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: ExternalChangeEvent) => {
      listener(payload);
    };
    ipcRenderer.on('workspace:externalChange', wrapped);
    return () => {
      ipcRenderer.removeListener('workspace:externalChange', wrapped);
    };
  },
  onBeforeClose: (listener: () => void) => {
    const wrapped = () => {
      listener();
    };
    ipcRenderer.on('workspace:beforeClose', wrapped);
    return () => {
      ipcRenderer.removeListener('workspace:beforeClose', wrapped);
    };
  },
  sendBeforeCloseResult: (result: BeforeCloseResult) => {
    ipcRenderer.send('workspace:beforeCloseResult', result);
  },
};

const currentHref = (globalThis as { location?: { href?: string } }).location?.href;
if (currentHref !== 'about:blank') {
  contextBridge.exposeInMainWorld('write0Desktop', desktopBridge);
}
