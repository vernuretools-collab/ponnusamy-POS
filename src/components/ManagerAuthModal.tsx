"use client";

import { useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { AlertTriangleIcon, CloseIcon, MinusIcon, PlusIcon, ShieldUserIcon } from "./Icons";

interface ManagerAuthModalProps {
  title: string;
  subtitle: string;
  impactLabel: string;
  quickReasons: string[];
  confirmLabel: string;
  /** Optional quantity selector (e.g. cancel 1, 2, or 3 out of 3 sent items). */
  maxQty?: number;
  itemName?: string;
  unitPrice?: number;
  /** Optional checkbox to restore recipe stock when a KOT item is cancelled before cooking. */
  showRestoreStockToggle?: boolean;
  defaultRestoreStock?: boolean;
  onConfirm: (
    reason: string,
    managerPin: string,
    qty: number,
    restoreStock?: boolean
  ) => { ok: boolean; error?: string };
  onClose: () => void;
}

export function ManagerAuthModal({
  title,
  subtitle,
  impactLabel,
  quickReasons,
  confirmLabel,
  maxQty,
  itemName,
  unitPrice,
  showRestoreStockToggle = false,
  defaultRestoreStock = false,
  onConfirm,
  onClose,
}: ManagerAuthModalProps) {
  const { verifyManagerPin } = useStore();
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [qty, setQty] = useState(1);
  const [restoreStock, setRestoreStock] = useState(defaultRestoreStock);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  useEscapeKey(true, onClose);

  const showQtyPicker = typeof maxQty === "number" && maxQty > 1;
  const safeQty = showQtyPicker ? Math.min(Math.max(1, qty), maxQty) : 1;
  const remainingQty = showQtyPicker ? maxQty - safeQty : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!reason.trim()) {
      setError("Please select or enter a reason.");
      return;
    }
    if (pin.trim().length !== 4) {
      setError("Enter a 4-digit Manager or Owner PIN.");
      return;
    }
    setSubmitting(true);
    try {
      const verified = await verifyManagerPin(pin.trim());
      if (!verified.ok) {
        setError(verified.error ?? "Invalid Manager or Owner PIN.");
        setPin("");
        requestAnimationFrame(() => pinInputRef.current?.focus());
        return;
      }
      const res = onConfirm(reason.trim(), pin.trim(), safeQty, showRestoreStockToggle ? restoreStock : false);
      if (!res.ok) {
        setError(res.error ?? "Authorization failed.");
        setPin("");
        requestAnimationFrame(() => pinInputRef.current?.focus());
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-zinc-950/60 backdrop-blur-sm flex items-center justify-center p-4 pos-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-red-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldUserIcon size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight truncate">{title}</h2>
              <p className="text-xs text-red-100 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors"
            aria-label="Close"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {/* Action Summary */}
          <div className="p-3 rounded-2xl bg-red-50/90 dark:bg-red-500/10 border border-red-200/80 dark:border-red-500/30 flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
            <AlertTriangleIcon size={16} className="shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div>
              <div className="font-extrabold">
                {showQtyPicker && itemName && unitPrice !== undefined
                  ? `Cancel ${safeQty}× ${itemName} (₹${safeQty * unitPrice}) · Remaining to cook: ${remainingQty}`
                  : impactLabel}
              </div>
              <div className="text-[11px] opacity-85 mt-0.5">
                This action is permanently recorded in the Owner Audit Log with approver details.
              </div>
            </div>
          </div>

          {/* Optional Cancel Quantity Picker */}
          {showQtyPicker && (
            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-zinc-800 dark:text-zinc-100">Quantity to Cancel</div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  Out of {maxQty} sent · {remainingQty} will remain active
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center border border-zinc-200 dark:border-white/15 rounded-xl overflow-hidden bg-white dark:bg-[#181a20]">
                  <button
                    type="button"
                    disabled={safeQty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                    aria-label="Decrease cancel quantity"
                  >
                    <MinusIcon size={14} />
                  </button>
                  <span className="w-8 text-center text-sm font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                    {safeQty}
                  </span>
                  <button
                    type="button"
                    disabled={safeQty >= maxQty}
                    onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                    className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                    aria-label="Increase cancel quantity"
                  >
                    <PlusIcon size={14} />
                  </button>
                </div>
                {safeQty < maxQty && (
                  <button
                    type="button"
                    onClick={() => setQty(maxQty)}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-200/80 dark:bg-white/10 hover:bg-zinc-300/80 dark:hover:bg-white/15 text-[11px] font-bold text-zinc-800 dark:text-zinc-100"
                  >
                    All ({maxQty})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Optional Restore Recipe Stock Toggle */}
          {showRestoreStockToggle && (
            <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/30 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={restoreStock}
                onChange={(e) => setRestoreStock(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-emerald-600 shrink-0"
              />
              <div className="text-xs">
                <div className="font-bold text-emerald-900 dark:text-emerald-200">
                  Restore ingredients to inventory (not yet cooked)
                </div>
                <div className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 mt-0.5">
                  Uncheck if the dish was already cooked or wasted in the kitchen.
                </div>
              </div>
            </label>
          )}

          {/* Mandatory Reason */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-200">
              Reason (Required)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickReasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setReason(r);
                    if (error) setError("");
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                    reason === r
                      ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-zinc-900 dark:border-white"
                      : "bg-zinc-50 dark:bg-white/5 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError("");
              }}
              placeholder="Or type a custom reason..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#14161b] border border-zinc-300 dark:border-white/15 text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:border-red-500"
            />
          </div>

          {/* Manager / Owner 4-Digit PIN */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-200">
              Manager / Owner 4-Digit PIN
            </label>
            <input
              ref={pinInputRef}
              name="manager-pin"
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="new-password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, "").slice(0, 4));
                if (error) setError("");
              }}
              placeholder="••••"
              className="w-full px-4 py-3 rounded-xl bg-white dark:bg-[#14161b] border border-zinc-300 dark:border-white/15 text-center text-xl font-extrabold tracking-[0.5em] text-zinc-900 dark:text-zinc-50 focus:outline-none focus:border-red-500 tabular-nums"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-xs font-bold text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 font-bold text-sm transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white font-bold text-sm shadow-xs transition-all"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
