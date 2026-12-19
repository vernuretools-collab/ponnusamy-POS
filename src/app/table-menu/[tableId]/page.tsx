"use client";

import { useParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { DishImage } from "@/components/DishImage";
import { AlertTriangleIcon, BellIcon, CheckIcon, ReceiptIcon, SearchIcon, VegBadge } from "@/components/Icons";
import { useStore } from "@/lib/store";
import type { WaiterCallReason } from "@/lib/types";

const REASON_LABEL: Record<WaiterCallReason, string> = {
  WAITER: "Waiter Called",
  WATER: "Water Requested",
  BILL: "Bill Requested",
};

export default function TableMenuPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f6f5f1] dark:bg-[#0f1115] text-zinc-500 dark:text-zinc-400 font-semibold">
          Loading menu...
        </div>
      }
    >
      <TableMenuInner />
    </Suspense>
  );
}

function TableMenuInner() {
  const params = useParams<{ tableId: string }>();
  const { ready, settings, tables, categories, menu, inventory, recipes, waiterCalls, callWaiter } = useStore();
  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);
  const [callCooldown, setCallCooldown] = useState(false);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const isDark = window.localStorage.getItem("ponnusami_theme") === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f5f1] dark:bg-[#0f1115] text-zinc-500 font-semibold">
        Loading {settings.name} menu...
      </div>
    );
  }

  // Match by table id or table name (case-insensitive, e.g. /table-menu/t1 or /table-menu/T1)
  const rawParam = decodeURIComponent(params.tableId ?? "").trim();
  const table =
    tables.find((t) => t.id === rawParam) ??
    tables.find((t) => t.name.toLowerCase() === rawParam.toLowerCase()) ??
    null;

  if (!table) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f5f1] dark:bg-[#0f1115] text-zinc-900 dark:text-zinc-50 p-6">
        <div className="max-w-sm w-full pos-card rounded-3xl p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <AlertTriangleIcon size={24} />
          </div>
          <h1 className="text-lg font-extrabold tracking-tight">Table Not Found</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            This QR link{rawParam ? ` (${rawParam})` : ""} does not match an active table at {settings.name}. Please scan the updated table QR code or ask a staff member for assistance.
          </p>
        </div>
      </div>
    );
  }

  const invById = new Map(inventory.map((i) => [i.id, i]));
  const isDishOutOfStock = (menuItemId: string, available: boolean) => {
    if (!available) return true;
    const recipe = recipes[menuItemId] ?? [];
    for (const line of recipe) {
      const inv = invById.get(line.inventoryItemId);
      if (!inv) continue;
      if (inv.currentStock + 1e-9 < line.qtyPerDish) return true;
    }
    return false;
  };

  const activeCallsForTable = waiterCalls.filter((c) => c.tableId === table.id);

  const filteredMenu = menu.filter((m) => {
    const matchCat = selectedCat === "ALL" || m.categoryId === selectedCat;
    const matchSearch = !search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchVeg = !vegOnly || m.isVeg;
    return matchCat && matchSearch && matchVeg;
  });

  const isBlocked = table.status === "BLOCKED";

  function handleCall(reason: WaiterCallReason) {
    if (!table || isBlocked || callCooldown) return;
    callWaiter(table.id, reason);
    setLastFeedback(`${REASON_LABEL[reason]} for Table ${table.name} — our staff is on the way!`);
    setCallCooldown(true);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setLastFeedback(null), 5000);
    cooldownTimerRef.current = setTimeout(() => setCallCooldown(false), 10000);
  }

  return (
    <div className="min-h-screen bg-[#f6f5f1] dark:bg-[#0f1115] text-zinc-900 dark:text-zinc-50 pb-28">
      {/* Locked Customer Header (No Staff POS Navigation) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#14161b]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-white/10">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-red-700 flex items-center justify-center font-extrabold text-lg text-amber-100 shrink-0">
              P
            </div>
            <div className="truncate">
              <div className="font-extrabold text-base tracking-tight leading-tight truncate">
                {settings.name}
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Digital Table Menu · Tap Call Waiter anytime
              </div>
            </div>
          </div>

          {table && (
            <span className="px-3.5 py-1.5 rounded-full bg-red-700 text-white text-xs sm:text-sm font-extrabold shrink-0">
              Table {table.name}
            </span>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-5 space-y-4">
        {/* Live Confirmation / Active Call Banner */}
        {(lastFeedback || activeCallsForTable.length > 0) && (
          <div className="px-4 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-between gap-3 shadow-sm pos-modal-in">
            <div className="flex items-center gap-2.5">
              <CheckIcon size={18} className="shrink-0" />
              <span>
                {lastFeedback ??
                  `${REASON_LABEL[activeCallsForTable[0].reason]} — our waiter has been notified for Table ${table?.name}.`}
              </span>
            </div>
          </div>
        )}

        {/* Search + Veg Filter */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:border-red-600"
            />
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all ${
              vegOnly
                ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300"
                : "bg-white dark:bg-[#181a20] border-zinc-200/90 dark:border-white/10 text-zinc-700 dark:text-zinc-200"
            }`}
          >
            <VegBadge isVeg />
            <span>Veg Only</span>
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar bg-white/90 dark:bg-[#181a20] p-1.5 rounded-2xl border border-zinc-200/80 dark:border-white/10">
          <button
            type="button"
            onClick={() => setSelectedCat("ALL")}
            className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              selectedCat === "ALL"
                ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5"
            }`}
          >
            All Dishes
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCat(c.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                selectedCat === c.id
                  ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                  : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Visual Menu Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
          {filteredMenu.map((item) => {
            const soldOut = isDishOutOfStock(item.id, item.available);
            return (
            <div
              key={item.id}
              className={`rounded-2xl border bg-white dark:bg-[#181a20] border-zinc-200/90 dark:border-white/10 overflow-hidden shadow-2xs flex flex-col justify-between ${
                soldOut ? "opacity-55" : ""
              }`}
            >
              <div className="relative w-full overflow-hidden">
                <DishImage src={item.imageUrl} alt={item.name} className="h-32 w-full" />
                <span className="absolute top-2 right-2 bg-white/95 p-1 rounded-lg shadow-xs">
                  <VegBadge isVeg={item.isVeg} />
                </span>
                {soldOut && (
                  <span className="absolute inset-0 bg-zinc-950/60 flex items-center justify-center text-white text-xs font-extrabold">
                    {item.available ? "Sold Out" : "Currently Unavailable"}
                  </span>
                )}
              </div>
              <div className="p-3.5">
                <div className="font-bold text-sm leading-snug line-clamp-2">{item.name}</div>
                <div className="mt-2 font-extrabold text-base text-red-700 dark:text-red-400 tabular-nums">
                  ₹{item.price}
                </div>
                {item.modifierGroups && item.modifierGroups.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {item.modifierGroups
                      .flatMap((g) =>
                        g.kind === "PORTION"
                          ? g.options.map((o) => `${o.name} ₹${Math.max(0, Math.round(item.price + o.priceDelta))}`)
                          : []
                      )
                      .slice(0, 2)
                      .map((label) => (
                        <span
                          key={label}
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-300 tabular-nums"
                        >
                          {label}
                        </span>
                      ))}
                    {item.modifierGroups.some((g) => g.kind !== "PORTION") && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300">
                        Customizable
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
            );
          })}
        </div>
        {filteredMenu.length === 0 && (
          <div className="bg-white dark:bg-[#181a20] rounded-2xl border border-zinc-200/80 dark:border-white/10 p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">
              No dishes match your current search or filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedCat("ALL");
                setVegOnly(false);
              }}
              className="min-h-11 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
            >
              Show Full Menu
            </button>
          </div>
        )}
      </main>

      {/* Sticky Bottom Customer Service Bell Bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#14161b]/95 backdrop-blur-md border-t border-zinc-200 dark:border-white/10 shadow-[0_-4px_20px_rgba(24,24,27,0.08)]">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 py-2.5 sm:py-3 grid grid-cols-3 sm:flex items-center gap-2">
          <button
            type="button"
            disabled={isBlocked || callCooldown}
            onClick={() => handleCall("WAITER")}
            className="sm:flex-1 min-h-11 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-2xl bg-red-700 hover:bg-red-800 disabled:opacity-50 active:scale-[0.98] text-white font-extrabold text-xs sm:text-base flex items-center justify-center gap-1.5 sm:gap-2 shadow-md transition-all"
          >
            <BellIcon size={16} className="shrink-0" />
            <span className="truncate">{isBlocked ? "Unavailable" : callCooldown ? "Notified" : "Call Waiter"}</span>
          </button>

          <button
            type="button"
            disabled={isBlocked || callCooldown}
            onClick={() => handleCall("WATER")}
            className="min-h-11 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-2xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 disabled:opacity-50 active:scale-[0.98] text-zinc-900 dark:text-zinc-50 font-bold text-xs sm:text-sm transition-all shrink-0"
          >
            Water
          </button>

          <button
            type="button"
            disabled={isBlocked || callCooldown}
            onClick={() => handleCall("BILL")}
            className="min-h-11 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-2xl bg-zinc-900 dark:bg-white/15 hover:bg-zinc-800 dark:hover:bg-white/25 disabled:opacity-50 active:scale-[0.98] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all shrink-0"
          >
            <ReceiptIcon size={15} className="shrink-0" />
            <span className="truncate">Ask Bill</span>
          </button>
        </div>
      </div>
    </div>
  );
}
