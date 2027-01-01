import { useDialogFocus } from '../hooks/useDialogFocus';
import React, { useRef } from 'react';
import {
  X,
  Eye,
  Download,
  ClipboardPen,
  Layout,
  TextSearch,
  Code2,
  FolderOpen,
} from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const builtBy: {
    name: string;
    href?: string;
    links: Array<{ label: string; href: string }>;
  } = {
    name: 'endFang',
    links: [],
  };

  useDialogFocus(isOpen, dialogRef, closeButtonRef, onClose);

  if (!isOpen) return null;

  const features = [
    {
      icon: <FolderOpen size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#ff9500]/12 dark:bg-[#ff9f0a]/18 text-[#d97706] dark:text-[#ffb340]',
      title: 'Local Folder Workspace',
      description:
        'Open any folder on your computer to read and write .md / .txt files directly. Changes autosave and deleted items move safely to Trash.',
    },
    {
      icon: <Layout size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#0071e3]/12 dark:bg-[#0a84ff]/18 text-[#0071e3] dark:text-[#409cff]',
      title: 'Distraction-Free Writing',
      description: 'The UI fades away automatically while you type.',
    },
    {
      icon: <ClipboardPen size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#00a896]/12 dark:bg-[#5ac8fa]/18 text-[#00897b] dark:text-[#5ac8fa]',
      title: 'Smart Pasting',
      description:
        'Text pasted from other sources is highlighted so you can maintain your own voice.',
    },
    {
      icon: <Eye size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#5856d6]/12 dark:bg-[#5e5ce6]/20 text-[#5856d6] dark:text-[#7d7aff]',
      title: 'Focus Mode',
      description: 'Highlight the current paragraph and dim the rest to stay focused.',
    },
    {
      icon: <TextSearch size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#ff2d55]/12 dark:bg-[#ff375f]/18 text-[#e01e5a] dark:text-[#ff6482]',
      title: 'Style Check',
      description: 'Identify weasel words, adverbs, and passive voice to tighten your prose.',
    },
    {
      icon: <Download size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#34c759]/12 dark:bg-[#30d158]/18 text-[#248a3d] dark:text-[#30d158]',
      title: 'Export Options',
      description: 'Download your work as Markdown, HTML, or PDF. Press Ctrl+S anytime to save.',
    },
    {
      icon: <Code2 size={19} strokeWidth={1.85} />,
      badgeClass: 'bg-[#ff9500]/12 dark:bg-[#ff9f0a]/18 text-[#c95b00] dark:text-[#ff9f0a]',
      title: 'WYSIWYG & Markdown Mode',
      description:
        'Write with rendered formatting by default, or switch to raw Markdown source anytime (Ctrl+/).',
    },
  ];

  return (
    <div
      className="apple-scrim-in fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--w0-scrim)] backdrop-blur-[8px]"
      onClick={onClose}
    >
      <div
        className="apple-sheet-glass apple-materialize-sheet rounded-[22px] w-full max-w-[640px] overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="w0-help-title"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex justify-between items-center">
          <h2
            id="w0-help-title"
            className="apple-heading text-[18px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-2"
          >
            Stencil Features
          </h2>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            className="apple-press inline-flex items-center justify-center w-7 h-7 rounded-full text-[#86868b] dark:text-[#8e8e93] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
            aria-label="Close help dialog"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        {/* Content */}
        <div className="apple-scroll px-6 py-5 overflow-y-auto max-h-[68vh]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
            {features.map((feature, index) => (
              <div key={index} className="flex items-start gap-3.5">
                <div
                  className={`flex-shrink-0 w-9 h-9 rounded-[11px] flex items-center justify-center mt-0.5 ${feature.badgeClass}`}
                >
                  {feature.icon}
                </div>
                <div className="min-w-0">
                  <h3 className="apple-heading text-[14px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    {feature.title}
                  </h3>
                  <p className="text-[13px] text-[#6e6e73] dark:text-[#a1a1a6] mt-0.5 leading-[1.55]">
                    {feature.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 pt-3 pb-5 border-t border-black/[0.05] dark:border-white/[0.07] flex flex-col items-center gap-3">
          <button
            onClick={onClose}
            className="apple-press bg-[#1d1d1f] dark:bg-[#f5f5f7] text-white dark:text-[#1d1d1f] px-12 py-2 rounded-full text-[13.5px] font-medium hover:opacity-90 shadow-[0_2px_8px_rgba(0,0,0,0.14)]"
          >
            Got it
          </button>

          <div className="text-[12px] text-[#86868b] dark:text-[#8e8e93] text-center">
            <span>Built by </span>
            {builtBy.href ? (
              <a
                href={builtBy.href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2 decoration-black/25 dark:decoration-white/25 hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] transition-colors"
              >
                {builtBy.name}
              </a>
            ) : (
              <span className="font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">{builtBy.name}</span>
            )}
            {builtBy.links.length > 0 ? <span className="mx-2 opacity-50">•</span> : null}
            {builtBy.links.map((link, idx) => (
              <React.Fragment key={link.href}>
                <a
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2 decoration-black/25 dark:decoration-white/25 hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] transition-colors"
                >
                  {link.label}
                </a>
                {idx < builtBy.links.length - 1 ? <span className="mx-2 opacity-50">•</span> : null}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
