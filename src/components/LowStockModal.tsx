"use client";

import Link from "next/link";
import { AlertTriangleIcon, BoxesIcon, CloseIcon, PlusIcon } from "@/components/Icons";
import type { InventoryItem } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

interface LowStockModalProps {
  open: boolean;
  items: InventoryItem[];
  onClose: () => void;
  onQuickRestock: (item: InventoryItem, addQty: number) => void;
  showInventoryLink?: boolean;
}

export function LowStockModal({
  open,
  items,
  onClose,
  onQuickRestock,
  showInventoryLink = true,
}: LowStockModalProps) {
  useEscapeKey(open && items.length > 0, onClose);
  if (!open || items.length === 0) return null;

  const outCount = items.filter((i) => i.currentStock <= 0).length;
  const lowCount = items.length - outCount;

  return (
    <div
      className={OVERLAY_CLASS}
      role="dialog"
      aria-modal="true"
      aria-labelledby="low-stock-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Solid Header (No Gradient) */}
        <div className="relative px-6 py-5 bg-red-700 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center shrink-0 shadow-sm">
                <AlertTriangleIcon size={22} className="text-amber-100 animate-pulse" />
              </div>
              <div>
                <h2 id="low-stock-modal-title" className="text-lg font-extrabold tracking-tight leading-tight">
                  Low Stock Attention Needed
                </h2>
                <p className="text-xs text-red-100 mt-0.5 font-medium">
                  {outCount > 0 ? `${outCount} out of stock` : ""}
                  {outCount > 0 && lowCount > 0 ? " · " : ""}
                  {lowCount > 0 ? `${lowCount} running low` : ""} — restock to keep dishes available
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors shrink-0"
              aria-label="Close low stock alert"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        {/* Ingredient Cards with Visual Stock Bars & 1-Tap Restock */}
        <div className="p-5 max-h-[58vh] overflow-y-auto space-y-3">
          {items.map((item) => {
            const isOut = item.currentStock <= 0;
            const ratio = item.minStock > 0 ? Math.min(100, Math.round((item.currentStock / item.minStock) * 100)) : 0;
            const quickAdd = Math.max(1, Math.ceil(item.minStock * 2));

            return (
              <div
                key={item.id}
                className={`rounded-2xl p-3.5 border transition-all ${
                  isOut
                    ? "bg-red-50/70 dark:bg-red-500/10 border-red-200 dark:border-red-500/30"
                    : "bg-amber-50/60 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                        {item.name}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          isOut
                            ? "bg-red-600 text-white"
                            : "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-400/40"
                        }`}
                      >
                        {isOut ? "Out of Stock" : "Low Stock"}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 tabular-nums">
                      Current:{" "}
                      <span className={`font-extrabold ${isOut ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}>
                        {item.currentStock} {item.unit}
                      </span>{" "}
                      / Min: {item.minStock} {item.unit}
                      {item.supplier ? ` · ${item.supplier}` : ""}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onQuickRestock(item, quickAdd)}
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 dark:bg-emerald-600 hover:bg-zinc-800 dark:hover:bg-emerald-700 active:scale-[0.97] text-white text-xs font-extrabold flex items-center gap-1 shrink-0 shadow-xs transition-all tabular-nums"
                  >
                    <PlusIcon size={13} />
                    <span>
                      {quickAdd} {item.unit}
                    </span>
                  </button>
                </div>

                {/* Stock Level Bar */}
                <div className="mt-2.5 h-1.5 w-full rounded-full bg-zinc-200/90 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isOut ? "bg-red-600" : "bg-amber-500"
                    }`}
                    style={{ width: `${Math.max(isOut ? 4 : 12, ratio)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-zinc-50 dark:bg-[#14161b] border-t border-zinc-200/80 dark:border-white/10 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-white/10 hover:bg-zinc-100 dark:hover:bg-white/15 border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-bold transition-colors"
          >
            Dismiss for Now
          </button>

          {showInventoryLink && (
            <Link
              href="/admin/inventory"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shadow-xs transition-all"
            >
              <BoxesIcon size={15} />
              <span>Open Inventory</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
