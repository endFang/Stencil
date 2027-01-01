import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Edit2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Trash2,
} from 'lucide-react';
import {
  collectFolderPaths,
  filterTreeByQuery,
  findNodeByPath,
} from '../utils/workspace/pathUtils';
import { WorkspaceNode } from '../utils/workspace/types';
import { createSpringDriver, SpringHandle } from '../utils/springPhysics';

interface FileTreeProps {
  nodes: WorkspaceNode[];
  activeFilePath: string | null;
  selectedFolderPath: string;
  expandedFolders: Set<string>;
  searchQuery: string;
  pendingRenamePath: string | null;
  onClearPendingRename: () => void;
  onSelectFile: (path: string) => void;
  onToggleFolder: (path: string) => void;
  onCreateFileInFolder: (folderPath: string) => void;
  onCreateFolderInFolder: (folderPath: string) => void;
  onRenameEntry: (path: string, kind: 'file' | 'directory', newName: string) => Promise<boolean>;
  onDeleteEntry: (node: WorkspaceNode) => void;
}

export const FileTree: React.FC<FileTreeProps> = ({
  nodes,
  activeFilePath,
  selectedFolderPath,
  expandedFolders,
  searchQuery,
  pendingRenamePath,
  onClearPendingRename,
  onSelectFile,
  onToggleFolder,
  onCreateFileInFolder,
  onCreateFolderInFolder,
  onRenameEntry,
  onDeleteEntry,
}) => {
  const [editing, setEditing] = useState<{
    path: string;
    kind: 'file' | 'directory';
  } | null>(null);
  const [editValue, setEditValue] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef(false);

  // Spring-driven active file pill indicator (§3 Interruptibility, §4 Springs)
  // Drives transform via DOM ref so gliding never triggers 60–120fps React re-renders.
  const treeRef = useRef<HTMLDivElement>(null);
  const indicatorElRef = useRef<HTMLDivElement>(null);
  const indicatorTopRef = useRef(0);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const indicatorSpringRef = useRef<SpringHandle | null>(null);
  const hasPlacedIndicatorRef = useRef(false);
  const [indicator, setIndicator] = useState<{ height: number; visible: boolean }>({
    height: 0,
    visible: false,
  });

  const trimmedQuery = searchQuery.trim();
  const displayedNodes = useMemo(
    () => (trimmedQuery ? filterTreeByQuery(nodes, trimmedQuery) : nodes),
    [nodes, trimmedQuery],
  );

  const effectiveExpanded = useMemo(() => {
    if (!trimmedQuery) return expandedFolders;
    return new Set(collectFolderPaths(displayedNodes));
  }, [displayedNodes, expandedFolders, trimmedQuery]);

  // Initialize interruptible spring driver for the active selection pill
  useEffect(() => {
    const driver = createSpringDriver(
      0,
      (val) => {
        indicatorTopRef.current = val;
        if (indicatorElRef.current) {
          indicatorElRef.current.style.transform = `translate3d(0, ${val}px, 0)`;
        }
      },
      {
        dampingRatio: 0.78,
        response: 0.28,
        restDelta: 0.2,
        restSpeed: 0.5,
      },
    );
    indicatorSpringRef.current = driver;
    return () => {
      driver.stop();
      indicatorSpringRef.current = null;
    };
  }, []);

  // Measure active file row and glide indicator via spring
  useLayoutEffect(() => {
    const container = treeRef.current;
    const row = activeFilePath ? rowRefs.current.get(activeFilePath) : undefined;
    if (!container || !row || row.offsetHeight === 0) {
      hasPlacedIndicatorRef.current = false;
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const targetTop = rowRect.top - containerRect.top;
    const targetHeight = rowRect.height;

    if (!hasPlacedIndicatorRef.current) {
      hasPlacedIndicatorRef.current = true;
      indicatorTopRef.current = targetTop;
      setIndicator({ height: targetHeight, visible: true });
      indicatorSpringRef.current?.jump(targetTop);
    } else {
      setIndicator((prev) =>
        prev.height === targetHeight && prev.visible
          ? prev
          : { height: targetHeight, visible: true },
      );
      indicatorSpringRef.current?.setTarget(targetTop);
    }
  }, [activeFilePath, displayedNodes, effectiveExpanded]);

  // Enter inline rename automatically after creating a new file or folder
  useEffect(() => {
    if (!pendingRenamePath) return;
    const node = findNodeByPath(nodes, pendingRenamePath);
    if (!node) return;
    setEditing({ path: node.path, kind: node.kind });
    setEditValue(node.kind === 'file' ? node.title : node.name);
    onClearPendingRename();
  }, [nodes, pendingRenamePath, onClearPendingRename]);

  useEffect(() => {
    if (editing && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editing]);

  const startRename = (e: React.MouseEvent, node: WorkspaceNode) => {
    e.stopPropagation();
    setEditing({ path: node.path, kind: node.kind });
    setEditValue(node.kind === 'file' ? node.title : node.name);
  };

  const commitRename = async () => {
    if (!editing || isSubmittingRef.current) return;
    const target = editing;
    const trimmed = editValue.trim();
    if (!trimmed) {
      setEditing(null);
      return;
    }
    isSubmittingRef.current = true;
    try {
      await onRenameEntry(target.path, target.kind, trimmed);
    } finally {
      isSubmittingRef.current = false;
      setEditing(null);
    }
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitRename();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
    }
  };

  const actionBtnClass =
    'apple-press opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-within:opacity-100 p-1 rounded-[6px] text-[#86868b] dark:text-[#8e8e93] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-[opacity,background-color,color] duration-150';

  const renderNodes = (items: WorkspaceNode[], depth: number): React.ReactNode => {
    return items.map((node) => {
      const isEditing = editing?.path === node.path;
      const indentStyle = { paddingLeft: `${depth * 14 + 8}px` };

      if (node.kind === 'directory') {
        const isExpanded = effectiveExpanded.has(node.path);
        const isSelectedFolder = selectedFolderPath === node.path;

        return (
          <div key={node.path}>
            <div
              style={indentStyle}
              className={`apple-press-row relative z-10 group flex items-center justify-between pr-1.5 py-[6px] rounded-[9px] cursor-pointer ${
                isSelectedFolder
                  ? 'bg-black/[0.06] dark:bg-white/[0.09]'
                  : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.055]'
              }`}
              onClick={() => onToggleFolder(node.path)}
            >
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <span className="text-[#86868b] dark:text-[#8e8e93] flex-shrink-0 w-3.5 flex items-center justify-center">
                  <ChevronRight
                    size={13}
                    strokeWidth={2}
                    className={`transition-transform duration-[250ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] ${
                      isExpanded ? 'rotate-90' : 'rotate-0'
                    }`}
                  />
                </span>
                {isExpanded ? (
                  <FolderOpen
                    size={15}
                    strokeWidth={1.8}
                    className="text-[#d97706] dark:text-[#ffb340] flex-shrink-0"
                  />
                ) : (
                  <Folder
                    size={15}
                    strokeWidth={1.8}
                    className="text-[#d97706]/85 dark:text-[#ffb340]/85 flex-shrink-0"
                  />
                )}

                {isEditing ? (
                  <input
                    ref={editInputRef}
                    aria-label="Folder name"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={() => void commitRename()}
                    onKeyDown={handleRenameKeyDown}
                    onClick={(e) => e.stopPropagation()}
                    className="text-[13px] font-medium bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7] border border-[#0071e3]/50 dark:border-[#0a84ff]/60 focus:ring-2 focus:ring-[#0071e3]/25 dark:focus:ring-[#0a84ff]/30 focus:outline-none rounded-[6px] px-1.5 py-0.5 w-full"
                  />
                ) : (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFolder(node.path);
                    }}
                    className="flex-1 min-w-0 text-left text-[13px] font-medium tracking-[-0.008em] text-[#1d1d1f]/85 dark:text-[#f5f5f7]/90 truncate rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0071e3]"
                  >
                    {node.name}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-0.5 flex-shrink-0">
                {isEditing ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      void commitRename();
                    }}
                    className="apple-press p-1 text-[#34c759] dark:text-[#30d158] rounded-[6px] hover:bg-[#34c759]/10"
                    aria-label="Save folder name"
                  >
                    <Check size={13} strokeWidth={2.2} />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateFileInFolder(node.path);
                      }}
                      className={`${actionBtnClass} hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7]`}
                      aria-label={`New document in ${node.name}`}
                      title="New document here"
                    >
                      <FilePlus size={12.5} strokeWidth={1.9} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateFolderInFolder(node.path);
                      }}
                      className={`${actionBtnClass} hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7]`}
                      aria-label={`New subfolder in ${node.name}`}
                      title="New subfolder here"
                    >
                      <FolderPlus size={12.5} strokeWidth={1.9} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => startRename(e, node)}
                      className={`${actionBtnClass} hover:text-[#0071e3] dark:hover:text-[#409cff]`}
                      aria-label={`Rename folder ${node.name}`}
                      title="Rename folder"
                    >
                      <Edit2 size={12.5} strokeWidth={1.9} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteEntry(node);
                      }}
                      className={`${actionBtnClass} hover:text-[#ff3b30] dark:hover:text-[#ff453a]`}
                      aria-label={`Delete folder ${node.name}`}
                      title="Move folder to Trash"
                    >
                      <Trash2 size={12.5} strokeWidth={1.9} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {isExpanded && node.children.length > 0 && (
              <div className="mt-0.5 space-y-0.5">{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isActive = activeFilePath === node.path;

      return (
        <div
          key={node.path}
          ref={(el) => {
            if (el) {
              rowRefs.current.set(node.path, el);
            } else {
              rowRefs.current.delete(node.path);
            }
          }}
          style={indentStyle}
          className={`apple-press-row relative z-10 group flex items-center justify-between pr-1.5 py-[6px] rounded-[9px] cursor-pointer ${
            isActive && !indicator.visible
              ? 'bg-[#0071e3]/[0.12] dark:bg-[#0a84ff]/[0.22] ring-1 ring-inset ring-[#0071e3]/[0.16] dark:ring-[#0a84ff]/[0.26]'
              : isActive
                ? ''
                : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.055]'
          }`}
          onClick={() => onSelectFile(node.path)}
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <FileText
              size={14.5}
              strokeWidth={1.8}
              className={`flex-shrink-0 transition-colors ${
                isActive
                  ? 'text-[#0071e3] dark:text-[#409cff]'
                  : 'text-[#86868b] dark:text-[#8e8e93]'
              }`}
            />

            {isEditing ? (
              <input
                ref={editInputRef}
                aria-label="Document title"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={() => void commitRename()}
                onKeyDown={handleRenameKeyDown}
                onClick={(e) => e.stopPropagation()}
                className="text-[13px] font-medium bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7] border border-[#0071e3]/50 dark:border-[#0a84ff]/60 focus:ring-2 focus:ring-[#0071e3]/25 dark:focus:ring-[#0a84ff]/30 focus:outline-none rounded-[6px] px-1.5 py-0.5 w-full"
              />
            ) : (
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFile(node.path);
                }}
                className="flex items-center gap-1.5 flex-1 min-w-0 text-left rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0071e3]"
              >
                <span
                  className={`text-[13px] tracking-[-0.008em] truncate transition-colors ${
                    isActive
                      ? 'font-semibold text-[#005bb5] dark:text-[#7cc4ff]'
                      : 'text-[#1d1d1f]/85 dark:text-[#f5f5f7]/85'
                  }`}
                >
                  {node.title}
                </span>
                {node.extension === '.txt' && (
                  <span className="text-[9.5px] font-mono uppercase apple-micro-label px-1.5 py-[1px] rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[#6e6e73] dark:text-[#a1a1a6] flex-shrink-0">
                    txt
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 flex-shrink-0">
            {isEditing ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  void commitRename();
                }}
                className="apple-press p-1 text-[#34c759] dark:text-[#30d158] rounded-[6px] hover:bg-[#34c759]/10"
                aria-label="Save document title"
              >
                <Check size={13} strokeWidth={2.2} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => startRename(e, node)}
                  className={`${actionBtnClass} hover:text-[#0071e3] dark:hover:text-[#409cff]`}
                  aria-label={`Rename ${node.title}`}
                  title="Rename"
                >
                  <Edit2 size={12.5} strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEntry(node);
                  }}
                  className={`${actionBtnClass} hover:text-[#ff3b30] dark:hover:text-[#ff453a]`}
                  aria-label={`Delete ${node.title}`}
                  title="Move to Trash"
                >
                  <Trash2 size={12.5} strokeWidth={1.9} />
                </button>
              </>
            )}
          </div>
        </div>
      );
    });
  };

  if (displayedNodes.length === 0) {
    return (
      <div className="text-center py-12 px-4 text-[#86868b] dark:text-[#8e8e93] text-[13px] leading-relaxed">
        {trimmedQuery
          ? 'No matching files found.'
          : 'This folder has no Markdown or text files yet.'}
      </div>
    );
  }

  return (
    <div ref={treeRef} className="relative space-y-0.5">
      {/* Spring-Gliding Active File Selection Pill */}
      {indicator.visible && (
        <div
          ref={indicatorElRef}
          aria-hidden="true"
          style={{
            transform: `translate3d(0, ${indicatorTopRef.current}px, 0)`,
            height: `${indicator.height}px`,
          }}
          className="pointer-events-none absolute inset-x-0 top-0 z-0 rounded-[9px] bg-[#0071e3]/[0.13] dark:bg-[#0a84ff]/[0.24] ring-1 ring-inset ring-[#0071e3]/[0.18] dark:ring-[#0a84ff]/[0.3] shadow-[0_1px_3px_rgba(0,113,227,0.08)]"
        />
      )}
      {renderNodes(displayedNodes, 0)}
    </div>
  );
};
