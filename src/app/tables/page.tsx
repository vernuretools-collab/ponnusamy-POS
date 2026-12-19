"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BellIcon, BellOffIcon, CloseIcon, SettingsIcon, ShoppingBagIcon, TruckIcon, UsersIcon } from "@/components/Icons";
import { TableVisual } from "@/components/TableVisual";
import { can } from "@/lib/permissions";
import { playOrderReadyChime, playWaiterCallBell, unlockAudio } from "@/lib/sound";
import { calcTotals, useStore } from "@/lib/store";
import type { DiningTable, OrderChannel, TableStatus, WaiterCallReason, Zone } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

const CALL_REASON_TEXT: Record<WaiterCallReason, string> = {
  WAITER: "Calling Waiter",
  WATER: "Needs Water",
  BILL: "Requested Bill",
};

const STATUS_STYLE: Record<
  TableStatus,
  {
    card: string;
    badge: string;
    label: string;
    dot: string;
    pulse?: boolean;
  }
> = {
  AVAILABLE: {
    card: "bg-white dark:bg-[#181a20] border-zinc-200/90 dark:border-white/10 hover:border-emerald-400 dark:hover:border-emerald-500/70",
    badge: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30",
    label: "Available",
    dot: "bg-emerald-500",
  },
  OCCUPIED: {
    card: "bg-gradient-to-b from-amber-50/80 to-white dark:from-amber-500/10 dark:to-[#181a20] border-amber-300 dark:border-amber-500/50 hover:border-amber-500 shadow-amber-500/10",
    badge: "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30",
    label: "Occupied",
    dot: "bg-amber-500",
    pulse: true,
  },
  BILLED: {
    card: "bg-gradient-to-b from-sky-50/80 to-white dark:from-sky-500/10 dark:to-[#181a20] border-sky-300 dark:border-sky-500/50 hover:border-sky-500 shadow-sky-500/10",
    badge: "bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30",
    label: "Bill Printed",
    dot: "bg-sky-500",
  },
  BLOCKED: {
    card: "bg-zinc-100/80 dark:bg-zinc-900/70 border-zinc-200 dark:border-white/5 opacity-65",
    badge: "bg-zinc-200/90 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-300/70 dark:border-white/10",
    label: "Blocked",
    dot: "bg-zinc-400",
  },
};

const WAITER_SOUND_KEY = "ponnusami-pos:waiter-sound";

export default function TablesPage() {
  const {
    ready,
    zones,
    tables,
    orders,
    kots,
    waiterCalls,
    settings,
    currentStaff,
    openTableOrder,
    createQuickOrder,
    dismissWaiterCall,
  } = useStore();
  const router = useRouter();
  const [selectedZone, setSelectedZone] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<TableStatus | "ALL">("ALL");
  const [onlineModal, setOnlineModal] = useState<"SWIGGY" | "ZOMATO" | null>(null);
  const [externalId, setExternalId] = useState("");
  useEscapeKey(onlineModal !== null, () => setOnlineModal(null));
  const [readySoundEnabled, setReadySoundEnabled] = useState(true);
  const seenReadyKotIdsRef = useRef<Set<string> | null>(null);
  const seenCallIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const saved = localStorage.getItem(WAITER_SOUND_KEY);
        if (saved === "off") setReadySoundEnabled(false);
      } catch {
        /* ignore */
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const readyKots = kots.filter((k) => k.status === "READY");
    if (seenReadyKotIdsRef.current === null) {
      seenReadyKotIdsRef.current = new Set(readyKots.map((k) => k.id));
      return;
    }
    const newlyReady = readyKots.filter((k) => !seenReadyKotIdsRef.current!.has(k.id));
    seenReadyKotIdsRef.current = new Set(readyKots.map((k) => k.id));
    if (newlyReady.length > 0 && readySoundEnabled) {
      playOrderReadyChime();
    }
  }, [kots, ready, readySoundEnabled]);

  const readyOrderIds = new Set(kots.filter((k) => k.status === "READY").map((k) => k.orderId));

  // Ring Waiter Call Bell whenever a dine-in customer taps "Call Waiter" on a table tablet
  useEffect(() => {
    if (!ready) return;
    if (seenCallIdsRef.current === null) {
      seenCallIdsRef.current = new Set(waiterCalls.map((c) => c.id));
      return;
    }
    const newlyCalling = waiterCalls.filter((c) => !seenCallIdsRef.current!.has(c.id));
    seenCallIdsRef.current = new Set(waiterCalls.map((c) => c.id));
    if (newlyCalling.length > 0 && readySoundEnabled) {
      playWaiterCallBell();
    }
  }, [waiterCalls, ready, readySoundEnabled]);

  const callByTableId = new Map(waiterCalls.map((c) => [c.tableId, c]));

  function toggleReadySound() {
    unlockAudio();
    const next = !readySoundEnabled;
    setReadySoundEnabled(next);
    try {
      localStorage.setItem(WAITER_SOUND_KEY, next ? "on" : "off");
    } catch {
      /* ignore */
    }
    if (next) playOrderReadyChime();
  }

  const zoneOrder = new Map(zones.map((z, idx) => [z.id, idx]));
  const sortedTables = [...tables].sort((a, b) => {
    const za = zoneOrder.get(a.zoneId) ?? 999;
    const zb = zoneOrder.get(b.zoneId) ?? 999;
    if (za !== zb) return za - zb;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });

  const zoneTables =
    selectedZone === "ALL" ? sortedTables : sortedTables.filter((t) => t.zoneId === selectedZone);

  const visibleTables =
    statusFilter === "ALL" ? zoneTables : zoneTables.filter((t) => t.status === statusFilter);

  const activeQuickOrders = orders.filter(
    (o) => o.channel !== "DINE_IN" && (o.status === "OPEN" || o.status === "BILLED")
  );

  const activeDineInOrders = orders.filter(
    (o) => o.channel === "DINE_IN" && (o.status === "OPEN" || o.status === "BILLED")
  );
  const runningDineInTotal = activeDineInOrders.reduce(
    (sum, o) => sum + calcTotals(o, settings.gstPercent).total,
    0
  );
  const totalOccupiedAll = tables.filter((t) => t.status === "OCCUPIED" || t.status === "BILLED").length;
  const occupancyPct = tables.length > 0 ? Math.round((totalOccupiedAll / tables.length) * 100) : 0;

  const counts = {
    AVAILABLE: zoneTables.filter((t) => t.status === "AVAILABLE").length,
    OCCUPIED: zoneTables.filter((t) => t.status === "OCCUPIED").length,
    BILLED: zoneTables.filter((t) => t.status === "BILLED").length,
    BLOCKED: zoneTables.filter((t) => t.status === "BLOCKED").length,
  };

  const zoneById = Object.fromEntries(zones.map((z) => [z.id, z]));
  const canOnline = can(currentStaff?.role, "ONLINE_ORDER");

  function handleTableClick(tableId: string) {
    const orderId = openTableOrder(tableId);
    if (orderId) router.push(`/order/${orderId}`);
  }

  function startQuick(channel: Exclude<OrderChannel, "DINE_IN">, refId?: string) {
    const orderId = createQuickOrder(channel, refId);
    router.push(`/order/${orderId}`);
  }

  function renderTableCard(table: DiningTable) {
    const st = STATUS_STYLE[table.status];
    const runningOrder = orders.find(
      (o) => o.tableId === table.id && (o.status === "OPEN" || o.status === "BILLED")
    );
    const runningTotal = runningOrder ? calcTotals(runningOrder, settings.gstPercent).total : 0;
    const itemCount = runningOrder ? runningOrder.items.reduce((s, i) => s + i.qty, 0) : 0;
    const hasReadyFood = Boolean(runningOrder && readyOrderIds.has(runningOrder.id));
    const activeCall = callByTableId.get(table.id);

    return (
      <button
        key={table.id}
        type="button"
        disabled={table.status === "BLOCKED"}
        onClick={() => handleTableClick(table.id)}
        className={`group relative overflow-hidden text-left rounded-2xl border p-3.5 pos-card-hover flex flex-col justify-between transition-all shadow-[0_1px_2px_rgba(24,24,27,0.04)] ${st.card} ${
          table.status === "BLOCKED"
            ? "cursor-not-allowed"
            : "active:scale-[0.97] hover:-translate-y-0.5"
        }`}
      >
        {/* Top Meta Row */}
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
            <UsersIcon size={12} />
            <span>{table.seats} seats</span>
          </span>
          {runningOrder && itemCount > 0 ? (
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 tabular-nums">
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </span>
          ) : (
            <span className={`w-2 h-2 rounded-full ${st.dot} ${st.pulse ? "animate-pulse" : ""}`} />
          )}
        </div>

        {/* Center Visual Dining Table & Chairs */}
        <div className="my-1 group-hover:scale-[1.03] transition-transform duration-200">
          <TableVisual name={table.name} seats={table.seats} status={table.status} />
        </div>

        {/* Bottom Status & Running Total */}
        <div className="mt-2 pt-2.5 border-t border-zinc-900/5 dark:border-white/5 flex items-center justify-between gap-2">
          {activeCall ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-red-600 text-white shadow-xs animate-pulse">
              <BellIcon size={11} />
              <span>{CALL_REASON_TEXT[activeCall.reason]}</span>
            </span>
          ) : hasReadyFood ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs animate-pulse">
              <BellIcon size={11} />
              <span>Food Ready</span>
            </span>
          ) : (
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${st.badge}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${st.dot} ${st.pulse ? "animate-pulse" : ""}`} />
              {st.label}
            </span>
          )}

          {runningOrder && runningTotal > 0 ? (
            <span className="text-[15px] font-extrabold text-zinc-900 dark:text-white tabular-nums">
              ₹{runningTotal}
            </span>
          ) : table.status === "BLOCKED" && table.blockedReason ? (
            <span className="text-[11px] text-zinc-400 truncate max-w-[90px]">{table.blockedReason}</span>
          ) : (
            <span className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
              Tap to open
            </span>
          )}
        </div>
      </button>
    );
  }

  // Group tables by zone when viewing All Zones
  const groupedZones: { zone: Zone; items: DiningTable[] }[] =
    selectedZone === "ALL"
      ? zones
          .map((z) => ({
            zone: z,
            items: visibleTables.filter((t) => t.zoneId === z.id),
          }))
          .filter((g) => g.items.length > 0)
      : (() => {
          const z = zoneById[selectedZone];
          return z && visibleTables.length > 0 ? [{ zone: z, items: visibleTables }] : [];
        })();

  return (
    <AppShell requiredPerm="TAKE_ORDER">
      {/* Live Customer "Call Waiter" Notification Bar */}
      {waiterCalls.length > 0 && (
        <div className="mb-5 space-y-2 pos-modal-in">
          {waiterCalls.map((call) => (
            <div
              key={call.id}
              className="px-4 py-3 rounded-2xl bg-red-700 text-white shadow-md flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <BellIcon size={18} className="animate-pulse" />
                </span>
                <div>
                  <div className="font-extrabold text-sm sm:text-base leading-tight">
                    Table {call.tableName} — {CALL_REASON_TEXT[call.reason]}
                  </div>
                  <div className="text-xs text-red-100">
                    Called at {new Date(call.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    dismissWaiterCall(call.id);
                    handleTableClick(call.tableId);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white text-red-700 hover:bg-red-50 text-xs font-extrabold transition-colors"
                >
                  Open Table
                </button>
                <button
                  type="button"
                  onClick={() => dismissWaiterCall(call.id)}
                  className="px-3.5 py-2 rounded-xl bg-red-900/70 hover:bg-red-900 text-white text-xs font-bold transition-colors"
                >
                  Attended
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-zinc-900 dark:text-white">
            Floor &amp; Table Map
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Live dining floor plan · Tap any table to take orders, fire KOT, or bill
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleReadySound}
            title={readySoundEnabled ? "Waiter Ready Bell On" : "Waiter Ready Bell Muted"}
            className={`px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold flex items-center gap-1.5 border transition-all shadow-2xs ${
              readySoundEnabled
                ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/25"
                : "bg-zinc-100 dark:bg-white/10 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-white/10 hover:bg-zinc-200/70 dark:hover:bg-white/15"
            }`}
          >
            {readySoundEnabled ? <BellIcon size={14} /> : <BellOffIcon size={14} />}
            <span className="hidden sm:inline">{readySoundEnabled ? "Ready Bell" : "Muted"}</span>
          </button>

          {canOnline && (
            <>
              <button
                type="button"
                onClick={() => startQuick("TAKEAWAY")}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 active:scale-[0.98] text-white text-xs sm:text-[13px] font-bold flex items-center gap-1.5 shadow-xs transition-all"
              >
                <ShoppingBagIcon size={15} />
                <span>Takeaway</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExternalId("");
                  setOnlineModal("SWIGGY");
                }}
                className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.98] text-white text-xs sm:text-[13px] font-bold flex items-center gap-1.5 shadow-xs transition-all"
              >
                <TruckIcon size={15} />
                <span>Swiggy</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExternalId("");
                  setOnlineModal("ZOMATO");
                }}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs sm:text-[13px] font-bold flex items-center gap-1.5 shadow-xs transition-all"
              >
                <TruckIcon size={15} />
                <span>Zomato</span>
              </button>
            </>
          )}

          {can(currentStaff?.role, "MANAGE_TABLES") && (
            <Link
              href="/admin/tables"
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#181a20] hover:bg-zinc-50 dark:hover:bg-white/5 border border-zinc-200/90 dark:border-white/10 text-zinc-800 dark:text-zinc-200 text-xs sm:text-[13px] font-bold flex items-center gap-1.5 shadow-2xs transition-all"
            >
              <SettingsIcon size={15} className="text-zinc-500 dark:text-zinc-400" />
              <span>Manage Zones</span>
            </Link>
          )}
        </div>
      </div>

      {/* Live Floor Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <div className="pos-card rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Floor Occupancy
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-zinc-900 dark:text-white tabular-nums">
                {totalOccupiedAll}/{tables.length}
              </span>
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {occupancyPct}% busy
              </span>
            </div>
            <div className="w-full h-1.5 bg-zinc-100 dark:bg-white/10 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-amber-500 rounded-full transition-all duration-300"
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="pos-card rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Running Dine-In Bills
            </div>
            <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-1 tabular-nums">
              ₹{runningDineInTotal}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              {activeDineInOrders.length} active {activeDineInOrders.length === 1 ? "table" : "tables"}
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-extrabold text-lg">
            ₹
          </div>
        </div>

        <div className="pos-card rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Active Takeaway &amp; Online
            </div>
            <div className="text-2xl font-extrabold text-zinc-900 dark:text-white mt-1 tabular-nums">
              {activeQuickOrders.length}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Swiggy, Zomato &amp; Takeaway
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-red-50 dark:bg-red-500/15 border border-red-200/70 dark:border-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center">
            <TruckIcon size={19} />
          </div>
        </div>
      </div>

      {/* Active Takeaway / Swiggy / Zomato Orders */}
      {activeQuickOrders.length > 0 && (
        <div className="mb-5 pos-card rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
              Active Takeaway &amp; Online Queue ({activeQuickOrders.length})
            </div>
            <Link
              href="/online"
              className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
            >
              View Online Hub
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeQuickOrders.map((o) => {
              const total = calcTotals(o, settings.gstPercent).total;
              const badgeColor =
                o.channel === "SWIGGY"
                  ? "bg-orange-500 text-white"
                  : o.channel === "ZOMATO"
                    ? "bg-red-600 text-white"
                    : "bg-teal-600 text-white";
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => router.push(`/order/${o.id}`)}
                  className="px-3.5 py-2 rounded-xl border border-zinc-200/90 dark:border-white/10 bg-zinc-50/80 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 hover:border-zinc-300 active:scale-[0.98] flex items-center gap-2.5 text-left transition-all shadow-2xs"
                >
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md tracking-wide ${badgeColor}`}>
                    {o.channel}
                  </span>
                  <span className="text-sm font-bold text-zinc-900 dark:text-white tabular-nums">
                    {o.externalOrderId ? `#${o.externalOrderId}` : `Order #${o.orderNumber}`}
                  </span>
                  <span className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-zinc-800 px-2 py-0.5 rounded-lg border border-zinc-200/80 dark:border-white/10 tabular-nums">
                    ₹{total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Controls Bar: Zone Tabs + Status Filter Pills */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-6">
        {/* Zone Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-white/90 dark:bg-[#181a20] p-1.5 rounded-2xl border border-zinc-200/80 dark:border-white/10 shadow-2xs">
          <button
            type="button"
            onClick={() => setSelectedZone("ALL")}
            className={`px-3.5 py-2 rounded-xl text-[13px] font-bold whitespace-nowrap transition-all ${
              selectedZone === "ALL"
                ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100/80 dark:hover:bg-white/5"
            }`}
          >
            All Zones <span className="opacity-60">({tables.length})</span>
          </button>
          {zones.map((z) => {
            const count = tables.filter((t) => t.zoneId === z.id).length;
            const active = selectedZone === z.id;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => setSelectedZone(z.id)}
                className={`px-3.5 py-2 rounded-xl text-[13px] font-bold whitespace-nowrap transition-all flex items-center gap-2 ${
                  active
                    ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100/80 dark:hover:bg-white/5"
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: z.color }} />
                <span>{z.name}</span>
                <span className="opacity-60">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Clickable Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          {(["AVAILABLE", "OCCUPIED", "BILLED", "BLOCKED"] as TableStatus[]).map((st) => {
            const isSelected = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(isSelected ? "ALL" : st)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition-all ${
                  isSelected
                    ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-zinc-900 dark:border-white shadow-xs"
                    : "bg-white dark:bg-[#181a20] text-zinc-600 dark:text-zinc-300 border-zinc-200/90 dark:border-white/10 hover:border-zinc-300 dark:hover:border-white/20"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${STATUS_STYLE[st].dot}`} />
                <span>{STATUS_STYLE[st].label}</span>
                <span className="font-extrabold tabular-nums">{counts[st]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone-Grouped Floor Plan Sections */}
      {groupedZones.length === 0 ? (
        <div className="pos-card rounded-3xl p-12 text-center text-zinc-500 dark:text-zinc-400">
          <div className="text-base font-bold text-zinc-800 dark:text-zinc-200">No tables match this filter</div>
          <p className="text-xs mt-1">Try switching the zone or clearing the status filter.</p>
        </div>
      ) : (
        <div className="space-y-7">
          {groupedZones.map(({ zone, items }) => {
            const busyInZone = items.filter((t) => t.status === "OCCUPIED" || t.status === "BILLED").length;
            return (
              <section key={zone.id}>
                <div className="flex items-center justify-between gap-3 mb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-1.5 h-6 rounded-full"
                      style={{ backgroundColor: zone.color }}
                    />
                    <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-white">
                      {zone.name} Dining
                    </h2>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-200/70 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 tabular-nums">
                      {busyInZone}/{items.length} busy
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                  {items.map((table) => renderTableCard(table))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Swiggy / Zomato Order ID Modal */}
      {onlineModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`New ${onlineModal === "SWIGGY" ? "Swiggy" : "Zomato"} Order`}
          onClick={() => setOnlineModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startQuick(onlineModal, externalId);
              setOnlineModal(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#181a20] rounded-3xl p-6 shadow-2xl border border-zinc-200/80 dark:border-white/10 space-y-4 pos-modal-in"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-zinc-900 dark:text-white">
                New {onlineModal === "SWIGGY" ? "Swiggy" : "Zomato"} Order
              </h2>
              <button
                type="button"
                onClick={() => setOnlineModal(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 flex items-center justify-center text-zinc-600 dark:text-zinc-300 transition-colors"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-1.5">
                {onlineModal === "SWIGGY" ? "Swiggy" : "Zomato"} Order ID (optional)
              </label>
              <input
                type="text"
                autoFocus
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="e.g. 4829"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-white/15 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600 transition-all"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOnlineModal(null)}
                className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-sm font-bold text-zinc-700 dark:text-zinc-200 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white text-sm font-bold shadow-xs transition-all active:scale-[0.98] ${
                  onlineModal === "SWIGGY" ? "bg-orange-500 hover:bg-orange-600" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                Start Order
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
