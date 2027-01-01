import React from 'react';
import { FolderOpen, Moon, Sun, CircleHelp, Loader2, Feather } from 'lucide-react';
import { Tooltip } from './Tooltip';

interface WorkspaceWelcomeProps {
  isSupported: boolean;
  isInitializing: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenDirectory: () => void;
  onTriggerHelp: () => void;
  onDismissError: () => void;
}

export const WorkspaceWelcome: React.FC<WorkspaceWelcomeProps> = ({
  isSupported,
  isInitializing,
  error,
  theme,
  onToggleTheme,
  onOpenDirectory,
  onTriggerHelp,
  onDismissError,
}) => {
  const iconBtnClass =
    'apple-press inline-flex items-center justify-center w-8 h-8 rounded-[9px] text-[#6e6e73] dark:text-[#a1a1a6] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:bg-black/[0.05] dark:hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40';

  return (
    <div className="apple-ambient-shell flex h-dvh flex-col text-[#1d1d1f] dark:text-[#f5f5f7] transition-colors">
      {/* Minimal Top Bar */}
      <header className="h-14 px-4 flex items-center justify-end gap-1">
        <Tooltip
          content={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
          position="bottom"
        >
          <button
            onClick={onToggleTheme}
            className={iconBtnClass}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {theme === 'light' ? (
              <Moon size={16} strokeWidth={1.85} />
            ) : (
              <Sun size={16} strokeWidth={1.85} />
            )}
          </button>
        </Tooltip>
        <Tooltip content="About" position="bottom">
          <button onClick={onTriggerHelp} className={iconBtnClass} aria-label="About Stencil">
            <CircleHelp size={16} strokeWidth={1.85} />
          </button>
        </Tooltip>
      </header>

      {/* Centered Editorial Welcome */}
      <main className="flex-1 flex items-center justify-center px-6 pb-16">
        <div className="w-full max-w-[26rem] text-center space-y-7">
          {/* App Emblem + Optical Typography */}
          <div className="space-y-4">
            <div className="mx-auto w-16 h-16 rounded-[18px] apple-popover-glass flex items-center justify-center text-[#1d1d1f] dark:text-[#f5f5f7]">
              <Feather size={26} strokeWidth={1.65} />
            </div>

            <div className="space-y-2.5">
              <h1 className="apple-display-title font-mono text-[2.25rem] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                Stencil
              </h1>
              <p className="text-[14.5px] text-[#6e6e73] dark:text-[#a1a1a6] leading-[1.65] tracking-[-0.005em]">
                Open a local folder to write directly in your Markdown and text files. Changes save
                automatically to disk, and deleted items move safely to the Trash.
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 px-4 py-3 text-left text-[13px] rounded-[14px] bg-[#ff9500]/12 dark:bg-[#ff9f0a]/16 text-[#7c3d00] dark:text-[#ffd18a] border border-[#ff9500]/25 dark:border-[#ff9f0a]/25"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={onDismissError}
                className="apple-press text-xs font-semibold underline underline-offset-2 flex-shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {isInitializing ? (
            <div className="flex items-center justify-center gap-2.5 py-3 text-[13.5px] text-[#6e6e73] dark:text-[#a1a1a6]">
              <Loader2 size={16} className="animate-spin text-[#0071e3] dark:text-[#0a84ff]" />
              <span>Opening your last folder…</span>
            </div>
          ) : isSupported ? (
            <div className="pt-1 space-y-4">
              <button
                type="button"
                onClick={onOpenDirectory}
                className="apple-press inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-full bg-[#1d1d1f] dark:bg-[#f5f5f7] text-white dark:text-[#1d1d1f] text-[14px] font-medium shadow-[0_6px_20px_-4px_rgba(0,0,0,0.22)] dark:shadow-[0_6px_22px_-4px_rgba(0,0,0,0.6)] hover:opacity-90"
              >
                <FolderOpen size={17} strokeWidth={1.9} />
                Open Local Folder
              </button>
              <p className="text-[12px] text-[#86868b] dark:text-[#8e8e93] flex items-center justify-center gap-1.5 flex-wrap">
                <span>Supports</span>
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-[6px] bg-black/[0.045] dark:bg-white/[0.075] text-[#6e6e73] dark:text-[#a1a1a6]">
                  .md
                </span>
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-[6px] bg-black/[0.045] dark:bg-white/[0.075] text-[#6e6e73] dark:text-[#a1a1a6]">
                  .markdown
                </span>
                <span>and</span>
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-[6px] bg-black/[0.045] dark:bg-white/[0.075] text-[#6e6e73] dark:text-[#a1a1a6]">
                  .txt
                </span>
                <span>files</span>
              </p>
            </div>
          ) : (
            <div className="apple-popover-glass rounded-[16px] p-4 text-[13.5px] text-[#6e6e73] dark:text-[#a1a1a6] space-y-1.5 text-left">
              <p className="apple-heading font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                Desktop Runtime Required
              </p>
              <p className="text-[12.5px] leading-relaxed">
                Local folder editing runs inside the Stencil desktop app. Launch it with{' '}
                <code className="font-mono text-[11.5px] px-1.5 py-0.5 rounded-[5px] bg-black/[0.05] dark:bg-white/[0.09] text-[#1d1d1f] dark:text-[#f5f5f7]">
                  npm run dev
                </code>{' '}
                or open the installed desktop application.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
