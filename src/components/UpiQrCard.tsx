"use client";

import { useEffect, useMemo, useState } from "react";
import { buildUpiPaymentUri, generateUpiQrSvg, isValidUpiId } from "@/lib/upi";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { CloseIcon, MaximizeIcon, QrCodeIcon } from "./Icons";

interface UpiQrCardProps {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
  /** Pre-fill exact amount in UPI URI (for Business/Merchant UPI IDs). Keep false for personal UPI IDs. */
  lockAmount?: boolean;
  /** Compact mode for embedding inside modals; full mode for standalone previews. */
  compact?: boolean;
  /** Optional subtitle shown under amount (e.g. "Split UPI portion"). */
  subtitle?: string;
}

export function UpiQrCard({
  upiId,
  payeeName,
  amount,
  note,
  lockAmount = false,
  compact = false,
  subtitle,
}: UpiQrCardProps) {
  const [svg, setSvg] = useState<string>("");
  const [expanded, setExpanded] = useState(false);
  useEscapeKey(expanded, () => setExpanded(false));

  const valid = isValidUpiId(upiId) && amount > 0;

  const uri = useMemo(() => {
    if (!valid) return "";
    return buildUpiPaymentUri({ upiId, payeeName, amount, note, lockAmount });
  }, [valid, upiId, payeeName, amount, note, lockAmount]);

  useEffect(() => {
    let cancelled = false;
    if (!uri) {
      const id = setTimeout(() => {
        if (!cancelled) setSvg("");
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(id);
      };
    }
    generateUpiQrSvg(uri, 220)
      .then((markup) => {
        if (!cancelled) setSvg(markup);
      })
      .catch(() => {
        if (!cancelled) setSvg("");
      });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  if (!valid || !svg) return null;

  return (
    <>
      <div
        className={`rounded-2xl border border-emerald-200/90 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 ${
          compact ? "p-3" : "p-4"
        }`}
      >
        <div className="flex items-center gap-3.5">
          {/* Pure white quiet-zone container so scanners read reliably even in Dark Mode */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            title="Tap to enlarge QR for customer"
            className="shrink-0 bg-white p-1.5 rounded-xl border border-zinc-200 shadow-2xs hover:scale-[1.02] active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div
              className={compact ? "w-[96px] h-[96px] [&>svg]:w-full [&>svg]:h-full" : "w-[120px] h-[120px] [&>svg]:w-full [&>svg]:h-full"}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </button>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              <QrCodeIcon size={13} />
              <span>Scan &amp; Pay via UPI</span>
            </div>
            <div className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums leading-tight">
              ₹{Math.round(amount)}
            </div>
            {subtitle && (
              <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                {subtitle}
              </div>
            )}
            <div className="text-[11px] font-mono text-zinc-600 dark:text-zinc-300 truncate">
              {upiId.trim()}
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-white/10 hover:bg-zinc-100 dark:hover:bg-white/15 border border-zinc-200 dark:border-white/15 px-2.5 py-1 rounded-lg transition-colors"
              >
                <MaximizeIcon size={12} />
                <span>Show Customer QR</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Counter View Modal for Customer Scanning */}
      {expanded && (
        <div
          className="fixed inset-0 z-[60] bg-zinc-950/75 backdrop-blur-sm flex items-center justify-center p-4 pos-backdrop-in"
          role="dialog"
          aria-modal="true"
          aria-label="UPI Payment QR"
          onClick={() => setExpanded(false)}
        >
          <div
            className="w-full max-w-xs bg-white rounded-3xl p-6 shadow-2xl text-center space-y-3 pos-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                <QrCodeIcon size={15} />
                <span>UPI Payment</span>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="w-11 h-11 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-700"
                aria-label="Close QR"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="text-sm font-extrabold text-zinc-900 truncate">
              {payeeName || "Ponnusami Restaurant"}
            </div>
            <div className="text-3xl font-extrabold text-zinc-950 tabular-nums">
              ₹{Math.round(amount)}
            </div>
            {note && <div className="text-xs font-semibold text-zinc-500">{note}</div>}

            <div className="mx-auto w-[230px] h-[230px] p-2 bg-white border-2 border-zinc-200 rounded-2xl [&>svg]:w-full [&>svg]:h-full">
              <div dangerouslySetInnerHTML={{ __html: svg }} />
            </div>

            <div className="text-xs font-mono font-semibold text-zinc-600">{upiId.trim()}</div>
            <div className="text-[11px] font-medium text-zinc-500">
              Scan with any UPI app to pay
            </div>
          </div>
        </div>
      )}
    </>
  );
}
