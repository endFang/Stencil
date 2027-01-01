import { useCallback, useEffect, useRef, useState } from 'react';
import { ActiveWorkspaceFile, PastedRange, SaveStatus } from '../types';
import {
  findFirstFile,
  findNodeByPath,
  getAncestorPaths,
  getBaseName,
  getChildNamesAtPath,
  getNextUniqueName,
  getParentPath,
  getSupportedExtension,
  isPathInsidePrefix,
  normalizeRelativePath,
  remapPathPrefix,
  stripDocumentExtension,
} from '../utils/workspace/pathUtils';
import { WorkspaceAdapter, WorkspaceNode, WorkspaceSession } from '../utils/workspace/types';
import { readJson, STORAGE_KEYS, writeJson } from '../utils/storageUtils';
import { restoreWorkspacePrefsMap, WorkspaceUiPrefs } from '../utils/stateUtils';

const AUTOSAVE_DEBOUNCE_MS = 400;

function readPrefsForWorkspace(rootId: string): WorkspaceUiPrefs {
  const map = restoreWorkspacePrefsMap(readJson<unknown>(STORAGE_KEYS.workspacePrefs, {}));
  return map[rootId] ?? { expandedFolders: [] };
}

function savePrefsForWorkspace(
  rootId: string,
  updater: (prev: WorkspaceUiPrefs) => WorkspaceUiPrefs,
) {
  const map = restoreWorkspacePrefsMap(readJson<unknown>(STORAGE_KEYS.workspacePrefs, {}));
  const current = map[rootId] ?? { expandedFolders: [] };
  map[rootId] = updater(current);
  writeJson(STORAGE_KEYS.workspacePrefs, map);
}

function formatError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function useWorkspace(adapter: WorkspaceAdapter) {
  const [isSupported] = useState(() => adapter.isSupported());
  const [isInitializing, setIsInitializing] = useState(() => adapter.isSupported());
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [tree, setTree] = useState<WorkspaceNode[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [selectedFolderPath, setSelectedFolderPath] = useState<string>('');
  const [activeFile, setActiveFile] = useState<ActiveWorkspaceFile | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingRenamePath, setPendingRenamePath] = useState<string | null>(null);
  const [pastedRangesByPath, setPastedRangesByPath] = useState<Record<string, PastedRange[]>>({});

  const sessionRef = useRef<WorkspaceSession | null>(null);
  const treeRef = useRef<WorkspaceNode[]>([]);
  const activeFileRef = useRef<ActiveWorkspaceFile | null>(null);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const diskUpdatedAtRef = useRef<number | undefined>(undefined);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<boolean> | null>(null);
  const openSeqRef = useRef(0);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    treeRef.current = tree;
  }, [tree]);

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const persistExpandedFolders = useCallback((rootId: string, nextSet: Set<string>) => {
    savePrefsForWorkspace(rootId, (prev) => ({
      ...prev,
      expandedFolders: Array.from(nextSet),
    }));
  }, []);

  const flushSave = useCallback(
    async (options?: { force?: boolean }): Promise<boolean> => {
      clearSaveTimer();
      while (inFlightSaveRef.current) {
        await inFlightSaveRef.current;
      }

      const currentSession = sessionRef.current;
      const currentFile = activeFileRef.current;
      if (!currentSession || !currentFile) return true;
      if (!dirtyRef.current && !options?.force) return true;
      if (conflictRef.current && !options?.force) return false;

      const targetPath = currentFile.path;
      const contentToWrite = currentFile.content;
      const expectedUpdatedAt = diskUpdatedAtRef.current;

      setSaveStatus('saving');

      const runSave = (async () => {
        const result = await currentSession.writeFile(targetPath, contentToWrite, {
          expectedUpdatedAt,
          force: options?.force,
        });

        if (result.ok) {
          if (activeFileRef.current?.path === targetPath) {
            diskUpdatedAtRef.current = result.updatedAt;
            const hasNewerLocalEdits = activeFileRef.current.content !== contentToWrite;
            conflictRef.current = false;
            if (!hasNewerLocalEdits) {
              dirtyRef.current = false;
              setSaveStatus('saved');
            } else {
              setSaveStatus('dirty');
            }
            setActiveFile((prev) =>
              prev && prev.path === targetPath ? { ...prev, updatedAt: result.updatedAt } : prev,
            );
          }
          setWorkspaceError((prev) => (prev ? null : prev));
          return true;
        }

        if (activeFileRef.current?.path === targetPath) {
          if (result.reason === 'conflict') {
            conflictRef.current = true;
            setSaveStatus('conflict');
          } else {
            setSaveStatus('error');
            setWorkspaceError(
              result.reason === 'not_found'
                ? '原文件在磁盘上已被移除或重命名，自动保存失败。'
                : result.reason === 'permission'
                  ? '没有写入该文件的权限，自动保存失败。'
                  : (result.message ?? '保存文件时发生错误，请重试。'),
            );
          }
        }
        return false;
      })();

      inFlightSaveRef.current = runSave;
      try {
        return await runSave;
      } finally {
        if (inFlightSaveRef.current === runSave) {
          inFlightSaveRef.current = null;
        }
      }
    },
    [clearSaveTimer],
  );

  const openFileFromSession = useCallback(
    async (targetSession: WorkspaceSession, filePath: string, nextTree?: WorkspaceNode[]) => {
      const reqId = ++openSeqRef.current;
      const cleanPath = normalizeRelativePath(filePath);
      const { content, updatedAt } = await targetSession.readFile(cleanPath);
      if (reqId !== openSeqRef.current || sessionRef.current !== targetSession) {
        return;
      }
      const fileName = getBaseName(cleanPath);
      const extension = getSupportedExtension(fileName) ?? '.md';

      const nextActive: ActiveWorkspaceFile = {
        path: cleanPath,
        name: fileName,
        title: stripDocumentExtension(fileName),
        extension,
        content,
        updatedAt,
        reloadVersion: (activeFileRef.current?.reloadVersion ?? 0) + 1,
      };

      activeFileRef.current = nextActive;
      diskUpdatedAtRef.current = updatedAt;
      dirtyRef.current = false;
      conflictRef.current = false;

      setActiveFile(nextActive);
      setSaveStatus('saved');
      setWorkspaceError(null);
      setSelectedFolderPath(getParentPath(cleanPath));

      const ancestors = getAncestorPaths(cleanPath);
      if (ancestors.length > 0) {
        setExpandedFolders((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const ancestor of ancestors) {
            if (!next.has(ancestor)) {
              next.add(ancestor);
              changed = true;
            }
          }
          if (changed) {
            persistExpandedFolders(targetSession.rootId, next);
          }
          return changed ? next : prev;
        });
      }

      savePrefsForWorkspace(targetSession.rootId, (prev) => ({
        ...prev,
        lastFilePath: cleanPath,
      }));

      if (nextTree) {
        treeRef.current = nextTree;
        setTree(nextTree);
      }
    },
    [persistExpandedFolders],
  );

  const loadSession = useCallback(
    async (nextSession: WorkspaceSession) => {
      const loadSeq = ++openSeqRef.current;
      clearSaveTimer();
      sessionRef.current = nextSession;
      setSession(nextSession);
      setWorkspaceError(null);
      setPendingRenamePath(null);
      setPastedRangesByPath({});

      const prefs = readPrefsForWorkspace(nextSession.rootId);
      setExpandedFolders(new Set(prefs.expandedFolders));

      const nextTree = await nextSession.listTree();
      if (loadSeq !== openSeqRef.current || sessionRef.current !== nextSession) {
        return;
      }
      treeRef.current = nextTree;
      setTree(nextTree);

      let initialFilePath: string | null = null;
      if (prefs.lastFilePath) {
        const rememberedNode = findNodeByPath(nextTree, prefs.lastFilePath);
        if (rememberedNode && rememberedNode.kind === 'file') {
          initialFilePath = rememberedNode.path;
        }
      }
      if (!initialFilePath) {
        const firstFile = findFirstFile(nextTree);
        if (firstFile) initialFilePath = firstFile.path;
      }

      if (initialFilePath) {
        await openFileFromSession(nextSession, initialFilePath, nextTree);
      } else {
        activeFileRef.current = null;
        diskUpdatedAtRef.current = undefined;
        dirtyRef.current = false;
        conflictRef.current = false;
        setActiveFile(null);
        setSelectedFolderPath('');
        setSaveStatus('saved');
      }
    },
    [clearSaveTimer, openFileFromSession],
  );

  // Auto-restore last workspace on startup
  useEffect(() => {
    if (!adapter.isSupported()) {
      setIsInitializing(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const restored = await adapter.restoreLastDirectory();
        if (!cancelled && restored) {
          await loadSession(restored);
        }
      } catch (error) {
        if (!cancelled) {
          setWorkspaceError(formatError(error, '恢复上次文件夹失败'));
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [adapter, loadSession]);

  const refreshTree = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (!currentSession) return;
    const refreshSeq = openSeqRef.current;
    setIsRefreshing(true);
    try {
      const nextTree = await currentSession.listTree();
      if (sessionRef.current !== currentSession) return;
      treeRef.current = nextTree;
      setTree(nextTree);

      const currentFile = activeFileRef.current;
      if (currentFile && refreshSeq === openSeqRef.current) {
        const node = findNodeByPath(nextTree, currentFile.path);
        if (!node || node.kind !== 'file') {
          if (!dirtyRef.current) {
            const fallback = findFirstFile(nextTree);
            if (fallback) {
              await openFileFromSession(currentSession, fallback.path, nextTree);
            } else {
              activeFileRef.current = null;
              diskUpdatedAtRef.current = undefined;
              setActiveFile(null);
              setSaveStatus('saved');
            }
          }
          return;
        }

        const diskChanged =
          diskUpdatedAtRef.current !== undefined &&
          Math.abs(node.updatedAt - diskUpdatedAtRef.current) > 0.5;

        if (diskChanged) {
          if (!dirtyRef.current) {
            const { content, updatedAt } = await currentSession.readFile(currentFile.path);
            if (
              refreshSeq === openSeqRef.current &&
              sessionRef.current === currentSession &&
              activeFileRef.current?.path === currentFile.path &&
              !dirtyRef.current
            ) {
              diskUpdatedAtRef.current = updatedAt;
              if (content !== activeFileRef.current.content) {
                const reloaded: ActiveWorkspaceFile = {
                  ...activeFileRef.current,
                  content,
                  updatedAt,
                  reloadVersion: activeFileRef.current.reloadVersion + 1,
                };
                activeFileRef.current = reloaded;
                setActiveFile(reloaded);
              }
            }
          } else {
            conflictRef.current = true;
            setSaveStatus('conflict');
          }
        }
      }
    } catch (error) {
      setWorkspaceError(formatError(error, '刷新目录失败'));
    } finally {
      setIsRefreshing(false);
    }
  }, [openFileFromSession]);

  // Subscribe to external file system changes from Electron main process
  useEffect(() => {
    if (!session?.onExternalChange) return;
    return session.onExternalChange(() => {
      void refreshTree();
    });
  }, [session, refreshTree]);

  // Flush pending saves before Electron closes the window
  useEffect(() => {
    if (!adapter.onBeforeClose) return;
    return adapter.onBeforeClose(async () => {
      if (!sessionRef.current || !activeFileRef.current) {
        return { ok: true };
      }
      if (conflictRef.current) {
        return { ok: false, reason: 'conflict' };
      }
      const saved = await flushSave();
      if (saved) return { ok: true };
      return { ok: false, reason: conflictRef.current ? 'conflict' : 'error' };
    });
  }, [adapter, flushSave]);

  // Flush pending saves when the window hides (and on unload when no desktop beforeClose hook exists)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushSave();
      }
    };
    const handlePageHide = () => {
      void flushSave();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const hasDesktopCloseHook = Boolean(adapter.onBeforeClose);
    if (!hasDesktopCloseHook) {
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handlePageHide);
    }
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (!hasDesktopCloseHook) {
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handlePageHide);
      }
      clearSaveTimer();
    };
  }, [adapter, flushSave, clearSaveTimer]);

  const openDirectory = useCallback(async () => {
    try {
      if (sessionRef.current && dirtyRef.current) {
        const saved = await flushSave();
        if (!saved) return;
      }
      const picked = await adapter.pickDirectory();
      if (!picked) return;
      await loadSession(picked);
    } catch (error) {
      setWorkspaceError(formatError(error, '打开文件夹失败'));
    }
  }, [adapter, flushSave, loadSession]);

  const selectFile = useCallback(
    async (filePath: string) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;
      const cleanPath = normalizeRelativePath(filePath);
      if (activeFileRef.current?.path === cleanPath) return;

      if (dirtyRef.current) {
        const saved = await flushSave();
        if (!saved) return;
      }

      try {
        await openFileFromSession(currentSession, cleanPath);
      } catch (error) {
        setWorkspaceError(formatError(error, '读取文件失败'));
      }
    },
    [flushSave, openFileFromSession],
  );

  const toggleFolder = useCallback(
    (folderPath: string) => {
      const cleanPath = normalizeRelativePath(folderPath);
      setSelectedFolderPath(cleanPath);
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        if (next.has(cleanPath)) {
          next.delete(cleanPath);
        } else {
          next.add(cleanPath);
        }
        if (sessionRef.current) {
          persistExpandedFolders(sessionRef.current.rootId, next);
        }
        return next;
      });
    },
    [persistExpandedFolders],
  );

  const updateActiveContent = useCallback(
    (filePath: string, nextContent: string, options?: { clearPastedRanges?: boolean }) => {
      const current = activeFileRef.current;
      if (!current || current.path !== filePath) return;
      if (current.content === nextContent) return;

      const updated: ActiveWorkspaceFile = {
        ...current,
        content: nextContent,
      };
      activeFileRef.current = updated;
      dirtyRef.current = true;
      setActiveFile(updated);

      if (options?.clearPastedRanges) {
        setPastedRangesByPath((prev) =>
          prev[filePath]?.length ? { ...prev, [filePath]: [] } : prev,
        );
      }

      if (!conflictRef.current) {
        setSaveStatus('dirty');
        clearSaveTimer();
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null;
          void flushSave();
        }, AUTOSAVE_DEBOUNCE_MS);
      }
    },
    [clearSaveTimer, flushSave],
  );

  const updatePastedRanges = useCallback((filePath: string, ranges: PastedRange[]) => {
    setPastedRangesByPath((prev) => ({
      ...prev,
      [filePath]: ranges,
    }));
  }, []);

  const reloadActiveFileFromDisk = useCallback(async () => {
    const currentSession = sessionRef.current;
    const currentFile = activeFileRef.current;
    if (!currentSession || !currentFile) return;

    clearSaveTimer();
    try {
      const { content, updatedAt } = await currentSession.readFile(currentFile.path);
      const reloaded: ActiveWorkspaceFile = {
        ...currentFile,
        content,
        updatedAt,
        reloadVersion: currentFile.reloadVersion + 1,
      };
      activeFileRef.current = reloaded;
      diskUpdatedAtRef.current = updatedAt;
      dirtyRef.current = false;
      conflictRef.current = false;
      setActiveFile(reloaded);
      setSaveStatus('saved');
      setWorkspaceError(null);
    } catch (error) {
      setWorkspaceError(formatError(error, '重新加载文件失败'));
    }
  }, [clearSaveTimer]);

  const overwriteActiveFileToDisk = useCallback(async () => {
    await flushSave({ force: true });
  }, [flushSave]);

  const createFile = useCallback(
    async (parentPath?: string) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return null;

      if (dirtyRef.current) {
        const saved = await flushSave();
        if (!saved) return null;
      }

      const targetParent = normalizeRelativePath(parentPath ?? selectedFolderPath);
      try {
        const existingNames = getChildNamesAtPath(treeRef.current, targetParent);
        const uniqueName = getNextUniqueName(existingNames, 'Untitled', '.md');
        const created = await currentSession.createFile(targetParent, uniqueName, '');
        const nextTree = await currentSession.listTree();

        if (targetParent) {
          setExpandedFolders((prev) => {
            const next = new Set(prev);
            for (const ancestor of [...getAncestorPaths(targetParent), targetParent]) {
              next.add(ancestor);
            }
            persistExpandedFolders(currentSession.rootId, next);
            return next;
          });
        }

        await openFileFromSession(currentSession, created.path, nextTree);
        setPendingRenamePath(created.path);
        return created;
      } catch (error) {
        setWorkspaceError(formatError(error, '新建文章失败'));
        return null;
      }
    },
    [flushSave, openFileFromSession, persistExpandedFolders, selectedFolderPath],
  );

  const createFolder = useCallback(
    async (parentPath?: string) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return null;

      const targetParent = normalizeRelativePath(parentPath ?? selectedFolderPath);
      try {
        const existingNames = getChildNamesAtPath(treeRef.current, targetParent);
        const uniqueName = getNextUniqueName(existingNames, 'New Folder');
        const created = await currentSession.createFolder(targetParent, uniqueName);
        const nextTree = await currentSession.listTree();
        treeRef.current = nextTree;
        setTree(nextTree);
        setSelectedFolderPath(created.path);

        setExpandedFolders((prev) => {
          const next = new Set(prev);
          if (targetParent) {
            for (const ancestor of [...getAncestorPaths(targetParent), targetParent]) {
              next.add(ancestor);
            }
          }
          next.add(created.path);
          persistExpandedFolders(currentSession.rootId, next);
          return next;
        });

        setPendingRenamePath(created.path);
        setWorkspaceError(null);
        return created;
      } catch (error) {
        setWorkspaceError(formatError(error, '新建文件夹失败'));
        return null;
      }
    },
    [persistExpandedFolders, selectedFolderPath],
  );

  const renameEntry = useCallback(
    async (entryPath: string, kind: 'file' | 'directory', newName: string): Promise<boolean> => {
      const currentSession = sessionRef.current;
      if (!currentSession) return false;

      const cleanOldPath = normalizeRelativePath(entryPath);
      const activeIsAffected =
        activeFileRef.current !== null &&
        isPathInsidePrefix(activeFileRef.current.path, cleanOldPath);

      if (activeIsAffected && dirtyRef.current) {
        const saved = await flushSave();
        if (!saved) return false;
      }

      try {
        const nextPath = await currentSession.renameEntry(cleanOldPath, kind, newName);
        const nextTree = await currentSession.listTree();
        treeRef.current = nextTree;
        setTree(nextTree);

        if (nextPath !== cleanOldPath) {
          setExpandedFolders((prev) => {
            const next = new Set<string>();
            for (const folder of prev) {
              next.add(remapPathPrefix(folder, cleanOldPath, nextPath));
            }
            persistExpandedFolders(currentSession.rootId, next);
            return next;
          });

          setSelectedFolderPath((prev) => remapPathPrefix(prev, cleanOldPath, nextPath));

          setPastedRangesByPath((prev) => {
            const next: Record<string, PastedRange[]> = {};
            for (const [key, value] of Object.entries(prev)) {
              next[remapPathPrefix(key, cleanOldPath, nextPath)] = value;
            }
            return next;
          });

          if (activeIsAffected && activeFileRef.current) {
            const remappedActivePath = remapPathPrefix(
              activeFileRef.current.path,
              cleanOldPath,
              nextPath,
            );
            const nextFileName = getBaseName(remappedActivePath);
            const updatedActive: ActiveWorkspaceFile = {
              ...activeFileRef.current,
              path: remappedActivePath,
              name: nextFileName,
              title: stripDocumentExtension(nextFileName),
              extension: getSupportedExtension(nextFileName) ?? activeFileRef.current.extension,
            };
            activeFileRef.current = updatedActive;
            setActiveFile(updatedActive);
            savePrefsForWorkspace(currentSession.rootId, (prev) => ({
              ...prev,
              lastFilePath: remappedActivePath,
            }));
          }
        }

        setPendingRenamePath(null);
        setWorkspaceError(null);
        return true;
      } catch (error) {
        setWorkspaceError(formatError(error, '重命名失败'));
        return false;
      }
    },
    [flushSave, persistExpandedFolders],
  );

  const deleteEntry = useCallback(
    async (entryPath: string, kind: 'file' | 'directory') => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;

      const cleanPath = normalizeRelativePath(entryPath);
      const activeIsAffected =
        activeFileRef.current !== null && isPathInsidePrefix(activeFileRef.current.path, cleanPath);

      if (activeIsAffected) {
        clearSaveTimer();
        while (inFlightSaveRef.current) {
          await inFlightSaveRef.current;
        }
      }

      try {
        await currentSession.deleteEntry(cleanPath, kind);
        const nextTree = await currentSession.listTree();
        treeRef.current = nextTree;
        setTree(nextTree);

        setExpandedFolders((prev) => {
          const next = new Set<string>();
          for (const folder of prev) {
            if (!isPathInsidePrefix(folder, cleanPath)) {
              next.add(folder);
            }
          }
          persistExpandedFolders(currentSession.rootId, next);
          return next;
        });

        setSelectedFolderPath((prev) =>
          isPathInsidePrefix(prev, cleanPath) ? getParentPath(cleanPath) : prev,
        );

        if (activeIsAffected) {
          const fallback = findFirstFile(nextTree);
          if (fallback) {
            await openFileFromSession(currentSession, fallback.path, nextTree);
          } else {
            activeFileRef.current = null;
            diskUpdatedAtRef.current = undefined;
            dirtyRef.current = false;
            conflictRef.current = false;
            setActiveFile(null);
            setSaveStatus('saved');
            savePrefsForWorkspace(currentSession.rootId, (prev) => ({
              ...prev,
              lastFilePath: undefined,
            }));
          }
        }

        setWorkspaceError(null);
      } catch (error) {
        setWorkspaceError(formatError(error, '移入回收站失败'));
      }
    },
    [clearSaveTimer, openFileFromSession, persistExpandedFolders],
  );

  const revealInFolder = useCallback(async (relativePath = '') => {
    const currentSession = sessionRef.current;
    if (!currentSession?.revealInFolder) return;
    try {
      await currentSession.revealInFolder(relativePath);
    } catch (error) {
      setWorkspaceError(formatError(error, '无法在资源管理器中显示'));
    }
  }, []);

  return {
    isSupported,
    isInitializing,
    session,
    tree,
    expandedFolders,
    selectedFolderPath,
    activeFile,
    saveStatus,
    workspaceError,
    isRefreshing,
    pendingRenamePath,
    activePastedRanges: activeFile ? (pastedRangesByPath[activeFile.path] ?? []) : [],
    clearWorkspaceError: useCallback(() => setWorkspaceError(null), []),
    clearPendingRename: useCallback(() => setPendingRenamePath(null), []),
    openDirectory,
    refreshTree,
    selectFile,
    toggleFolder,
    updateActiveContent,
    updatePastedRanges,
    flushSave,
    reloadActiveFileFromDisk,
    overwriteActiveFileToDisk,
    createFile,
    createFolder,
    renameEntry,
    deleteEntry,
    revealInFolder,
  };
}
