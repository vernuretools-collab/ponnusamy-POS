"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CloseIcon, SettingsIcon, ShoppingBagIcon, TruckIcon, UsersIcon } from "@/components/Icons";
import { can } from "@/lib/permissions";
import { calcTotals, useStore } from "@/lib/store";
import type { OrderChannel, TableStatus } from "@/lib/types";

const STATUS_STYLE: Record<TableStatus, { card: string; badge: string; label: string; dot: string }> = {
  AVAILABLE: {
    card: "bg-white border-emerald-300 hover:border-emerald-500",
    badge: "bg-emerald-100 text-emerald-800",
    label: "Available",
    dot: "bg-emerald-500",
  },
  OCCUPIED: {
    card: "bg-orange-50 border-orange-300 hover:border-orange-500",
    badge: "bg-orange-100 text-orange-800",
    label: "Occupied",
    dot: "bg-orange-500",
  },
  BILLED: {
    card: "bg-blue-50 border-blue-300 hover:border-blue-500",
    badge: "bg-blue-100 text-blue-800",
    label: "Bill Printed",
    dot: "bg-blue-500",
  },
  BLOCKED: {
    card: "bg-slate-100 border-slate-300 opacity-75",
    badge: "bg-slate-200 text-slate-700",
    label: "Blocked",
    dot: "bg-slate-400",
  },
};

export default function TablesPage() {
  const { zones, tables, orders, settings, currentStaff, openTableOrder, createQuickOrder } = useStore();
  const router = useRouter();
  const [selectedZone, setSelectedZone] = useState<string>("ALL");
  const [onlineModal, setOnlineModal] = useState<"SWIGGY" | "ZOMATO" | null>(null);
  const [externalId, setExternalId] = useState("");

  const visibleTables =
    selectedZone === "ALL" ? tables : tables.filter((t) => t.zoneId === selectedZone);

  const activeQuickOrders = orders.filter(
    (o) => o.channel !== "DINE_IN" && (o.status === "OPEN" || o.status === "BILLED")
  );

  const counts = {
    AVAILABLE: visibleTables.filter((t) => t.status === "AVAILABLE").length,
    OCCUPIED: visibleTables.filter((t) => t.status === "OCCUPIED").length,
    BILLED: visibleTables.filter((t) => t.status === "BILLED").length,
    BLOCKED: visibleTables.filter((t) => t.status === "BLOCKED").length,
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

  return (
    <AppShell requiredPerm="TAKE_ORDER">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Table Map</h1>
          <p className="text-sm text-slate-500">Tap any table to take orders, send KOT, or generate a bill</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canOnline && (
            <>
              <button
                type="button"
                onClick={() => startQuick("TAKEAWAY")}
                className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5"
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
                className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5"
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
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5"
              >
                <TruckIcon size={15} />
                <span>Zomato</span>
              </button>
            </>
          )}

          {can(currentStaff?.role, "MANAGE_TABLES") && (
            <Link
              href="/admin/tables"
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5"
            >
              <SettingsIcon size={15} />
              <span>Zones &amp; Tables</span>
            </Link>
          )}
        </div>
      </div>

      {/* Active Takeaway / Swiggy / Zomato Orders */}
      {activeQuickOrders.length > 0 && (
        <div className="mb-5 bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">
            Active Takeaway &amp; Online Orders ({activeQuickOrders.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {activeQuickOrders.map((o) => {
              const total = calcTotals(o, settings.gstPercent).total;
              const badgeColor =
                o.channel === "SWIGGY"
                  ? "bg-orange-500 text-white"
                  : o.channel === "ZOMATO"
                    ? "bg-red-600 text-white"
                    : "bg-teal-700 text-white";
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => router.push(`/order/${o.id}`)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:border-slate-400 flex items-center gap-2.5 text-left"
                >
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${badgeColor}`}>
                    {o.channel}
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {o.externalOrderId ? `#${o.externalOrderId}` : `Order #${o.orderNumber}`}
                  </span>
                  <span className="text-xs font-extrabold text-slate-700">₹{total}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Zone Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
        <button
          type="button"
          onClick={() => setSelectedZone("ALL")}
          className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-colors ${
            selectedZone === "ALL"
              ? "bg-red-700 text-white shadow-sm"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          All Zones ({tables.length})
        </button>
        {zones.map((z) => {
          const count = tables.filter((t) => t.zoneId === z.id).length;
          const active = selectedZone === z.id;
          return (
            <button
              key={z.id}
              type="button"
              onClick={() => setSelectedZone(z.id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-2 ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: z.color }} />
              <span>{z.name}</span>
              <span className={active ? "text-slate-300" : "text-slate-400"}>({count})</span>
            </button>
          );
        })}
      </div>

      {/* Status Summary Bar */}
      <div className="flex flex-wrap gap-3 mb-5 text-xs font-semibold">
        {(["AVAILABLE", "OCCUPIED", "BILLED", "BLOCKED"] as TableStatus[]).map((st) => (
          <div key={st} className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-full border border-slate-200">
            <span className={`w-2.5 h-2.5 rounded-full ${STATUS_STYLE[st].dot}`} />
            <span className="text-slate-700">{STATUS_STYLE[st].label}:</span>
            <span className="font-bold text-slate-900">{counts[st]}</span>
          </div>
        ))}
      </div>

      {/* Tables Grid */}
      {visibleTables.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
          No tables in this zone yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {visibleTables.map((table) => {
            const st = STATUS_STYLE[table.status];
            const zone = zoneById[table.zoneId];
            const runningOrder = orders.find(
              (o) => o.tableId === table.id && (o.status === "OPEN" || o.status === "BILLED")
            );
            const runningTotal = runningOrder ? calcTotals(runningOrder, settings.gstPercent).total : 0;

            return (
              <button
                key={table.id}
                type="button"
                disabled={table.status === "BLOCKED"}
                onClick={() => handleTableClick(table.id)}
                className={`text-left p-4 rounded-2xl border-2 shadow-xs transition-all flex flex-col justify-between min-h-[128px] ${st.card} ${
                  table.status === "BLOCKED" ? "cursor-not-allowed" : "active:scale-[0.98]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xl font-extrabold text-slate-900">{table.name}</span>
                  {zone && (
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white"
                      style={{ backgroundColor: zone.color }}
                    >
                      {zone.name}
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <div className="text-xs text-slate-500 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <UsersIcon size={13} />
                      <span>{table.seats}</span>
                    </span>
                    {runningOrder && runningTotal > 0 && (
                      <span className="font-extrabold text-slate-900">₹{runningTotal}</span>
                    )}
                  </div>
                  <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${st.badge}`}>
                    {st.label}
                  </span>
                  {table.status === "BLOCKED" && table.blockedReason && (
                    <div className="text-[11px] text-slate-500 mt-1 truncate">{table.blockedReason}</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Swiggy / Zomato Order ID Modal */}
      {onlineModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setOnlineModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startQuick(onlineModal, externalId);
              setOnlineModal(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">
                New {onlineModal === "SWIGGY" ? "Swiggy" : "Zomato"} Order
              </h2>
              <button
                type="button"
                onClick={() => setOnlineModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                {onlineModal === "SWIGGY" ? "Swiggy" : "Zomato"} Order ID (optional)
              </label>
              <input
                type="text"
                autoFocus
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="e.g. 4829"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-red-600"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOnlineModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white text-sm font-bold ${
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
