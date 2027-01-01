import { useDialogFocus } from '../hooks/useDialogFocus';
import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';

type ConfirmVariant = 'danger' | 'default';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  onConfirm,
  onCancel,
}) => {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [isBusy, setIsBusy] = useState(false);

  useDialogFocus(isOpen, dialogRef, cancelButtonRef, () => {
    if (!isBusy) onCancel();
  });

  if (!isOpen) return null;

  const confirmClasses =
    variant === 'danger'
      ? 'bg-[#ff3b30] hover:bg-[#e5352b] dark:bg-[#ff453a] dark:hover:bg-[#ff5e55] text-white shadow-[0_2px_8px_rgba(255,59,48,0.28)]'
      : 'bg-[#1d1d1f] dark:bg-[#f5f5f7] text-white dark:text-[#1d1d1f] hover:opacity-90 shadow-sm';

  const handleConfirm = async () => {
    if (isBusy) return;
    const result = onConfirm();
    if (result && typeof (result as Promise<void>).then === 'function') {
      try {
        setIsBusy(true);
        await result;
      } finally {
        setIsBusy(false);
      }
    }
  };

  return (
    <div
      className="apple-scrim-in fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--w0-scrim)] backdrop-blur-[6px]"
      onClick={() => {
        if (!isBusy) onCancel();
      }}
    >
      <div
        className="apple-sheet-glass apple-materialize-sheet rounded-[20px] w-full max-w-[420px] overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="w0-confirm-title"
        aria-describedby={description ? 'w0-confirm-desc' : undefined}
      >
        <div className="px-6 pt-5 pb-1 flex justify-between items-start gap-3">
          <h2
            id="w0-confirm-title"
            className="apple-heading text-[17px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] pt-0.5"
          >
            {title}
          </h2>
          <button
            onClick={() => {
              if (!isBusy) onCancel();
            }}
            className="apple-press inline-flex items-center justify-center w-7 h-7 rounded-full text-[#86868b] dark:text-[#8e8e93] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] flex-shrink-0"
            aria-label="Close dialog"
            disabled={isBusy}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="px-6 pt-2 pb-5">
          {description && (
            <p
              id="w0-confirm-desc"
              className="text-[13.5px] leading-[1.6] text-[#6e6e73] dark:text-[#a1a1a6]"
            >
              {description}
            </p>
          )}
        </div>

        <div className="px-6 pb-5 pt-1 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            onClick={onCancel}
            className="apple-press px-4 py-2 rounded-[11px] text-[13.5px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7] bg-black/[0.05] dark:bg-white/[0.09] hover:bg-black/[0.09] dark:hover:bg-white/[0.14]"
            disabled={isBusy}
          >
            {cancelLabel}
          </button>
          <button
            onClick={handleConfirm}
            className={`apple-press px-4 py-2 rounded-[11px] text-[13.5px] font-medium ${confirmClasses} ${
              isBusy ? 'opacity-70 pointer-events-none' : ''
            }`}
            disabled={isBusy}
          >
            {isBusy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
