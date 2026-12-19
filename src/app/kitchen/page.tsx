"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AlertTriangleIcon, BellIcon, BellOffIcon, CheckIcon, ChefHatIcon, ClockIcon, PrinterIcon, VegBadge } from "@/components/Icons";
import { formatModifierSummary, sortModifiersForDisplay } from "@/lib/modifiers";
import { can } from "@/lib/permissions";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { playKitchenKotBell, unlockAudio } from "@/lib/sound";
import { getKitchenStations, MAIN_KITCHEN_STATION_ID, resolveStationById } from "@/lib/stations";
import { useStore } from "@/lib/store";
import type { KotStatus, KotTicket, OrderChannel } from "@/lib/types";

const STATUS_META: Record<KotStatus, { label: string; header: string; badge: string }> = {
  NEW: { label: "New", header: "bg-red-700 text-white", badge: "bg-red-100 dark:bg-red-500/20 text-red-800 dark:text-red-300" },
  PREPARING: { label: "Preparing", header: "bg-amber-600 text-white", badge: "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300" },
  READY: { label: "Ready to Serve", header: "bg-emerald-600 text-white", badge: "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300" },
  SERVED: { label: "Served", header: "bg-zinc-600 dark:bg-zinc-700 text-white", badge: "bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-zinc-300" },
};

const CHANNEL_BADGE: Record<OrderChannel, string> = {
  DINE_IN: "bg-white/20 text-white",
  TAKEAWAY: "bg-teal-900/50 text-white",
  SWIGGY: "bg-orange-900/50 text-white",
  ZOMATO: "bg-rose-950/50 text-white",
};

function minsAgo(iso: string, nowMs: number | null) {
  if (!nowMs) return 0;
  return Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 60000));
}

function formatElapsed(minutes: number): string {
  if (minutes <= 0) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m ago` : `${h}h ago`;
  }
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  return h > 0 ? `${d}d ${h}h ago` : `${d}d ago`;
}

const KITCHEN_SOUND_KEY = "ponnusami-pos:kitchen-sound";
const KITCHEN_STATION_KEY = "ponnusami-pos:kitchen-station";

export default function KitchenPage() {
  const { ready, kots, orders, settings, currentStaff, updateKotStatus, clearPaidKots } = useStore();
  const [tab, setTab] = useState<"ACTIVE" | "SERVED">("ACTIVE");
  const [selectedStationId, setSelectedStationId] = useState<string>("ALL");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [alertBanner, setAlertBanner] = useState<string | null>(null);
  const seenKotIdsRef = useRef<Set<string> | null>(null);
  const seenCancelCountsRef = useRef<Map<string, number> | null>(null);
  const seenItemCountsRef = useRef<Map<string, number> | null>(null);

  const multiStationEnabled = Boolean(settings.multiStationKotEnabled);
  const stations = getKitchenStations(settings);
  const effectiveStationId =
    multiStationEnabled &&
    selectedStationId !== "ALL" &&
    stations.some((s) => s.id === selectedStationId)
      ? selectedStationId
      : "ALL";

  useEffect(() => {
    const initId = setTimeout(() => {
      setNowMs(Date.now());
      try {
        const saved = localStorage.getItem(KITCHEN_SOUND_KEY);
        if (saved === "off") setSoundEnabled(false);
        const savedStation = localStorage.getItem(KITCHEN_STATION_KEY);
        if (savedStation) setSelectedStationId(savedStation);
      } catch {
        /* ignore */
      }
    }, 0);
    const id = setInterval(() => setNowMs(Date.now()), 15000);
    return () => {
      clearTimeout(initId);
      clearInterval(id);
    };
  }, []);

  function selectStation(stationId: string) {
    setSelectedStationId(stationId);
    try {
      localStorage.setItem(KITCHEN_STATION_KEY, stationId);
    } catch {
      /* ignore */
    }
  }

  // Ring kitchen bell whenever a brand-new KOT arrives, an add-on is appended, OR an active KOT item is cancelled
  useEffect(() => {
    if (!ready) return;
    if (
      seenKotIdsRef.current === null ||
      seenCancelCountsRef.current === null ||
      seenItemCountsRef.current === null
    ) {
      seenKotIdsRef.current = new Set(kots.map((k) => k.id));
      seenCancelCountsRef.current = new Map(
        kots.map((k) => [k.id, k.items.reduce((s, i) => s + (i.cancelledQty ?? 0), 0)])
      );
      seenItemCountsRef.current = new Map(kots.map((k) => [k.id, k.items.length]));
      return;
    }

    const matchesStation = (k: KotTicket) =>
      effectiveStationId === "ALL" ||
      (k.stationId ?? MAIN_KITCHEN_STATION_ID) === effectiveStationId;

    const newlyArrived = kots.filter(
      (k) => k.status === "NEW" && !seenKotIdsRef.current!.has(k.id) && matchesStation(k)
    );
    let newlyCancelledKot: KotTicket | null = null;
    let newlyAddedOnKot: KotTicket | null = null;

    for (const k of kots) {
      const wasSeen = seenKotIdsRef.current.has(k.id);
      seenKotIdsRef.current.add(k.id);

      const cancelSum = k.items.reduce((s, i) => s + (i.cancelledQty ?? 0), 0);
      const prevCancelSum = seenCancelCountsRef.current.get(k.id) ?? 0;
      if (cancelSum > prevCancelSum && k.status !== "SERVED" && matchesStation(k) && !newlyCancelledKot) {
        newlyCancelledKot = k;
      }
      seenCancelCountsRef.current.set(k.id, cancelSum);

      const prevItemCount = seenItemCountsRef.current.get(k.id) ?? 0;
      if (wasSeen && k.items.length > prevItemCount && k.status !== "SERVED" && matchesStation(k) && !newlyAddedOnKot) {
        newlyAddedOnKot = k;
      }
      seenItemCountsRef.current.set(k.id, k.items.length);
    }

    if (newlyCancelledKot) {
      if (soundEnabled) playKitchenKotBell();
      const src =
        newlyCancelledKot.channel === "DINE_IN"
          ? `Table ${newlyCancelledKot.tableName}`
          : `${newlyCancelledKot.channel}${newlyCancelledKot.externalOrderId ? ` #${newlyCancelledKot.externalOrderId}` : ""}`;
      const cancelledDish = newlyCancelledKot.items.find((i) => (i.cancelledQty ?? 0) > 0);
      setAlertBanner(
        `STOP COOKING — ${cancelledDish ? cancelledDish.name : "Item"} cancelled on KOT #${newlyCancelledKot.kotNumber} (${src})${
          cancelledDish?.cancelReason ? ` · ${cancelledDish.cancelReason}` : ""
        }`
      );
      const t = setTimeout(() => setAlertBanner(null), 10000);
      return () => clearTimeout(t);
    }

    if (newlyAddedOnKot) {
      if (soundEnabled) playKitchenKotBell();
      const src =
        newlyAddedOnKot.channel === "DINE_IN"
          ? `Table ${newlyAddedOnKot.tableName}`
          : `${newlyAddedOnKot.channel}${newlyAddedOnKot.externalOrderId ? ` #${newlyAddedOnKot.externalOrderId}` : ""}`;
      setAlertBanner(`ADD-ON ORDER — Extra items added to KOT #${newlyAddedOnKot.kotNumber} (${src})`);
      const t = setTimeout(() => setAlertBanner(null), 8000);
      return () => clearTimeout(t);
    }

    if (newlyArrived.length > 0) {
      if (soundEnabled) playKitchenKotBell();
      const latest = newlyArrived[0];
      const src =
        latest.channel === "DINE_IN"
          ? `Table ${latest.tableName}`
          : `${latest.channel}${latest.externalOrderId ? ` #${latest.externalOrderId}` : ""}`;
      setAlertBanner(`New KOT #${latest.kotNumber} arrived (${src})`);
      const t = setTimeout(() => setAlertBanner(null), 6000);
      return () => clearTimeout(t);
    }
  }, [kots, ready, soundEnabled, effectiveStationId]);

  function toggleSound() {
    unlockAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      localStorage.setItem(KITCHEN_SOUND_KEY, next ? "on" : "off");
    } catch {
      /* ignore */
    }
    if (next) playKitchenKotBell();
  }

  const canUpdate = can(currentStaff?.role, "UPDATE_KOT");
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const isKotOrderClosed = (k: KotTicket) => {
    const parent = orderById.get(k.orderId);
    return !parent || parent.status === "PAID" || parent.status === "CANCELLED";
  };
  const allActiveKots = kots.filter((k) => k.status !== "SERVED");
  const allServedKots = kots.filter((k) => k.status === "SERVED");
  const stalePaidKots = allActiveKots.filter(isKotOrderClosed);
  const filterByStation = (list: KotTicket[]) =>
    effectiveStationId === "ALL"
      ? list
      : list.filter((k) => (k.stationId ?? MAIN_KITCHEN_STATION_ID) === effectiveStationId);
  const activeKots = filterByStation(allActiveKots);
  const servedKots = filterByStation(allServedKots);
  const visible = tab === "ACTIVE" ? activeKots : servedKots;
  const activeStationObj =
    effectiveStationId !== "ALL" ? stations.find((s) => s.id === effectiveStationId) : null;

  function triggerPrint(kot: KotTicket) {
    const label = kot.channel === "DINE_IN" ? `TABLE ${kot.tableName}` : kot.channel;
    const stationHeaderHtml = kot.stationName
      ? `<div class="center bold" style="font-size:14px; border:1px solid #000; padding:2px 4px; margin-bottom:4px;">*** ${escapeHtml(kot.stationName.toUpperCase())} ***</div>`
      : "";
    const refHtml = kot.externalOrderId ? `<div class="center sub">Ref: #${escapeHtml(kot.externalOrderId)}</div>` : "";
    const itemsHtml = kot.items
      .map((item) => {
        const cancelled = item.cancelledQty ?? 0;
        const remaining = Math.max(0, item.qty - cancelled);
        const statusTag =
          remaining === 0
            ? " [CANCELLED - DO NOT COOK]"
            : cancelled > 0
              ? ` (${cancelled} cancelled)`
              : "";
        const addOnTag = item.isAddOn && remaining > 0 ? " [ADD-ON]" : "";
        const modText = formatModifierSummary(item.modifiers);
        return `<div style="margin-bottom:4px;">
            <div class="row bold"><span>${escapeHtml(item.name)}${escapeHtml(addOnTag)}${escapeHtml(statusTag)}</span><span>x${remaining}</span></div>
            ${modText ? `<div class="note bold">${escapeHtml(modText)}</div>` : ""}
            ${item.note ? `<div class="note">* ${escapeHtml(item.note)}</div>` : ""}
            ${cancelled > 0 && item.cancelReason ? `<div class="note">! Cancelled: ${escapeHtml(item.cancelReason)}</div>` : ""}
          </div>`;
      })
      .join("");

    printThermalHtml(
      `
      <div class="center title">KITCHEN ORDER TICKET</div>
      ${stationHeaderHtml}
      <div class="center bold" style="font-size:14px;">KOT #${kot.kotNumber} — ${escapeHtml(label)}</div>
      ${refHtml}
      <div class="center sub">${escapeHtml(new Date(kot.createdAt).toLocaleTimeString("en-IN"))}</div>
      <div class="divider"></div>
      ${itemsHtml}
      <div class="divider"></div>
      `,
      `KOT #${kot.kotNumber}`
    );
  }

  return (
    <AppShell requiredPerm="VIEW_KOT">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            Kitchen Display (KOT)
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {activeStationObj
              ? `Pinned to ${activeStationObj.name} · Bell alerts only for this counter`
              : "Live kitchen tickets · Auto-syncs across tabs & devices"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-bold flex items-center gap-1.5 border transition-all shadow-2xs ${
              soundEnabled
                ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/25"
                : "bg-zinc-100 dark:bg-white/10 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-white/10 hover:bg-zinc-200/70 dark:hover:bg-white/15"
            }`}
          >
            {soundEnabled ? <BellIcon size={15} /> : <BellOffIcon size={15} />}
            <span>{soundEnabled ? "Sound On" : "Muted"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              unlockAudio();
              playKitchenKotBell();
            }}
            className="px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold bg-white/90 dark:bg-[#181a20] text-zinc-700 dark:text-zinc-200 border border-zinc-200/80 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10 transition-all shadow-2xs"
          >
            Test Bell
          </button>

          {canUpdate && stalePaidKots.length > 0 && (
            <button
              type="button"
              onClick={() => clearPaidKots()}
              className="px-3.5 py-2 min-h-11 rounded-xl text-xs sm:text-[13px] font-extrabold bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-[0.98] text-white dark:text-zinc-900 flex items-center gap-1.5 transition-all shadow-xs tabular-nums"
            >
              <CheckIcon size={14} />
              <span>Clear Paid ({stalePaidKots.length})</span>
            </button>
          )}

          <div className="inline-flex bg-white/90 dark:bg-[#181a20] p-1 rounded-2xl border border-zinc-200/80 dark:border-white/10 shadow-2xs gap-1">
            <button
              type="button"
              onClick={() => setTab("ACTIVE")}
              className={`px-4 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all tabular-nums ${
                tab === "ACTIVE" ? "bg-red-600 text-white shadow-xs" : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-50 hover:bg-zinc-100/80 dark:hover:bg-white/10"
              }`}
            >
              Active ({activeKots.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("SERVED")}
              className={`px-4 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all tabular-nums ${
                tab === "SERVED" ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs" : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-50 hover:bg-zinc-100/80 dark:hover:bg-white/10"
              }`}
            >
              Served ({servedKots.length})
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Station Filter Tabs (shown only when Multi-Station Routing is enabled) */}
      {multiStationEnabled && (
        <div className="flex flex-wrap items-center gap-2 pb-2 mb-4">
          <button
            type="button"
            onClick={() => selectStation("ALL")}
            className={`shrink-0 px-3.5 py-2 min-h-11 rounded-xl text-xs sm:text-[13px] font-bold whitespace-nowrap border transition-all tabular-nums ${
              effectiveStationId === "ALL"
                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100 shadow-xs"
                : "bg-white dark:bg-[#181a20] text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10"
            }`}
          >
            All Stations ({allActiveKots.length})
          </button>
          {stations.map((st) => {
            const count = allActiveKots.filter(
              (k) => (k.stationId ?? MAIN_KITCHEN_STATION_ID) === st.id
            ).length;
            const selected = effectiveStationId === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => selectStation(st.id)}
                className={`px-3.5 py-2 min-h-11 rounded-xl text-xs sm:text-[13px] font-bold whitespace-nowrap border transition-all flex items-center gap-2 tabular-nums ${
                  selected
                    ? "text-white shadow-xs border-transparent"
                    : "bg-white dark:bg-[#181a20] text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10"
                }`}
                style={selected ? { backgroundColor: st.color } : undefined}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: selected ? "#ffffff" : st.color }}
                />
                <span>{st.name}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full font-extrabold ${
                    selected
                      ? "bg-white/25 text-white"
                      : count > 0
                        ? "bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300"
                        : "bg-zinc-100 dark:bg-white/10 text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {alertBanner && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-red-600 text-white font-bold text-sm flex items-center justify-between gap-3 shadow-md animate-pulse">
          <div className="flex items-center gap-2">
            <BellIcon size={17} />
            <span>{alertBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setAlertBanner(null)}
            className="text-xs px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30"
          >
            Dismiss
          </button>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="pos-card rounded-3xl p-12 text-center max-w-xl mx-auto mt-8">
          <div className="w-14 h-14 mx-auto mb-3.5 rounded-2xl bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-400 flex items-center justify-center border border-zinc-200/70 dark:border-white/10">
            <ChefHatIcon size={28} />
          </div>
          <h2 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50">
            {tab === "ACTIVE" ? "No Active KOTs" : "No Served KOTs Yet"}
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            {tab === "ACTIVE"
              ? "When a waiter or cashier sends a KOT from the Table Map, it will appear here right away."
              : "Completed orders marked as served will appear here."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visible.map((kot) => {
            const meta = STATUS_META[kot.status];
            const elapsed = minsAgo(kot.createdAt, nowMs);
            const title =
              kot.channel === "DINE_IN"
                ? `Table ${kot.tableName}`
                : `${kot.channel}${kot.externalOrderId ? ` #${kot.externalOrderId}` : ""}`;
            const hasCancellations = kot.items.some((i) => (i.cancelledQty ?? 0) > 0);
            const allCancelled =
              kot.items.length > 0 && kot.items.every((i) => (i.cancelledQty ?? 0) >= i.qty);
            const parentOrderClosed = kot.status !== "SERVED" && isKotOrderClosed(kot);

            return (
              <div
                key={kot.id}
                className={`pos-card pos-card-hover rounded-2xl overflow-hidden flex flex-col justify-between ${
                  hasCancellations && kot.status !== "SERVED" ? "ring-2 ring-red-500/80" : ""
                }`}
              >
                <div>
                  {/* Ticket Header */}
                  <div className={`px-4 py-3.5 flex items-center justify-between gap-2 ${allCancelled ? "bg-zinc-900 dark:bg-zinc-700 text-white" : meta.header}`}>
                    <div>
                      <div className="font-extrabold text-[15px] leading-tight tabular-nums">
                        KOT #{kot.kotNumber} · {title}
                      </div>
                      <div className="text-[11px] opacity-90 flex items-center gap-1 mt-1 font-semibold tabular-nums">
                        <ClockIcon size={12} />
                        <span>{formatElapsed(elapsed)}</span>
                      </div>
                    </div>
                    <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${allCancelled ? "bg-red-600 text-white" : CHANNEL_BADGE[kot.channel]}`}>
                      {allCancelled ? "Cancelled" : meta.label}
                    </span>
                  </div>

                  {/* Station Counter Ribbon (shown when routed to a specific station) */}
                  {(kot.stationName || multiStationEnabled) && (() => {
                    const stObj = resolveStationById(kot.stationId, stations);
                    const displayName = kot.stationName ?? stObj.name;
                    return (
                      <div className="px-4 py-1.5 bg-zinc-50 dark:bg-[#22252d] border-b border-zinc-200/80 dark:border-white/10 flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: stObj.color }}
                        />
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-800 dark:text-zinc-100">
                          {displayName}
                        </span>
                      </div>
                    );
                  })()}

                  {allCancelled && kot.status !== "SERVED" && (
                    <div className="px-4 py-2 bg-red-600 text-white text-[11px] font-extrabold flex items-center gap-1.5">
                      <AlertTriangleIcon size={14} className="shrink-0" />
                      <span>ALL ITEMS CANCELLED — DO NOT COOK</span>
                    </div>
                  )}

                  {parentOrderClosed && !allCancelled && (
                    <div className="px-4 py-1.5 bg-emerald-50 dark:bg-emerald-500/15 border-b border-emerald-200/80 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold flex items-center gap-1.5">
                      <CheckIcon size={13} className="shrink-0" />
                      <span>BILL PAID — READY TO CLEAR</span>
                    </div>
                  )}

                  {/* Ticket Items */}
                  <div className="p-4 divide-y divide-zinc-100 dark:divide-white/10">
                    {kot.items.map((item, idx) => {
                      const cancelled = item.cancelledQty ?? 0;
                      const remaining = Math.max(0, item.qty - cancelled);
                      const isFullyCancelled = remaining === 0;
                      return (
                        <div
                          key={idx}
                          className={`py-2.5 first:pt-0 last:pb-0 ${isFullyCancelled ? "opacity-75" : ""}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <VegBadge isVeg={item.isVeg} />
                              <span
                                className={`font-bold text-sm ${
                                  isFullyCancelled
                                    ? "line-through text-red-700 dark:text-red-400"
                                    : "text-zinc-900 dark:text-zinc-50"
                                }`}
                              >
                                {item.name}
                              </span>
                              {item.isAddOn && !isFullyCancelled && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold shrink-0">
                                  ADD-ON
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-base font-extrabold shrink-0 tabular-nums ${
                                isFullyCancelled
                                  ? "line-through text-zinc-400"
                                  : "text-red-600"
                              }`}
                            >
                              ×{isFullyCancelled ? item.qty : remaining}
                            </span>
                          </div>

                          {cancelled > 0 && (
                            <div className="mt-1.5 ml-6 text-[11px] font-extrabold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-2.5 py-1 flex items-center gap-1.5">
                              <AlertTriangleIcon size={13} className="shrink-0" />
                              <span>
                                {isFullyCancelled
                                  ? "STOP COOKING · CANCELLED"
                                  : `${cancelled} CANCELLED · COOK ONLY ${remaining}`}
                                {item.cancelReason ? ` (${item.cancelReason})` : ""}
                              </span>
                            </div>
                          )}

                          {item.modifiers && item.modifiers.length > 0 && !isFullyCancelled && (
                            <div className="mt-1.5 ml-6 flex flex-wrap gap-1.5">
                              {sortModifiersForDisplay(item.modifiers).map((m) => (
                                <span
                                  key={`${m.groupId}:${m.optionId}`}
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${
                                    m.kind === "PORTION"
                                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                                      : m.kind === "PREP"
                                        ? "bg-amber-100 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 border border-amber-300/70 dark:border-amber-500/40"
                                        : "bg-red-100 dark:bg-red-500/25 text-red-800 dark:text-red-200 border border-red-300/70 dark:border-red-500/40"
                                  }`}
                                >
                                  {m.kind === "PORTION"
                                    ? `[${m.optionName.toUpperCase()}]`
                                    : m.kind === "ADDON" || m.priceDelta > 0
                                      ? `+${m.optionName}`
                                      : m.optionName.toUpperCase()}
                                </span>
                              ))}
                            </div>
                          )}

                          {item.note && !isFullyCancelled && (
                            <div className="mt-1.5 ml-6 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 rounded-xl px-2.5 py-1">
                              Note: {item.note}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Ticket Actions */}
                <div className="px-4 py-3 bg-zinc-50/90 dark:bg-[#14161b] border-t border-zinc-200/80 dark:border-white/10 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => triggerPrint(kot)}
                    className="p-2.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-200 transition-colors shadow-2xs"
                    aria-label="Print KOT"
                  >
                    <PrinterIcon size={16} />
                  </button>

                  {canUpdate && allCancelled && kot.status !== "SERVED" ? (
                    <button
                      type="button"
                      onClick={() => updateKotStatus(kot.id, "SERVED")}
                      className="flex-1 min-h-11 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs font-extrabold shadow-xs transition-all"
                    >
                      Acknowledge &amp; Clear
                    </button>
                  ) : (
                    <>
                      {canUpdate && kot.status === "NEW" && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateKotStatus(kot.id, "PREPARING")}
                            className="flex-1 min-h-11 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-[0.98] text-white text-xs font-extrabold shadow-xs transition-all"
                          >
                            Start Preparing
                          </button>
                          <button
                            type="button"
                            onClick={() => updateKotStatus(kot.id, "SERVED")}
                            className="px-3 min-h-11 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-[0.98] text-white dark:text-zinc-900 text-xs font-extrabold flex items-center justify-center gap-1 shadow-xs transition-all shrink-0"
                            title="Mark served immediately"
                          >
                            <CheckIcon size={13} />
                            <span>Served</span>
                          </button>
                        </>
                      )}

                      {canUpdate && kot.status === "PREPARING" && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateKotStatus(kot.id, "READY")}
                            className="flex-1 min-h-11 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-xs font-extrabold flex items-center justify-center gap-1 shadow-xs transition-all"
                          >
                            <CheckIcon size={14} />
                            <span>Mark Ready</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => updateKotStatus(kot.id, "SERVED")}
                            className="px-3 min-h-11 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-[0.98] text-white dark:text-zinc-900 text-xs font-extrabold flex items-center justify-center gap-1 shadow-xs transition-all shrink-0"
                            title="Mark served immediately"
                          >
                            <CheckIcon size={13} />
                            <span>Served</span>
                          </button>
                        </>
                      )}

                      {canUpdate && kot.status === "READY" && (
                        <button
                          type="button"
                          onClick={() => updateKotStatus(kot.id, "SERVED")}
                          className="flex-1 min-h-11 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-[0.98] text-white dark:text-zinc-900 text-xs font-extrabold shadow-xs transition-all"
                        >
                          Mark Served
                        </button>
                      )}
                    </>
                  )}

                  {!canUpdate && (
                    <span className={`flex-1 text-center py-1.5 rounded-lg text-xs font-bold ${meta.badge}`}>
                      {meta.label}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
