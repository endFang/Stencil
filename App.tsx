import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { Sidebar } from './components/Sidebar';
import { Editor } from './components/Editor';
import { WysiwygEditor } from './components/WysiwygEditor';
import { WorkspaceWelcome } from './components/WorkspaceWelcome';
import { exportToText } from './utils/downloadUtils';
import { AppSettings, PastedRange, SaveStatus } from './types';
import {
  Eye,
  Code2,
  FileText,
  TextSearch,
  Moon,
  Sun,
  PanelLeft,
  Share,
  ClipboardPen,
  AlignCenter,
  FilePlus,
  AlertTriangle,
  FileCode2,
  Printer,
  FileDown,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { Tooltip } from './components/Tooltip';
import { HelpModal } from './components/HelpModal';
import { ConfirmModal } from './components/ConfirmModal';
import { readJson, SaveResult, STORAGE_KEYS, StorageKey } from './utils/storageUtils';
import { restoreSettings } from './utils/stateUtils';
import { usePersistentStorage } from './hooks/usePersistentStorage';
import { useWorkspace } from './hooks/useWorkspace';
import { defaultWorkspaceAdapter } from './utils/workspace/electronFsAdapter';
import { WorkspaceAdapter, WorkspaceNode } from './utils/workspace/types';
import { EditorScrollSnapshot } from './utils/scrollSync';
import {
  createSpringDriver,
  projectMomentum,
  rubberband,
  SpringHandle,
  VelocityTracker,
} from './utils/springPhysics';

interface AppProps {
  workspaceAdapter?: WorkspaceAdapter;
}

const SIDEBAR_WIDTH = 276;
const SIDEBAR_GAP = 10;

const SAVE_STATUS_META: Record<
  SaveStatus,
  { text: string; dotClassName: string; textClassName: string }
> = {
  saved: {
    text: 'Saved',
    dotClassName: 'bg-[#34c759] dark:bg-[#30d158] opacity-80',
    textClassName: 'text-[#6e6e73] dark:text-[#a1a1a6]',
  },
  dirty: {
    text: 'Unsaved',
    dotClassName: 'bg-[#ff9500] dark:bg-[#ff9f0a]',
    textClassName: 'text-[#b45309] dark:text-[#ffb340]',
  },
  saving: {
    text: 'Saving…',
    dotClassName: 'bg-[#0071e3] dark:bg-[#0a84ff] animate-pulse',
    textClassName: 'text-[#0071e3] dark:text-[#409cff]',
  },
  conflict: {
    text: 'External change',
    dotClassName: 'bg-[#ff9500] dark:bg-[#ff9f0a]',
    textClassName: 'text-[#b45309] dark:text-[#ffb340] font-medium',
  },
  error: {
    text: 'Save failed',
    dotClassName: 'bg-[#ff3b30] dark:bg-[#ff453a]',
    textClassName: 'text-[#d70015] dark:text-[#ff6961] font-medium',
  },
};

const App: React.FC<AppProps> = ({ workspaceAdapter = defaultWorkspaceAdapter }) => {
  const [settingsError, setSettingsError] = useState<string | undefined>(undefined);

  const [settings, setSettings] = useState<AppSettings>(() => {
    return restoreSettings(readJson<unknown>(STORAGE_KEYS.settings, null));
  });

  const workspace = useWorkspace(workspaceAdapter);

  // Distraction free typing state
  const [isTyping, setIsTyping] = useState(false);

  // One-click immersive writing mode (ephemeral session state; never overwrites persisted settings)
  const [isImmersive, setIsImmersive] = useState(false);
  const isImmersiveRef = useRef(false);
  const wasFullscreenBeforeImmersiveRef = useRef(false);

  const effectiveFocusMode = isImmersive || settings.focusMode;
  const effectiveTypewriterMode = isImmersive || settings.typewriterMode;
  const effectiveShowSidebar = isImmersive ? false : settings.showSidebar;

  // Export menu state
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);

  // Help Modal state
  const [showHelp, setShowHelp] = useState(false);

  // Confirm trash target (file or folder)
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceNode | null>(null);

  // Interruptible, under-damped Apple Drawer Spring (damping 0.80, response 0.36)
  // Updates DOM transforms/widths via refs to avoid 60–120fps full-App React re-renders.
  const sidebarSlotRef = useRef<HTMLDivElement>(null);
  const sidebarAsideRef = useRef<HTMLElement>(null);
  const mobileScrimRef = useRef<HTMLDivElement>(null);
  const sidebarSpringRef = useRef<SpringHandle | null>(null);
  const isDraggingSidebarRef = useRef(false);

  const [mobile, setMobile] = useState(() => window.innerWidth < 768);
  const mobileRef = useRef(mobile);
  useLayoutEffect(() => {
    mobileRef.current = mobile;
  }, [mobile]);

  // Left-edge drag-to-open gesture state when sidebar is closed
  const edgeDragRef = useRef<{
    pointerId: number;
    startX: number;
    tracker: VelocityTracker;
  } | null>(null);

  const applySidebarProgress = useCallback((val: number) => {
    const isMobileNow = mobileRef.current;
    if (sidebarSlotRef.current) {
      const widthPx = isMobileNow ? 0 : Math.max(0, val) * (SIDEBAR_WIDTH + SIDEBAR_GAP);
      sidebarSlotRef.current.style.width = `${widthPx}px`;
    }
    if (sidebarAsideRef.current) {
      const clampedForScale = Math.max(0, Math.min(1, val));
      const overshoot = Math.max(0, val - 1);
      const translateX = isMobileNow
        ? (Math.min(1, val) - 1) * SIDEBAR_WIDTH + overshoot * SIDEBAR_WIDTH * 0.5
        : (clampedForScale - 1) * 44 + overshoot * 18;
      const scale = isMobileNow ? 1 : 0.96 + clampedForScale * 0.04;
      const panelOpacity = isMobileNow
        ? val > 0.01
          ? 1
          : 0
        : Math.max(0, Math.min(1, val * 1.35));
      sidebarAsideRef.current.style.transform = `translate3d(${translateX}px, 0, 0) scale(${scale})`;
      sidebarAsideRef.current.style.opacity = String(panelOpacity);
    }
    if (mobileScrimRef.current) {
      const clampedOpacity = Math.max(0, Math.min(1, val));
      mobileScrimRef.current.style.opacity = String(clampedOpacity);
      mobileScrimRef.current.style.visibility = val > 0.01 ? 'visible' : 'hidden';
    }
  }, []);

  const getSidebarProgress = useCallback(
    () => sidebarSpringRef.current?.getValue() ?? (effectiveShowSidebar ? 1 : 0),
    [effectiveShowSidebar],
  );

  useEffect(() => {
    const driver = createSpringDriver(
      effectiveShowSidebar ? 1 : 0,
      (val) => applySidebarProgress(val),
      {
        dampingRatio: 0.8,
        response: 0.36,
        restDelta: 0.0008,
        restSpeed: 0.004,
      },
    );
    sidebarSpringRef.current = driver;
    return () => {
      driver.stop();
      sidebarSpringRef.current = null;
    };
    // Initialize spring once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isDraggingSidebarRef.current) return;
    sidebarSpringRef.current?.setTarget(effectiveShowSidebar ? 1 : 0);
  }, [effectiveShowSidebar]);

  useLayoutEffect(() => {
    const currentVal = sidebarSpringRef.current?.getValue() ?? (effectiveShowSidebar ? 1 : 0);
    applySidebarProgress(currentVal);
  }, [workspace.session, mobile, effectiveShowSidebar, applySidebarProgress]);

  const handleSidebarDragProgress = useCallback((progress: number) => {
    isDraggingSidebarRef.current = true;
    sidebarSpringRef.current?.jump(progress);
  }, []);

  const handleSidebarDragRelease = useCallback((shouldOpen: boolean, velocityPxPerSec: number) => {
    isDraggingSidebarRef.current = false;
    const normalizedVelocity = velocityPxPerSec / SIDEBAR_WIDTH;
    const target = shouldOpen ? 1 : 0;
    setSettings((prev) =>
      prev.showSidebar === shouldOpen ? prev : { ...prev, showSidebar: shouldOpen },
    );
    sidebarSpringRef.current?.setTarget(target, normalizedVelocity);
  }, []);

  const handleEdgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (effectiveShowSidebar || isImmersiveRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const tracker = new VelocityTracker(100);
    tracker.addSample(e.clientX);
    edgeDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      tracker,
    };
  };

  const handleEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = edgeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drag.tracker.addSample(e.clientX);
    const dx = Math.max(0, e.clientX - drag.startX);
    const rawProgress = dx / SIDEBAR_WIDTH;
    const nextProgress =
      rawProgress > 1
        ? 1 + rubberband((rawProgress - 1) * SIDEBAR_WIDTH, SIDEBAR_WIDTH, 0.35) / SIDEBAR_WIDTH
        : rawProgress;
    handleSidebarDragProgress(nextProgress);
  };

  const handleEdgePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = edgeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    edgeDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const velocityPx = drag.tracker.getVelocity();
    const currentPx = getSidebarProgress() * SIDEBAR_WIDTH;
    const projectedPx = currentPx + projectMomentum(velocityPx, 0.992);
    handleSidebarDragRelease(projectedPx >= SIDEBAR_WIDTH * 0.35, velocityPx);
  };

  const toggleSetting = useCallback((key: Exclude<keyof AppSettings, 'theme' | 'editorMode'>) => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const editorScrollCaptureRef = useRef<(() => EditorScrollSnapshot | null) | null>(null);
  const pendingScrollSnapshotRef = useRef<{
    path: string;
    snapshot: EditorScrollSnapshot;
  } | null>(null);

  const toggleEditorMode = useCallback(() => {
    const activePath = workspace.activeFile?.path;
    const snapshot = activePath ? editorScrollCaptureRef.current?.() : null;
    pendingScrollSnapshotRef.current =
      activePath && snapshot ? { path: activePath, snapshot } : null;
    setSettings((prev) => ({
      ...prev,
      editorMode: prev.editorMode === 'wysiwyg' ? 'source' : 'wysiwyg',
    }));
  }, [workspace.activeFile?.path]);

  // Clear one-shot mode-switch scroll snapshot after the new editor has mounted and consumed it.
  useEffect(() => {
    pendingScrollSnapshotRef.current = null;
  }, [settings.editorMode, workspace.activeFile?.path, workspace.activeFile?.reloadVersion]);

  const handleSettingsSaveResult = useCallback((result: SaveResult, _key: StorageKey) => {
    setSettingsError(
      result.ok
        ? undefined
        : 'Unable to save app preferences. Your files are still saved directly to disk.',
    );
  }, []);

  usePersistentStorage(STORAGE_KEYS.settings, settings, handleSettingsSaveResult);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  useEffect(() => {
    if (workspace.session && workspace.activeFile) {
      document.title = `${workspace.activeFile.title} — ${workspace.session.rootName} · Stencil`;
    } else if (workspace.session) {
      document.title = `${workspace.session.rootName} · Stencil`;
    } else {
      document.title = 'Stencil';
    }
  }, [workspace.session, workspace.activeFile]);

  useEffect(() => {
    const resize = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // Reveal the top toolbar when the user intentionally moves/clicks the pointer or focuses a control.
  useEffect(() => {
    const revealControls = () => {
      setIsTyping(false);
    };

    window.addEventListener('pointermove', revealControls);
    window.addEventListener('pointerdown', revealControls);
    window.addEventListener('focusin', revealControls);
    return () => {
      window.removeEventListener('pointermove', revealControls);
      window.removeEventListener('pointerdown', revealControls);
      window.removeEventListener('focusin', revealControls);
    };
  }, []);

  const exitImmersive = useCallback((restoreWindowFullscreen = true) => {
    if (!isImmersiveRef.current) return;
    isImmersiveRef.current = false;
    setIsImmersive(false);
    const shouldExitFullscreen =
      restoreWindowFullscreen && !wasFullscreenBeforeImmersiveRef.current;
    wasFullscreenBeforeImmersiveRef.current = false;
    if (!shouldExitFullscreen) return;

    const desktop = window.write0Desktop;
    if (desktop?.setFullScreen) {
      void desktop.setFullScreen(false).catch(() => {});
    } else if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const enterImmersive = useCallback(async () => {
    if (isImmersiveRef.current || !workspace.session || !workspace.activeFile) return;
    setShowExportMenu(false);
    isImmersiveRef.current = true;
    setIsImmersive(true);

    const desktop = window.write0Desktop;
    if (desktop?.setFullScreen) {
      const alreadyFull = (await desktop.isFullScreen?.().catch(() => false)) ?? false;
      wasFullscreenBeforeImmersiveRef.current = alreadyFull;
      if (!alreadyFull && isImmersiveRef.current) {
        await desktop.setFullScreen(true).catch(() => {});
      }
      return;
    }

    const alreadyFull = Boolean(document.fullscreenElement);
    wasFullscreenBeforeImmersiveRef.current = alreadyFull;
    if (!alreadyFull && document.documentElement.requestFullscreen && isImmersiveRef.current) {
      await document.documentElement.requestFullscreen().catch(() => {});
    }
  }, [workspace.session, workspace.activeFile]);

  // Keep immersive mode synchronized if the user exits fullscreen via OS / F11.
  useEffect(() => {
    const desktop = window.write0Desktop;
    if (desktop?.onFullScreenChange) {
      return desktop.onFullScreenChange((isFullScreen) => {
        if (!isFullScreen && isImmersiveRef.current) {
          exitImmersive(false);
        }
      });
    }
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && isImmersiveRef.current) {
        exitImmersive(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [exitImmersive]);

  // Exit immersive mode automatically if there is no longer an active document.
  useEffect(() => {
    if (isImmersive && (!workspace.session || !workspace.activeFile)) {
      exitImmersive(true);
    }
  }, [isImmersive, workspace.session, workspace.activeFile, exitImmersive]);

  // Keyboard shortcuts: Ctrl/Cmd + / (mode), Ctrl/Cmd + S (save), Ctrl/Cmd + O (open folder), Ctrl/Cmd + Shift + F (immersive)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showHelp || deleteTarget || e.isComposing || e.altKey) return;
      if (!(e.ctrlKey || e.metaKey)) return;

      const lowerKey = e.key.toLowerCase();
      if (
        e.shiftKey &&
        lowerKey === 'f' &&
        workspace.session &&
        (workspace.activeFile || isImmersiveRef.current)
      ) {
        e.preventDefault();
        if (isImmersiveRef.current) {
          exitImmersive(true);
        } else {
          void enterImmersive();
        }
      } else if (e.key === '/' && workspace.session) {
        e.preventDefault();
        toggleEditorMode();
      } else if (lowerKey === 's' && workspace.session && workspace.activeFile) {
        e.preventDefault();
        void workspace.flushSave();
      } else if (lowerKey === 'o' && workspace.isSupported && !isImmersiveRef.current) {
        e.preventDefault();
        void workspace.openDirectory();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleEditorMode, showHelp, deleteTarget, workspace, enterImmersive, exitImmersive]);

  // Click outside to close export menu
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setShowExportMenu(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowExportMenu(false);
        exportButtonRef.current?.focus();
      }
    };
    if (showExportMenu) {
      document.addEventListener('pointerdown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showExportMenu]);

  const handleTyping = useCallback(() => {
    setIsTyping(true);
    if (!isImmersiveRef.current) {
      setSettings((prev) => (prev.showSidebar ? { ...prev, showSidebar: false } : prev));
    }
  }, []);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await workspace.deleteEntry(deleteTarget.path, deleteTarget.kind);
    setDeleteTarget(null);
  };

  const handleExport = async (type: 'html' | 'md' | 'pdf') => {
    const activeFile = workspace.activeFile;
    if (!activeFile) return;
    setShowExportMenu(false);
    exportButtonRef.current?.focus();
    if (type === 'md') {
      exportToText(activeFile.title, activeFile.content);
      return;
    }
    const printWindow = type === 'pdf' ? window.open('', '_blank', 'width=800,height=600') : null;
    if (type === 'pdf' && !printWindow) {
      alert('Popup was blocked. Allow popups to export PDF (Print).');
      return;
    }
    if (printWindow) printWindow.opener = null;
    try {
      const { exportToHTML, exportToPDF } = await import('./utils/exportUtils');
      if (type === 'html') exportToHTML(activeFile.title, activeFile.content);
      if (type === 'pdf') {
        exportToPDF(activeFile.title, activeFile.content, printWindow, activeFile.path);
      }
    } catch (error) {
      printWindow?.close();
      console.error('Failed to load export tools:', error);
      alert('Export could not load. Please try again.');
    }
  };

  const handleInsertImageAsset = useCallback(
    async (file: File): Promise<string | null> => {
      const session = workspace.session;
      const currentFile = workspace.activeFile;
      if (!session || !currentFile) return null;

      const localPath = window.write0Desktop?.getPathForFile(file);
      if (localPath && session.importImageFile) {
        return session.importImageFile(currentFile.path, localPath);
      }

      if (!session.saveImageAsset) return null;
      const mimeExtMap: Record<string, string> = {
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/gif': '.gif',
        'image/webp': '.webp',
        'image/svg+xml': '.svg',
        'image/avif': '.avif',
        'image/bmp': '.bmp',
      };
      const ext = mimeExtMap[file.type] ?? '.png';
      const filename = file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name : `image${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      return session.saveImageAsset(currentFile.path, bytes, filename);
    },
    [workspace.session, workspace.activeFile],
  );

  if (!workspace.session) {
    return (
      <>
        <HelpModal isOpen={showHelp} onClose={() => setShowHelp(false)} />
        <WorkspaceWelcome
          isSupported={workspace.isSupported}
          isInitializing={workspace.isInitializing}
          error={workspace.workspaceError}
          theme={settings.theme}
          onToggleTheme={() =>
            setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }))
          }
          onOpenDirectory={() => void workspace.openDirectory()}
          onTriggerHelp={() => setShowHelp(true)}
          onDismissError={workspace.clearWorkspaceError}
        />
      </>
    );
  }

  const activeFile = workspace.activeFile;
  const restoredScrollSnapshot =
    activeFile && pendingScrollSnapshotRef.current?.path === activeFile.path
      ? pendingScrollSnapshotRef.current.snapshot
      : null;
  const statusInfo = SAVE_STATUS_META[workspace.saveStatus];
  const hasModalOpen = showHelp || deleteTarget !== null;

  const toolbarBtnBase =
    'apple-press inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-[#6e6e73] dark:text-[#a1a1a6] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:bg-black/[0.055] dark:hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 dark:focus-visible:ring-[#0a84ff]/50';

  const toolbarToggleActive =
    'bg-white/95 dark:bg-[#48484a] text-[#0071e3] dark:text-[#409cff] shadow-[0_1px_4px_rgba(0,0,0,0.1),0_0_0_0.5px_rgba(0,0,0,0.06)] dark:shadow-[0_2px_6px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.18)]';

  return (
    <div className="apple-ambient-shell relative h-dvh w-full overflow-hidden">
      <HelpModal isOpen={showHelp} onClose={() => setShowHelp(false)} />

      <ConfirmModal
        isOpen={deleteTarget !== null}
        title={deleteTarget?.kind === 'directory' ? 'Move folder to Trash?' : 'Move file to Trash?'}
        description={
          deleteTarget
            ? deleteTarget.kind === 'directory'
              ? `"${deleteTarget.name}" and its contents will be moved to the system Trash. You can restore them from the Trash later.`
              : `"${deleteTarget.name}" will be moved to the system Trash. You can restore it from the Trash later.`
            : undefined
        }
        confirmLabel="Move to Trash"
        cancelLabel="Cancel"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Workspace Shell — recedes with spring feel when a modal sheet is presented (§12) */}
      <div
        inert={hasModalOpen}
        className={`flex h-full w-full overflow-hidden transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          hasModalOpen
            ? 'scale-[0.982] opacity-90 motion-reduce:scale-100'
            : 'scale-100 opacity-100'
        }`}
      >
        {/* Left-Edge Gesture Strip: Drag from screen edge to pull sidebar open with 1:1 tracking */}
        {!effectiveShowSidebar && !isImmersive && (
          <div
            aria-hidden="true"
            onPointerDown={handleEdgePointerDown}
            onPointerMove={handleEdgePointerMove}
            onPointerUp={handleEdgePointerUp}
            onPointerCancel={handleEdgePointerUp}
            className="fixed inset-y-0 left-0 w-3.5 z-30 cursor-ew-resize"
            title="Drag right to open sidebar"
          />
        )}

        {/* Mobile Backdrop Scrim (tracks drag progress 1:1 via DOM ref) */}
        {mobile && (
          <div
            ref={mobileScrimRef}
            aria-hidden="true"
            onClick={() => setSettings((s) => ({ ...s, showSidebar: false }))}
            className="fixed inset-0 z-30 bg-black/25 dark:bg-black/50 backdrop-blur-[3px]"
            style={{
              opacity: effectiveShowSidebar ? 1 : 0,
              visibility: effectiveShowSidebar ? 'visible' : 'hidden',
              pointerEvents: effectiveShowSidebar ? 'auto' : 'none',
            }}
          />
        )}

        {/* Floating Frosted Sidebar Slot — Driven by live elastic spring physics via DOM ref */}
        <div
          ref={sidebarSlotRef}
          className="flex-shrink-0 overflow-visible h-full relative z-20"
          style={{
            width: `${mobile || !effectiveShowSidebar ? 0 : SIDEBAR_WIDTH + SIDEBAR_GAP}px`,
          }}
        >
          <Sidebar
            panelRef={sidebarAsideRef}
            width={SIDEBAR_WIDTH}
            getProgress={getSidebarProgress}
            isMobile={mobile}
            rootName={workspace.session.rootName}
            nodes={workspace.tree}
            activeFilePath={activeFile?.path ?? null}
            selectedFolderPath={workspace.selectedFolderPath}
            expandedFolders={workspace.expandedFolders}
            pendingRenamePath={workspace.pendingRenamePath}
            isRefreshing={workspace.isRefreshing}
            isOpen={effectiveShowSidebar}
            onClose={() => setSettings((s) => ({ ...s, showSidebar: false }))}
            onDragProgress={handleSidebarDragProgress}
            onDragRelease={handleSidebarDragRelease}
            onOpenDirectory={() => void workspace.openDirectory()}
            onRefreshTree={() => void workspace.refreshTree()}
            onRevealInFolder={
              workspace.session.revealInFolder
                ? (path) => void workspace.revealInFolder(path)
                : undefined
            }
            onSelectFile={(path) => {
              void workspace.selectFile(path);
              if (mobile) setSettings((s) => ({ ...s, showSidebar: false }));
            }}
            onToggleFolder={workspace.toggleFolder}
            onCreateFile={(parentPath) => {
              void workspace.createFile(parentPath);
              if (mobile) setSettings((s) => ({ ...s, showSidebar: false }));
            }}
            onCreateFolder={(parentPath) => void workspace.createFolder(parentPath)}
            onRenameEntry={workspace.renameEntry}
            onDeleteEntry={(node) => setDeleteTarget(node)}
            onClearPendingRename={workspace.clearPendingRename}
            onTriggerHelp={() => setShowHelp(true)}
          />
        </div>

        {/* Main Writing Paper Sheet — Floats cleanly over the ambient desktop shell (full-bleed in immersive mode) */}
        <div
          className={`flex-1 flex flex-col min-w-0 bg-[var(--w0-canvas)] overflow-hidden relative ${
            isImmersive
              ? ''
              : 'md:m-2.5 md:rounded-[18px] md:ring-1 md:ring-black/[0.06] dark:md:ring-white/[0.08] md:shadow-[0_10px_36px_-14px_rgba(15,23,42,0.12)] dark:md:shadow-[0_14px_42px_-12px_rgba(0,0,0,0.55)]'
          }`}
        >
          {/* Restrained Exit Pill for Immersive Writing Mode */}
          {isImmersive && (
            <div className="absolute top-3.5 right-4 z-30">
              <Tooltip content="Exit Immersive Mode (Ctrl+Shift+F)" position="left">
                <button
                  type="button"
                  onClick={() => exitImmersive(true)}
                  className={`apple-toolbar-island apple-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium text-[#6e6e73] dark:text-[#a1a1a6] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] transition-opacity duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 dark:focus-visible:ring-[#0a84ff]/50 ${
                    isTyping
                      ? 'opacity-20 hover:opacity-100 focus-visible:opacity-100'
                      : 'opacity-70 hover:opacity-100 focus-visible:opacity-100'
                  }`}
                  aria-label="Exit immersive writing mode"
                >
                  <Minimize2 size={13.5} strokeWidth={1.9} />
                  <span>Exit</span>
                </button>
              </Tooltip>
            </div>
          )}

          {/* Floating Translucent Glass Islands — Hover over scrolling document content */}
          {!isImmersive && (
            <header
              className={`pointer-events-none absolute inset-x-0 top-3 px-3 sm:px-4 flex items-center justify-between gap-2 z-20 transition-[opacity,transform] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isTyping
                  ? 'opacity-0 -translate-y-2.5 scale-[0.985] duration-500 delay-150 motion-reduce:translate-y-0 motion-reduce:scale-100'
                  : 'opacity-100 translate-y-0 scale-100 duration-[250ms] delay-0'
              }`}
              onFocusCapture={() => setIsTyping(false)}
            >
              {/* Left Floating Glass Island: Sidebar Toggle & Document Wayfinding */}
              <div
                className={`apple-toolbar-island rounded-[14px] px-1.5 py-1 flex items-center gap-2 min-w-0 max-w-[55%] ${
                  isTyping ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                <Tooltip content="Toggle Sidebar" position="right">
                  <button
                    onClick={() => toggleSetting('showSidebar')}
                    className={`${toolbarBtnBase} flex-shrink-0 ${
                      settings.showSidebar
                        ? 'bg-black/[0.07] dark:bg-white/[0.12] text-[#1d1d1f] dark:text-[#f5f5f7]'
                        : ''
                    }`}
                    aria-expanded={settings.showSidebar}
                    aria-label="Toggle sidebar"
                  >
                    <PanelLeft size={17} strokeWidth={1.85} />
                  </button>
                </Tooltip>

                {activeFile && (
                  <div className="flex items-center gap-2 min-w-0 pr-1.5">
                    <span
                      className="text-[13px] font-medium tracking-[-0.01em] text-[#1d1d1f]/90 dark:text-[#f5f5f7]/90 truncate"
                      title={activeFile.path}
                    >
                      {activeFile.path}
                    </span>
                    <span className="inline-flex items-center gap-1.5 flex-shrink-0 px-2 py-0.5 rounded-full bg-black/[0.045] dark:bg-white/[0.08]">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full ${statusInfo.dotClassName}`}
                      />
                      <span className={`text-[11px] apple-micro-label ${statusInfo.textClassName}`}>
                        {statusInfo.text}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Right Floating Glass Island: Grouped Writing & View Controls */}
              <div
                className={`apple-toolbar-island rounded-[14px] px-1.5 py-1 flex items-center gap-1.5 flex-shrink-0 ${
                  isTyping ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                {/* Writing Modes Cluster */}
                <div className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.06]">
                  <Tooltip content="Focus Mode" position="bottom">
                    <button
                      onClick={() => toggleSetting('focusMode')}
                      className={`${toolbarBtnBase} ${settings.focusMode ? toolbarToggleActive : ''}`}
                      aria-label={settings.focusMode ? 'Disable focus mode' : 'Enable focus mode'}
                    >
                      <Eye size={16} strokeWidth={1.85} />
                    </button>
                  </Tooltip>

                  <Tooltip content="Typewriter Mode" position="bottom">
                    <button
                      onClick={() => toggleSetting('typewriterMode')}
                      className={`${toolbarBtnBase} hidden sm:inline-flex ${
                        settings.typewriterMode ? toolbarToggleActive : ''
                      }`}
                      aria-label={
                        settings.typewriterMode
                          ? 'Disable typewriter mode'
                          : 'Enable typewriter mode'
                      }
                    >
                      <AlignCenter size={16} strokeWidth={1.85} />
                    </button>
                  </Tooltip>

                  <Tooltip content="Immersive Writing (Ctrl+Shift+F)" position="bottom">
                    <button
                      onClick={() => void enterImmersive()}
                      disabled={!activeFile}
                      className={`${toolbarBtnBase} disabled:opacity-40 disabled:pointer-events-none`}
                      aria-label="Enter immersive writing mode"
                    >
                      <Maximize2 size={15} strokeWidth={1.85} />
                    </button>
                  </Tooltip>

                  {settings.editorMode === 'source' && (
                    <>
                      <Tooltip content="Style Check" position="bottom">
                        <button
                          onClick={() => toggleSetting('styleCheck')}
                          className={`${toolbarBtnBase} hidden sm:inline-flex ${
                            settings.styleCheck ? toolbarToggleActive : ''
                          }`}
                          aria-label={
                            settings.styleCheck ? 'Disable style check' : 'Enable style check'
                          }
                        >
                          <TextSearch size={16} strokeWidth={1.85} />
                        </button>
                      </Tooltip>

                      <Tooltip content="Highlight Pasted Text" position="bottom">
                        <button
                          onClick={() => toggleSetting('highlightPastedText')}
                          className={`${toolbarBtnBase} hidden sm:inline-flex ${
                            settings.highlightPastedText ? toolbarToggleActive : ''
                          }`}
                          aria-label={
                            settings.highlightPastedText
                              ? 'Disable pasted text highlighting'
                              : 'Enable pasted text highlighting'
                          }
                        >
                          <ClipboardPen size={16} strokeWidth={1.85} />
                        </button>
                      </Tooltip>
                    </>
                  )}
                </div>

                <div className="h-4 w-px bg-black/[0.09] dark:bg-white/[0.12] mx-0.5" />

                {/* View, Theme & Share Controls */}
                <div className="flex items-center gap-1">
                  <Tooltip
                    content={`Switch to ${settings.theme === 'light' ? 'Dark' : 'Light'} Mode`}
                    position="bottom"
                  >
                    <button
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          theme: s.theme === 'light' ? 'dark' : 'light',
                        }))
                      }
                      className={toolbarBtnBase}
                      aria-label={
                        settings.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'
                      }
                    >
                      {settings.theme === 'light' ? (
                        <Moon size={16} strokeWidth={1.85} />
                      ) : (
                        <Sun size={16} strokeWidth={1.85} />
                      )}
                    </button>
                  </Tooltip>

                  {/* Spring-gliding Segmented Mode Switch (Rich Text <-> Markdown Source) */}
                  <Tooltip
                    content={
                      settings.editorMode === 'wysiwyg'
                        ? 'Markdown Source (Ctrl+/)'
                        : 'Rich Text View (Ctrl+/)'
                    }
                    position="bottom"
                  >
                    <button
                      onClick={toggleEditorMode}
                      className="apple-press relative inline-flex items-center h-8 p-0.5 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.075] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
                      aria-pressed={settings.editorMode === 'source'}
                      aria-label={
                        settings.editorMode === 'wysiwyg'
                          ? 'Switch to Markdown source mode'
                          : 'Switch to WYSIWYG mode'
                      }
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute left-0.5 top-0.5 w-7 h-7 rounded-[8px] bg-white/95 dark:bg-[#48484a] shadow-[0_1px_4px_rgba(0,0,0,0.12)] dark:shadow-[0_2px_6px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.18)] transition-transform duration-[350ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${
                          settings.editorMode === 'source' ? 'translate-x-7' : 'translate-x-0'
                        }`}
                      />
                      <span
                        className={`relative z-10 inline-flex items-center justify-center w-7 h-7 transition-colors ${
                          settings.editorMode === 'wysiwyg'
                            ? 'text-[#0071e3] dark:text-[#409cff]'
                            : 'text-[#86868b] dark:text-[#8e8e93]'
                        }`}
                      >
                        <FileText size={14.5} strokeWidth={1.9} />
                      </span>
                      <span
                        className={`relative z-10 inline-flex items-center justify-center w-7 h-7 transition-colors ${
                          settings.editorMode === 'source'
                            ? 'text-[#0071e3] dark:text-[#409cff]'
                            : 'text-[#86868b] dark:text-[#8e8e93]'
                        }`}
                      >
                        <Code2 size={14.5} strokeWidth={1.9} />
                      </span>
                    </button>
                  </Tooltip>

                  <div className="relative" ref={exportMenuRef}>
                    <Tooltip content="Export" position="bottom">
                      <button
                        onClick={() => setShowExportMenu(!showExportMenu)}
                        className={`${toolbarBtnBase} ${
                          showExportMenu
                            ? 'bg-black/[0.08] dark:bg-white/[0.14] text-[#1d1d1f] dark:text-[#f5f5f7]'
                            : ''
                        } disabled:opacity-40 disabled:pointer-events-none`}
                        ref={exportButtonRef}
                        disabled={!activeFile}
                        aria-expanded={showExportMenu}
                        aria-controls="export-options"
                        aria-label="Export"
                      >
                        <Share size={16} strokeWidth={1.85} />
                      </button>
                    </Tooltip>
                    {showExportMenu && (
                      <div className="absolute right-0 top-full pt-2.5 w-48 z-50 origin-top-right apple-materialize-popover">
                        <div
                          id="export-options"
                          className="apple-popover-glass rounded-[15px] p-1.5"
                        >
                          <button
                            onClick={() => handleExport('md')}
                            className="apple-press flex items-center gap-2.5 w-full px-3 py-2 text-[13px] font-medium text-left text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-[#0071e3] hover:text-white dark:hover:bg-[#0a84ff] rounded-[10px]"
                          >
                            <FileDown size={14} strokeWidth={1.85} className="opacity-75" />
                            <span>Markdown</span>
                          </button>
                          <button
                            onClick={() => handleExport('html')}
                            className="apple-press flex items-center gap-2.5 w-full px-3 py-2 text-[13px] font-medium text-left text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-[#0071e3] hover:text-white dark:hover:bg-[#0a84ff] rounded-[10px]"
                          >
                            <FileCode2 size={14} strokeWidth={1.85} className="opacity-75" />
                            <span>HTML</span>
                          </button>
                          <button
                            onClick={() => handleExport('pdf')}
                            className="apple-press flex items-center gap-2.5 w-full px-3 py-2 text-[13px] font-medium text-left text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-[#0071e3] hover:text-white dark:hover:bg-[#0a84ff] rounded-[10px]"
                          >
                            <Printer size={14} strokeWidth={1.85} className="opacity-75" />
                            <span>PDF (Print)</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </header>
          )}

          {/* Subtle Scroll-Edge Feather under Floating Glass Islands (§12) */}
          {!isImmersive && (
            <div
              aria-hidden="true"
              className={`apple-scroll-edge-top pointer-events-none absolute inset-x-0 top-0 h-16 z-10 transition-opacity duration-300 ${
                isTyping ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}

          {/* External Conflict Banner */}
          {workspace.saveStatus === 'conflict' && (
            <div
              role="alert"
              className="relative z-30 mt-16 mx-4 rounded-[14px] flex-shrink-0 px-4 py-2.5 text-[13px] bg-[#ff9500]/14 dark:bg-[#ff9f0a]/16 text-[#7c3d00] dark:text-[#ffd18a] backdrop-blur-2xl ring-1 ring-[#ff9500]/25 dark:ring-[#ff9f0a]/25 flex flex-wrap items-center justify-between gap-3 shadow-sm"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle
                  size={15}
                  className="flex-shrink-0 text-[#d97706] dark:text-[#ffb340]"
                />
                <span>
                  This file changed on disk outside Stencil. Autosave is paused to prevent
                  overwriting.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void workspace.reloadActiveFileFromDisk()}
                  className="apple-press px-3 py-1 rounded-full text-xs font-medium bg-white/90 dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7] shadow-sm ring-1 ring-black/10 dark:ring-white/15 hover:bg-white dark:hover:bg-[#3a3a3c]"
                >
                  Reload Disk Version
                </button>
                <button
                  type="button"
                  onClick={() => void workspace.overwriteActiveFileToDisk()}
                  className="apple-press px-3 py-1 rounded-full text-xs font-medium bg-[#d97706] dark:bg-[#ff9f0a] text-white dark:text-[#1c1c1e] hover:opacity-90 shadow-sm"
                >
                  Overwrite Disk File
                </button>
              </div>
            </div>
          )}

          {/* Workspace / Settings Error Banner */}
          {(workspace.workspaceError || settingsError) && (
            <div
              role="alert"
              className={`relative z-30 ${workspace.saveStatus === 'conflict' ? 'mt-2' : 'mt-16'} mx-4 rounded-[14px] flex-shrink-0 px-4 py-2 text-[13px] bg-[#ff9500]/14 dark:bg-[#ff9f0a]/16 text-[#7c3d00] dark:text-[#ffd18a] backdrop-blur-2xl ring-1 ring-[#ff9500]/20 dark:ring-[#ff9f0a]/20 flex items-center justify-between gap-3`}
            >
              <span>{workspace.workspaceError ?? settingsError}</span>
              {workspace.workspaceError && (
                <button
                  type="button"
                  onClick={workspace.clearWorkspaceError}
                  className="apple-press text-xs font-semibold underline underline-offset-2 flex-shrink-0"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}

          {/* Editor Area */}
          <main className="flex-1 flex overflow-hidden relative bg-[var(--w0-canvas)]">
            {activeFile ? (
              <div className="h-full w-full relative">
                {settings.editorMode === 'wysiwyg' ? (
                  <WysiwygEditor
                    key={`${activeFile.path}-${activeFile.reloadVersion}-wysiwyg`}
                    content={activeFile.content}
                    onChange={(content) =>
                      workspace.updateActiveContent(activeFile.path, content, {
                        clearPastedRanges: true,
                      })
                    }
                    onTyping={handleTyping}
                    focusMode={effectiveFocusMode}
                    typewriterMode={effectiveTypewriterMode}
                    activeFilePath={activeFile.path}
                    onInsertImageAsset={handleInsertImageAsset}
                    initialScrollSnapshot={restoredScrollSnapshot}
                    scrollCaptureRef={editorScrollCaptureRef}
                  />
                ) : (
                  <Editor
                    key={`${activeFile.path}-${activeFile.reloadVersion}-source`}
                    content={activeFile.content}
                    onChange={(content) => workspace.updateActiveContent(activeFile.path, content)}
                    onTyping={handleTyping}
                    focusMode={effectiveFocusMode}
                    typewriterMode={effectiveTypewriterMode}
                    styleCheck={settings.styleCheck}
                    pastedRanges={workspace.activePastedRanges}
                    onPastedRangesChange={(ranges: PastedRange[]) =>
                      workspace.updatePastedRanges(activeFile.path, ranges)
                    }
                    highlightPastedText={settings.highlightPastedText}
                    initialScrollSnapshot={restoredScrollSnapshot}
                    scrollCaptureRef={editorScrollCaptureRef}
                  />
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 text-[#86868b] dark:text-[#8e8e93] px-6 text-center">
                <div className="w-12 h-12 rounded-[14px] bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center text-[#86868b] dark:text-[#8e8e93] mb-0.5">
                  <FileText size={22} strokeWidth={1.6} />
                </div>
                <p className="text-[14px] tracking-[-0.005em]">
                  Select a file from the sidebar or create a new one.
                </p>
                <button
                  type="button"
                  onClick={() => void workspace.createFile()}
                  className="apple-press inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1d1d1f] dark:bg-[#f5f5f7] text-white dark:text-[#1d1d1f] text-[13px] font-medium shadow-[0_2px_8px_rgba(0,0,0,0.12)] hover:opacity-90"
                >
                  <FilePlus size={15} strokeWidth={1.9} />
                  New Document
                </button>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default App;
