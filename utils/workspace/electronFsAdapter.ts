import {
  DesktopWorkspaceInfo,
  ExternalChangeEvent,
  WorkspaceAdapter,
  WorkspaceSession,
  Write0DesktopBridge,
} from './types';

function createDesktopSession(
  bridge: Write0DesktopBridge,
  info: DesktopWorkspaceInfo,
): WorkspaceSession {
  return {
    rootId: info.rootId,
    rootName: info.rootName,
    listTree: () => bridge.listTree(),
    readFile: (path) => bridge.readFile(path),
    writeFile: (path, content, options) => bridge.writeFile(path, content, options),
    createFile: (parentPath, filename, initialContent) =>
      bridge.createFile(parentPath, filename, initialContent),
    createFolder: (parentPath, folderName) => bridge.createFolder(parentPath, folderName),
    renameEntry: (path, kind, newName) => bridge.renameEntry(path, kind, newName),
    deleteEntry: (path, kind) => bridge.deleteEntry(path, kind),
    revealInFolder: (path) => bridge.revealInFolder(path),
    saveImageAsset: (activeFilePath, data, filename) =>
      bridge.saveImageAsset(activeFilePath, data, filename),
    importImageFile: (activeFilePath, sourceFilePath) =>
      bridge.importImageFile(activeFilePath, sourceFilePath),
    onExternalChange: (listener: (event: ExternalChangeEvent) => void) =>
      bridge.onExternalChange(listener),
  };
}

export function createElectronWorkspaceAdapter(): WorkspaceAdapter {
  const getBridge = (): Write0DesktopBridge | undefined =>
    typeof window !== 'undefined' ? window.write0Desktop : undefined;

  return {
    isSupported() {
      return Boolean(getBridge());
    },

    async pickDirectory() {
      const bridge = getBridge();
      if (!bridge) return null;
      const info = await bridge.pickDirectory();
      return info ? createDesktopSession(bridge, info) : null;
    },

    async restoreLastDirectory() {
      const bridge = getBridge();
      if (!bridge) return null;
      const info = await bridge.restoreLastDirectory();
      return info ? createDesktopSession(bridge, info) : null;
    },

    onBeforeClose(handler) {
      const bridge = getBridge();
      if (!bridge) return () => {};
      return bridge.onBeforeClose(() => {
        void handler()
          .then((result) => bridge.sendBeforeCloseResult(result))
          .catch(() => bridge.sendBeforeCloseResult({ ok: false, reason: 'error' }));
      });
    },
  };
}

export const defaultWorkspaceAdapter: WorkspaceAdapter = createElectronWorkspaceAdapter();
