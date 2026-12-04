"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CheckIcon, ChefHatIcon, ClockIcon, PrinterIcon, VegBadge } from "@/components/Icons";
import { can } from "@/lib/permissions";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { useStore } from "@/lib/store";
import type { KotStatus, KotTicket, OrderChannel } from "@/lib/types";

const STATUS_META: Record<KotStatus, { label: string; header: string; badge: string }> = {
  NEW: { label: "New", header: "bg-red-700 text-white", badge: "bg-red-100 text-red-800" },
  PREPARING: { label: "Preparing", header: "bg-amber-600 text-white", badge: "bg-amber-100 text-amber-800" },
  READY: { label: "Ready to Serve", header: "bg-emerald-600 text-white", badge: "bg-emerald-100 text-emerald-800" },
  SERVED: { label: "Served", header: "bg-slate-600 text-white", badge: "bg-slate-200 text-slate-700" },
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

export default function KitchenPage() {
  const { kots, currentStaff, updateKotStatus } = useStore();
  const [tab, setTab] = useState<"ACTIVE" | "SERVED">("ACTIVE");
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  const canUpdate = can(currentStaff?.role, "UPDATE_KOT");
  const activeKots = kots.filter((k) => k.status !== "SERVED");
  const servedKots = kots.filter((k) => k.status === "SERVED");
  const visible = tab === "ACTIVE" ? activeKots : servedKots;

  function triggerPrint(kot: KotTicket) {
    const label = kot.channel === "DINE_IN" ? `TABLE ${kot.tableName}` : kot.channel;
    const refHtml = kot.externalOrderId ? `<div class="center sub">Ref: #${escapeHtml(kot.externalOrderId)}</div>` : "";
    const itemsHtml = kot.items
      .map(
        (item) =>
          `<div style="margin-bottom:4px;">
            <div class="row bold"><span>${escapeHtml(item.name)}</span><span>x${item.qty}</span></div>
            ${item.note ? `<div class="note">* ${escapeHtml(item.note)}</div>` : ""}
          </div>`
      )
      .join("");

    printThermalHtml(
      `
      <div class="center title">KITCHEN ORDER TICKET</div>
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
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Kitchen Display (KOT)</h1>
          <p className="text-sm text-slate-500">
            Live kitchen tickets · Auto-syncs across tabs &amp; devices
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("ACTIVE")}
            className={`px-4 py-2 rounded-xl text-sm font-bold ${
              tab === "ACTIVE" ? "bg-red-700 text-white shadow-sm" : "bg-white border border-slate-200 text-slate-700"
            }`}
          >
            Active ({activeKots.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("SERVED")}
            className={`px-4 py-2 rounded-xl text-sm font-bold ${
              tab === "SERVED" ? "bg-slate-900 text-white shadow-sm" : "bg-white border border-slate-200 text-slate-700"
            }`}
          >
            Served ({servedKots.length})
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center max-w-xl mx-auto mt-8 shadow-xs">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <ChefHatIcon size={28} />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {tab === "ACTIVE" ? "No Active KOTs" : "No Served KOTs Yet"}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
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

            return (
              <div
                key={kot.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Ticket Header */}
                  <div className={`px-4 py-3 flex items-center justify-between gap-2 ${meta.header}`}>
                    <div>
                      <div className="font-extrabold text-base leading-tight">
                        KOT #{kot.kotNumber} · {title}
                      </div>
                      <div className="text-[11px] opacity-90 flex items-center gap-1 mt-0.5">
                        <ClockIcon size={12} />
                        <span>{elapsed === 0 ? "Just now" : `${elapsed}m ago`}</span>
                      </div>
                    </div>
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${CHANNEL_BADGE[kot.channel]}`}>
                      {meta.label}
                    </span>
                  </div>

                  {/* Ticket Items */}
                  <div className="p-4 divide-y divide-slate-100">
                    {kot.items.map((item, idx) => (
                      <div key={idx} className="py-2 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <VegBadge isVeg={item.isVeg} />
                            <span className="font-bold text-sm text-slate-900">{item.name}</span>
                          </div>
                          <span className="text-base font-black text-red-700 shrink-0">×{item.qty}</span>
                        </div>
                        {item.note && (
                          <div className="mt-1 ml-6 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                            Note: {item.note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Ticket Actions */}
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => triggerPrint(kot)}
                    className="p-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700"
                    aria-label="Print KOT"
                  >
                    <PrinterIcon size={16} />
                  </button>

                  {canUpdate && kot.status === "NEW" && (
                    <button
                      type="button"
                      onClick={() => updateKotStatus(kot.id, "PREPARING")}
                      className="flex-1 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold"
                    >
                      Start Preparing
                    </button>
                  )}

                  {canUpdate && kot.status === "PREPARING" && (
                    <button
                      type="button"
                      onClick={() => updateKotStatus(kot.id, "READY")}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1"
                    >
                      <CheckIcon size={14} />
                      <span>Mark Ready</span>
                    </button>
                  )}

                  {canUpdate && kot.status === "READY" && (
                    <button
                      type="button"
                      onClick={() => updateKotStatus(kot.id, "SERVED")}
                      className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold"
                    >
                      Mark Served
                    </button>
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
