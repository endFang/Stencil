import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
} from './workspaceService';
import { isSupportedImageExtension } from '../utils/assetUtils';
import type {
  BeforeCloseResult,
  DesktopWorkspaceInfo,
  ExternalChangeEvent,
} from '../utils/workspace/types';
import { normalizeRelativePath } from '../utils/workspace/pathUtils';

const ASSET_SCHEME = 'stencil-asset';

protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

interface PersistedWorkspaceState {
  lastWorkspacePath?: string;
}

let mainWindow: BrowserWindow | null = null;
let activeRootDir: string | null = null;
let directoryWatcher: fs.FSWatcher | null = null;
let watchDebounceTimer: NodeJS.Timeout | null = null;
let suppressWatcherUntil = 0;

function getStateFilePath(): string {
  return path.join(app.getPath('userData'), 'workspace-state.json');
}

async function readSavedWorkspacePath(): Promise<string | null> {
  try {
    const raw = await fsp.readFile(getStateFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as PersistedWorkspaceState;
    if (typeof parsed.lastWorkspacePath === 'string' && parsed.lastWorkspacePath.length > 0) {
      return parsed.lastWorkspacePath;
    }
  } catch {
    // Missing or unreadable state file simply means no saved workspace yet.
  }
  return null;
}

async function saveWorkspacePath(rootDir: string | null): Promise<void> {
  try {
    const payload: PersistedWorkspaceState = rootDir ? { lastWorkspacePath: rootDir } : {};
    await fsp.mkdir(app.getPath('userData'), { recursive: true });
    await fsp.writeFile(getStateFilePath(), JSON.stringify(payload, null, 2), 'utf8');
  } catch (error) {
    console.error('Failed to persist workspace state:', error);
  }
}

function stopDirectoryWatcher(): void {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
    watchDebounceTimer = null;
  }
  if (directoryWatcher) {
    directoryWatcher.close();
    directoryWatcher = null;
  }
}

function sendToWindow(win: BrowserWindow | null, channel: string, ...args: unknown[]): boolean {
  if (!win || win.isDestroyed()) return false;
  const wc = win.webContents;
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return false;
  const frame = wc.mainFrame;
  if (!frame || frame.isDestroyed() || frame.detached) return false;
  try {
    frame.send(channel, ...args);
    return true;
  } catch {
    return false;
  }
}

function startDirectoryWatcher(rootDir: string): void {
  stopDirectoryWatcher();
  try {
    directoryWatcher = fs.watch(rootDir, { recursive: true }, (_eventType, filename) => {
      if (Date.now() < suppressWatcherUntil) return;
      const changedPath =
        typeof filename === 'string' ? normalizeRelativePath(filename) : undefined;
      if (changedPath && changedPath.split('/').some((seg) => seg.startsWith('.'))) {
        return;
      }

      if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
      watchDebounceTimer = setTimeout(() => {
        watchDebounceTimer = null;
        const payload: ExternalChangeEvent = {
          type: 'tree-changed',
          changedPath,
        };
        sendToWindow(mainWindow, 'workspace:externalChange', payload);
      }, 300);
    });
    directoryWatcher.on('error', (error) => {
      console.warn('Directory watcher error:', error);
      stopDirectoryWatcher();
    });
  } catch (error) {
    // On platforms or network drives where recursive watch is unsupported, manual refresh still works.
    console.warn('Directory watcher unavailable:', error);
  }
}

function markInternalMutation(): void {
  suppressWatcherUntil = Date.now() + 600;
}

function toWorkspaceInfo(rootDir: string): DesktopWorkspaceInfo {
  const resolved = path.resolve(rootDir);
  const rootName = path.basename(resolved) || resolved;
  return {
    rootId: resolved,
    rootName,
  };
}

function activateWorkspace(rootDir: string): DesktopWorkspaceInfo {
  activeRootDir = path.resolve(rootDir);
  startDirectoryWatcher(activeRootDir);
  return toWorkspaceInfo(activeRootDir);
}

function requireActiveRoot(): string {
  if (!activeRootDir) {
    throw new Error('尚未打开本地文件夹');
  }
  return activeRootDir;
}

function createMainWindow(): BrowserWindow {
  const iconCandidates = [
    path.join(__dirname, '../dist/web-app-manifest-512x512.png'),
    path.join(__dirname, '../public/web-app-manifest-512x512.png'),
  ];
  const windowIcon = iconCandidates.find((candidate) => fs.existsSync(candidate));

  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 520,
    title: 'Stencil',
    icon: windowIcon,
    autoHideMenuBar: true,
    backgroundColor: '#fbfbfd',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('enter-full-screen', () => {
    sendToWindow(win, 'window:fullScreenChanged', true);
  });

  win.on('leave-full-screen', () => {
    sendToWindow(win, 'window:fullScreenChanged', false);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            preload: undefined,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const appOrigin = devServerUrl ? new URL(devServerUrl).origin : null;
  const appEntryUrl = devServerUrl
    ? null
    : pathToFileURL(path.join(__dirname, '../dist/index.html')).href;

  win.webContents.on('will-navigate', (event, url) => {
    if (appOrigin && url.startsWith(appOrigin)) return;
    if (appEntryUrl && url === appEntryUrl) return;
    event.preventDefault();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
  });

  let rendererReady = false;
  let closeConfirmed = false;
  let closeInProgress = false;
  let pendingCloseCleanup: (() => void) | null = null;

  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
  });
  win.webContents.on('render-process-gone', () => {
    rendererReady = false;
  });

  win.on('close', (event) => {
    if (closeConfirmed) {
      stopDirectoryWatcher();
      return;
    }
    const wc = win.webContents;
    const frame = !wc.isDestroyed() && !wc.isCrashed() ? wc.mainFrame : null;
    if (!rendererReady || !frame || frame.isDestroyed() || frame.detached) {
      stopDirectoryWatcher();
      return;
    }
    event.preventDefault();
    if (closeInProgress) return;
    closeInProgress = true;

    const finishClose = async (result: BeforeCloseResult) => {
      if (win.isDestroyed()) return;
      if (!result.ok) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'warning',
          buttons: ['Discard and Close', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          title: 'Unsaved Changes',
          message:
            result.reason === 'conflict'
              ? 'This file changed on disk outside Stencil.'
              : 'Your latest edits could not be saved.',
          detail: 'If you close now, unsaved changes will be lost.',
        });
        if (response !== 0) {
          closeInProgress = false;
          return;
        }
      }
      closeConfirmed = true;
      stopDirectoryWatcher();
      if (!win.isDestroyed()) {
        win.close();
      }
    };

    let settled = false;
    const cleanup = () => {
      clearTimeout(timeout);
      ipcMain.removeListener('workspace:beforeCloseResult', onResult);
      pendingCloseCleanup = null;
    };

    const onResult = (ipcEvent: Electron.IpcMainEvent, payload: BeforeCloseResult) => {
      if (ipcEvent.sender !== win.webContents || settled) return;
      settled = true;
      cleanup();
      void finishClose(payload);
    };

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      void finishClose({ ok: true });
    }, 3000);

    pendingCloseCleanup = cleanup;
    ipcMain.on('workspace:beforeCloseResult', onResult);
    if (!sendToWindow(win, 'workspace:beforeClose')) {
      settled = true;
      cleanup();
      void finishClose({ ok: true });
    }
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  win.on('closed', () => {
    pendingCloseCleanup?.();
    if (mainWindow === win) {
      stopDirectoryWatcher();
      mainWindow = null;
    }
  });

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('workspace:pickDirectory', async () => {
    const dialogOptions: Electron.OpenDialogOptions = {
      title: '选择写作文件夹',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const chosen = result.filePaths[0];
    await saveWorkspacePath(chosen);
    return activateWorkspace(chosen);
  });

  ipcMain.handle('workspace:restoreLastDirectory', async () => {
    const saved = await readSavedWorkspacePath();
    if (!saved) return null;
    try {
      const stat = await fsp.stat(saved);
      if (!stat.isDirectory()) {
        await saveWorkspacePath(null);
        return null;
      }
      return activateWorkspace(saved);
    } catch {
      await saveWorkspacePath(null);
      return null;
    }
  });

  ipcMain.handle('workspace:listTree', async () => {
    return listWorkspaceTree(requireActiveRoot());
  });

  ipcMain.handle('workspace:readFile', async (_event, relativePath: string) => {
    return readWorkspaceFile(requireActiveRoot(), relativePath);
  });

  ipcMain.handle(
    'workspace:writeFile',
    async (
      _event,
      relativePath: string,
      content: string,
      options?: { expectedUpdatedAt?: number; force?: boolean },
    ) => {
      markInternalMutation();
      return writeWorkspaceFile(requireActiveRoot(), relativePath, content, options);
    },
  );

  ipcMain.handle(
    'workspace:createFile',
    async (_event, parentPath: string, filename: string, initialContent?: string) => {
      markInternalMutation();
      return createWorkspaceFile(requireActiveRoot(), parentPath, filename, initialContent);
    },
  );

  ipcMain.handle(
    'workspace:createFolder',
    async (_event, parentPath: string, folderName: string) => {
      markInternalMutation();
      return createWorkspaceFolder(requireActiveRoot(), parentPath, folderName);
    },
  );

  ipcMain.handle(
    'workspace:renameEntry',
    async (_event, relativePath: string, kind: 'file' | 'directory', newName: string) => {
      markInternalMutation();
      return renameWorkspaceEntry(requireActiveRoot(), relativePath, kind, newName);
    },
  );

  ipcMain.handle(
    'workspace:deleteEntry',
    async (_event, relativePath: string, _kind: 'file' | 'directory') => {
      markInternalMutation();
      await trashWorkspaceEntry(requireActiveRoot(), relativePath, (fullPath) =>
        shell.trashItem(fullPath),
      );
    },
  );

  ipcMain.handle('workspace:revealInFolder', async (_event, relativePath: string) => {
    const fullPath = resolveSafePath(requireActiveRoot(), relativePath);
    if (!normalizeRelativePath(relativePath)) {
      await shell.openPath(fullPath);
    } else {
      shell.showItemInFolder(fullPath);
    }
  });

  ipcMain.handle(
    'workspace:saveImageAsset',
    async (_event, activeFilePath: string, data: Uint8Array, filename: string) => {
      markInternalMutation();
      return saveWorkspaceImageAsset(requireActiveRoot(), activeFilePath, data, filename);
    },
  );

  ipcMain.handle(
    'workspace:importImageFile',
    async (_event, activeFilePath: string, sourceFilePath: string) => {
      markInternalMutation();
      return importWorkspaceImageFile(requireActiveRoot(), activeFilePath, sourceFilePath);
    },
  );

  ipcMain.handle('window:isFullScreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    return Boolean(win && !win.isDestroyed() && win.isFullScreen());
  });

  ipcMain.handle('window:setFullScreen', (event, flag: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return false;
    const target = Boolean(flag);
    if (win.isFullScreen() !== target) {
      win.setFullScreen(target);
    }
    return win.isFullScreen();
  });
}

function registerAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    if (!activeRootDir) {
      return new Response('Workspace not open', { status: 404 });
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(request.url);
    } catch {
      return new Response('Invalid URL', { status: 400 });
    }
    if (parsedUrl.hostname !== 'workspace') {
      return new Response('Forbidden host', { status: 403 });
    }

    const decodedSegments = parsedUrl.pathname
      .split('/')
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
    const relativePath = decodedSegments.join('/');
    if (!relativePath || !isSupportedImageExtension(decodedSegments[decodedSegments.length - 1])) {
      return new Response('Forbidden asset', { status: 403 });
    }

    try {
      const fullPath = resolveSafePath(activeRootDir, relativePath);
      const [realRoot, realTarget] = await Promise.all([
        fsp.realpath(activeRootDir),
        fsp.realpath(fullPath),
      ]);
      const rel = path.relative(realRoot, realTarget);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return new Response('Forbidden path', { status: 403 });
      }
      return net.fetch(pathToFileURL(realTarget).href);
    } catch {
      return new Response('Asset not found', { status: 404 });
    }
  });
}

function registerYouTubeRefererFix(): void {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: ['https://www.youtube-nocookie.com/*', 'https://www.youtube.com/*'],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      const existingReferer = headers.Referer ?? headers.referer;
      if (
        !existingReferer ||
        existingReferer.startsWith('file://') ||
        existingReferer.startsWith('http://localhost') ||
        existingReferer.startsWith('http://127.0.0.1')
      ) {
        headers.Referer = 'https://www.youtube-nocookie.com/';
      }
      callback({ requestHeaders: headers });
    },
  );
}

app.whenReady().then(() => {
  registerAssetProtocol();
  registerYouTubeRefererFix();
  registerIpcHandlers();
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopDirectoryWatcher();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
