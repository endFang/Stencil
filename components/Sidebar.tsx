import React, { useRef, useState } from 'react';
import {
  CircleHelp,
  FilePlus,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Search,
  X,
  ExternalLink,
} from 'lucide-react';
import { Tooltip } from './Tooltip';
import { FileTree } from './FileTree';
import { WorkspaceNode } from '../utils/workspace/types';
import { projectMomentum, rubberband, VelocityTracker } from '../utils/springPhysics';

interface SidebarProps {
  panelRef?: React.RefObject<HTMLElement | null>;
  width: number;
  getProgress: () => number;
  isMobile: boolean;
  rootName: string;
  nodes: WorkspaceNode[];
  activeFilePath: string | null;
  selectedFolderPath: string;
  expandedFolders: Set<string>;
  pendingRenamePath: string | null;
  isRefreshing: boolean;
  isOpen: boolean;
  onClose: () => void;
  onDragProgress: (progress: number) => void;
  onDragRelease: (shouldOpen: boolean, velocityPxPerSec: number) => void;
  onOpenDirectory: () => void;
  onRefreshTree: () => void;
  onRevealInFolder?: (path: string) => void;
  onSelectFile: (path: string) => void;
  onToggleFolder: (path: string) => void;
  onCreateFile: (parentPath?: string) => void;
  onCreateFolder: (parentPath?: string) => void;
  onRenameEntry: (path: string, kind: 'file' | 'directory', newName: string) => Promise<boolean>;
  onDeleteEntry: (node: WorkspaceNode) => void;
  onClearPendingRename: () => void;
  onTriggerHelp: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  panelRef,
  width,
  getProgress,
  isMobile,
  rootName,
  nodes,
  activeFilePath,
  selectedFolderPath,
  expandedFolders,
  pendingRenamePath,
  isRefreshing,
  isOpen,
  onClose,
  onDragProgress,
  onDragRelease,
  onOpenDirectory,
  onRefreshTree,
  onRevealInFolder,
  onSelectFile,
  onToggleFolder,
  onCreateFile,
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
  onClearPendingRename,
  onTriggerHelp,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isGrabbing, setIsGrabbing] = useState(false);

  // 1:1 Pointer Drag Gesture State for BOTH Desktop & Mobile
  // (§2 Direct manipulation, §5 Velocity handoff, §6 Momentum projection, §9 Rubber-banding)
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startProgress: number;
    committed: boolean;
    immediate: boolean;
    tracker: VelocityTracker;
  } | null>(null);

  const beginDrag = (e: React.PointerEvent<HTMLElement>, immediate: boolean) => {
    if (!isOpen) return;
    if (!immediate) {
      const target = e.target as HTMLElement;
      if (target.closest('input, button, a')) return;
    }

    const tracker = new VelocityTracker(100);
    tracker.addSample(e.clientX);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startProgress: getProgress(),
      committed: immediate,
      immediate,
      tracker,
    };

    if (immediate) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsGrabbing(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    // Require 10px horizontal hysteresis on panel surface drag (§10)
    if (!drag.committed) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        dragRef.current = null;
        return;
      }
      if (Math.abs(dx) < 10) return;
      drag.committed = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsGrabbing(true);
    }

    drag.tracker.addSample(e.clientX);
    const rawProgress = drag.startProgress + dx / width;
    let nextProgress = rawProgress;

    // Soft rubber-banding past the fully-open boundary (§9)
    if (rawProgress > 1) {
      const overshootPx = (rawProgress - 1) * width;
      nextProgress = 1 + rubberband(overshootPx, width, 0.35) / width;
    } else if (rawProgress < 0) {
      nextProgress = 0;
    }

    onDragProgress(nextProgress);
  };

  const finishDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsGrabbing(false);

    if (!drag.committed) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const velocityPx = drag.tracker.getVelocity();
    const currentPx = getProgress() * width;
    const projectedPx = currentPx + projectMomentum(velocityPx, 0.992);
    const shouldOpen = projectedPx >= width * 0.48;
    onDragRelease(shouldOpen, velocityPx);
  };

  const headerBtnClass =
    'apple-press inline-flex items-center justify-center w-7 h-7 rounded-[8px] text-[#6e6e73] dark:text-[#a1a1a6] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40';

  return (
    <aside
      ref={panelRef}
      inert={!isOpen}
      onPointerDown={(e) => beginDrag(e, false)}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      style={{
        width: `${width}px`,
        transformOrigin: 'left center',
        pointerEvents: isOpen ? 'auto' : 'none',
      }}
      className={`apple-sidebar-glass flex flex-col select-none group/sidebar ${
        isMobile
          ? 'fixed inset-y-2.5 left-2.5 z-40 rounded-[20px]'
          : 'relative h-[calc(100%-20px)] my-2.5 ml-2.5 rounded-[18px]'
      }`}
    >
      {/* Tactile Right-Edge Drag Handle (Desktop & Touch) — Pull or flick to dismiss with spring + rubber-banding */}
      <div
        aria-hidden="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          beginDrag(e, true);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        title="Drag to close or stretch sidebar"
        className={`absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-24 z-30 flex items-center justify-center ${
          isGrabbing ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div
          className={`w-1 rounded-full transition-all duration-200 ${
            isGrabbing
              ? 'h-12 bg-[#0071e3] dark:bg-[#0a84ff] opacity-90'
              : 'h-8 bg-black/15 dark:bg-white/20 opacity-0 group-hover/sidebar:opacity-100 hover:bg-black/30 dark:hover:bg-white/40'
          }`}
        />
      </div>

      {/* Header: Workspace Root Name & Quick Folder Actions */}
      <div className="h-[52px] px-3.5 py-3 flex justify-between items-center gap-2 flex-shrink-0 border-b border-black/[0.06] dark:border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-[7px] bg-[#ff9500]/15 dark:bg-[#ff9f0a]/20 flex items-center justify-center flex-shrink-0">
            <FolderOpen size={14} strokeWidth={2} className="text-[#d97706] dark:text-[#ffb340]" />
          </div>
          <h1
            className="apple-heading font-semibold text-[13.5px] text-[#1d1d1f] dark:text-[#f5f5f7] truncate"
            title={rootName}
          >
            {rootName}
          </h1>
        </div>

        <div className="flex items-center gap-0.5 flex-shrink-0">
          <Tooltip content="Refresh Folder" position="bottom">
            <button
              type="button"
              onClick={onRefreshTree}
              className={headerBtnClass}
              aria-label="Refresh folder"
            >
              <RefreshCw
                size={14}
                strokeWidth={1.85}
                className={isRefreshing ? 'animate-spin' : ''}
              />
            </button>
          </Tooltip>

          {onRevealInFolder && (
            <Tooltip content="Show in Explorer" position="bottom">
              <button
                type="button"
                onClick={() => onRevealInFolder(activeFilePath ?? '')}
                className={headerBtnClass}
                aria-label="Show in Explorer"
              >
                <ExternalLink size={14} strokeWidth={1.85} />
              </button>
            </Tooltip>
          )}

          <Tooltip content="Open Another Folder (Ctrl+O)" position="bottom">
            <button
              type="button"
              onClick={onOpenDirectory}
              className={headerBtnClass}
              aria-label="Open folder"
            >
              <FolderOpen size={14} strokeWidth={1.85} />
            </button>
          </Tooltip>

          <button type="button" onClick={onClose} className={`md:hidden ${headerBtnClass}`}>
            <span className="sr-only">Close sidebar</span>
            <X size={16} strokeWidth={1.85} />
          </button>
        </div>
      </div>

      {/* Search & Create Actions */}
      <div className="px-3 pt-3 pb-2.5 space-y-2.5 flex-shrink-0">
        <div className="relative group">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#86868b] dark:text-[#8e8e93] pointer-events-none transition-colors group-focus-within:text-[#0071e3] dark:group-focus-within:text-[#0a84ff]"
            size={14}
            strokeWidth={2}
          />
          <input
            type="text"
            placeholder="Search files..."
            aria-label="Search files"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-7 py-1.5 bg-black/[0.045] dark:bg-white/[0.08] border border-transparent focus:border-[#0071e3]/40 dark:focus:border-[#0a84ff]/50 focus:bg-white/90 dark:focus:bg-[#2c2c2e]/95 rounded-[10px] text-[13px] text-[#1d1d1f] dark:text-[#f5f5f7] placeholder:text-[#86868b] dark:placeholder:text-[#8e8e93] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 dark:focus:ring-[#0a84ff]/25 transition-all"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear search"
              className="apple-press absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-black/15 dark:bg-white/20 text-white dark:text-[#1c1c1e] flex items-center justify-center hover:bg-black/25 dark:hover:bg-white/30"
            >
              <X size={10} strokeWidth={2.5} />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onCreateFile(selectedFolderPath)}
            className="apple-press flex items-center justify-center gap-1.5 bg-[#1d1d1f] dark:bg-[#f5f5f7] text-white dark:text-[#1d1d1f] py-1.5 px-2.5 rounded-[10px] text-[12.5px] font-medium shadow-[0_2px_6px_rgba(0,0,0,0.14)] hover:opacity-90"
          >
            <FilePlus size={13.5} strokeWidth={2} />
            <span>New File</span>
          </button>
          <button
            type="button"
            onClick={() => onCreateFolder(selectedFolderPath)}
            className="apple-press flex items-center justify-center gap-1.5 bg-white/60 dark:bg-white/[0.09] text-[#1d1d1f] dark:text-[#f5f5f7] py-1.5 px-2.5 rounded-[10px] text-[12.5px] font-medium hover:bg-white/85 dark:hover:bg-white/[0.14] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.07]"
          >
            <FolderPlus size={13.5} strokeWidth={2} />
            <span>New Folder</span>
          </button>
        </div>
      </div>

      {/* File Tree */}
      <div className="apple-scroll flex-1 overflow-y-auto px-2 pb-4 pt-0.5">
        <FileTree
          nodes={nodes}
          activeFilePath={activeFilePath}
          selectedFolderPath={selectedFolderPath}
          expandedFolders={expandedFolders}
          searchQuery={searchTerm}
          pendingRenamePath={pendingRenamePath}
          onClearPendingRename={onClearPendingRename}
          onSelectFile={onSelectFile}
          onToggleFolder={onToggleFolder}
          onCreateFileInFolder={(folderPath) => onCreateFile(folderPath)}
          onCreateFolderInFolder={(folderPath) => onCreateFolder(folderPath)}
          onRenameEntry={onRenameEntry}
          onDeleteEntry={onDeleteEntry}
        />
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2.5 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 flex-shrink-0">
        <span className="font-mono text-[11.5px] tracking-[0.02em] text-[#86868b] dark:text-[#8e8e93]">
          Stencil
        </span>
        <Tooltip content="About & Shortcuts" position="top">
          <button
            type="button"
            onClick={onTriggerHelp}
            className={headerBtnClass}
            aria-label="About Stencil"
          >
            <CircleHelp size={15} strokeWidth={1.85} />
          </button>
        </Tooltip>
      </div>
    </aside>
  );
};
