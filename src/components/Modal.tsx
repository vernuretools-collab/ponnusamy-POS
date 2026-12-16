"use client";

import { useId, type ReactNode } from "react";
import { CloseIcon } from "@/components/Icons";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASS: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-xl",
};

/**
 * Shared accessible modal shell for Ponnusami POS.
 * Provides role="dialog", aria-modal, aria-labelledby, Escape + backdrop close,
 * consistent overlay styling, entry motion and a 44px close button.
 */
export function Modal({ open, title, description, onClose, children, footer, size = "md" }: ModalProps) {
  const titleId = useId();
  useEscapeKey(open, onClose);

  if (!open) return null;

  return (
    <div
      className={OVERLAY_CLASS}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        className={`w-full ${SIZE_CLASS[size]} bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-zinc-200/80 dark:border-white/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight">
              {title}
            </h2>
            {description && <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-11 h-11 -mr-2 -mt-1 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-500 dark:text-zinc-400 flex items-center justify-center transition-colors shrink-0"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="p-6">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-zinc-200/80 dark:border-white/10 bg-zinc-50/80 dark:bg-[#14161b] flex justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export const modalBtnSecondary =
  "min-h-11 px-4 rounded-xl bg-white dark:bg-white/10 hover:bg-zinc-100 dark:hover:bg-white/15 border border-zinc-200 dark:border-white/10 text-zinc-800 dark:text-zinc-100 text-sm font-bold transition-all active:scale-[0.98]";

export const modalBtnPrimary =
  "min-h-11 px-5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-sm font-bold shadow-xs transition-all active:scale-[0.98]";

export const modalInput =
  "w-full min-h-11 px-3.5 py-2.5 rounded-xl bg-white dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600 transition-all";
