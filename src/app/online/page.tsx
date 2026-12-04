"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { CheckIcon, ChefHatIcon, ReceiptIcon, SendIcon, TruckIcon, VegBadge } from "@/components/Icons";
import { calcTotals, useStore } from "@/lib/store";
import type { KotStatus, KotTicket, Order } from "@/lib/types";

const KOT_BADGE: Record<KotStatus, string> = {
  NEW: "bg-red-100 text-red-800",
  PREPARING: "bg-amber-100 text-amber-800",
  READY: "bg-emerald-100 text-emerald-800",
  SERVED: "bg-slate-200 text-slate-700",
};

export default function OnlineOrdersPage() {
  const { orders, kots, menu, settings, importOnlineOrder } = useStore();
  const [tab, setTab] = useState<"ACTIVE" | "COMPLETED">("ACTIVE");
  const [channelFilter, setChannelFilter] = useState<"ALL" | "SWIGGY" | "ZOMATO">("ALL");
  const [webhookUrl, setWebhookUrl] = useState("/api/webhooks/urbanpiper");
  const [copied, setCopied] = useState(false);
  const [simulating, setSimulating] = useState<"SWIGGY" | "ZOMATO" | null>(null);
  const [simMessage, setSimMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setWebhookUrl(`${window.location.origin}/api/webhooks/urbanpiper`);
  }, []);

  const onlineOrders = orders.filter((o) => o.channel === "SWIGGY" || o.channel === "ZOMATO");
  const activeOrders = onlineOrders.filter((o) => o.status === "OPEN" || o.status === "BILLED");
  const completedOrders = onlineOrders.filter((o) => o.status === "PAID" || o.status === "CANCELLED");

  const visibleOrders = (tab === "ACTIVE" ? activeOrders : completedOrders).filter(
    (o) => channelFilter === "ALL" || o.channel === channelFilter
  );

  const swiggyActiveCount = activeOrders.filter((o) => o.channel === "SWIGGY").length;
  const zomatoActiveCount = activeOrders.filter((o) => o.channel === "ZOMATO").length;

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  }

  async function simulateIncomingOrder(channel: "SWIGGY" | "ZOMATO") {
    setSimulating(channel);
    setSimMessage(null);
    try {
      const available = menu.filter((m) => m.available);
      const pick = available.length >= 2 ? [available[0], available[Math.min(3, available.length - 1)]] : available;
      const extId = `${channel === "SWIGGY" ? "SWG" : "ZMT"}-${Math.floor(100000 + Math.random() * 900000)}`;

      // Send real UrbanPiper Order Relay JSON payload to our webhook endpoint
      const payload = {
        order: {
          details: {
            id: extId,
            channel: channel.toLowerCase(),
            ext_platforms: [{ id: extId, name: channel.toLowerCase() }],
          },
          items: pick.map((dish, idx) => ({
            merchant_id: dish.id,
            title: dish.name,
            quantity: idx === 0 ? 2 : 1,
            price: dish.price,
            food_type: dish.isVeg ? 1 : 2,
            instructions: idx === 0 ? "Pack sambar separately" : "",
          })),
        },
      };

      const res = await fetch("/api/webhooks/urbanpiper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok: boolean;
        mode?: "supabase" | "local";
        orderNumber?: number;
        kotNumber?: number;
        externalOrderId?: string;
        order?: Order;
        kot?: KotTicket;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setSimMessage({ ok: false, text: json.error || "Webhook test failed." });
      } else {
        if (json.mode === "local" && json.order && json.kot) {
          importOnlineOrder(json.order, json.kot);
        }
        setTab("ACTIVE");
        setSimMessage({
          ok: true,
          text: `Imported ${channel} #${json.externalOrderId ?? extId} as Order #${json.orderNumber ?? json.order?.orderNumber} and auto-sent KOT #${json.kotNumber ?? json.kot?.kotNumber} to Kitchen.`,
        });
      }
    } catch (err) {
      setSimMessage({ ok: false, text: err instanceof Error ? err.message : "Network error." });
    } finally {
      setSimulating(null);
    }
  }

  return (
    <AppShell requiredPerm="ONLINE_ORDER">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Online Orders (Swiggy & Zomato)</h1>
          <p className="text-sm text-slate-500">
            Auto-imported orders via UrbanPiper webhook + instant Kitchen KOT sync
          </p>
        </div>
        <Link
          href="/kitchen"
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center gap-2"
        >
          <ChefHatIcon size={16} />
          <span>Open Kitchen KOT</span>
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Active Online</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{activeOrders.length}</div>
        </div>
        <div className="bg-orange-50 rounded-2xl p-4 border border-orange-200 shadow-sm">
          <div className="text-xs font-semibold text-orange-700">Swiggy Active</div>
          <div className="text-2xl font-black text-orange-800 mt-1">{swiggyActiveCount}</div>
        </div>
        <div className="bg-red-50 rounded-2xl p-4 border border-red-200 shadow-sm">
          <div className="text-xs font-semibold text-red-700">Zomato Active</div>
          <div className="text-2xl font-black text-red-800 mt-1">{zomatoActiveCount}</div>
        </div>
        <div className="bg-emerald-50 rounded-2xl p-4 border border-emerald-200 shadow-sm">
          <div className="text-xs font-semibold text-emerald-700">Completed Online</div>
          <div className="text-2xl font-black text-emerald-800 mt-1">{completedOrders.length}</div>
        </div>
      </div>

      {/* UrbanPiper Webhook Setup & Free Test Simulator */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-red-100 text-red-700 flex items-center justify-center">
              <TruckIcon size={18} />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 text-base">UrbanPiper Webhook & Free Test Simulator</h2>
              <p className="text-xs text-slate-500">
                Paste this URL in UrbanPiper when ready, or click a button below to test a live webhook for free.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mb-3">
          <input
            type="text"
            readOnly
            value={webhookUrl}
            className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm font-mono text-slate-800"
          />
          <button
            type="button"
            onClick={handleCopyUrl}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shrink-0"
          >
            {copied ? <CheckIcon size={15} /> : null}
            <span>{copied ? "Copied URL" : "Copy Webhook URL"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={simulating !== null}
            onClick={() => simulateIncomingOrder("SWIGGY")}
            className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold flex items-center gap-2"
          >
            <SendIcon size={15} />
            <span>{simulating === "SWIGGY" ? "Sending Swiggy Webhook..." : "Simulate Swiggy Order"}</span>
          </button>

          <button
            type="button"
            disabled={simulating !== null}
            onClick={() => simulateIncomingOrder("ZOMATO")}
            className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold flex items-center gap-2"
          >
            <SendIcon size={15} />
            <span>{simulating === "ZOMATO" ? "Sending Zomato Webhook..." : "Simulate Zomato Order"}</span>
          </button>
        </div>

        {simMessage && (
          <div
            className={`mt-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold ${
              simMessage.ok
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-red-50 text-red-800 border border-red-200"
            }`}
          >
            {simMessage.text}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex bg-white rounded-xl p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => setTab("ACTIVE")}
            className={`px-4 py-1.5 rounded-lg text-sm font-bold ${
              tab === "ACTIVE" ? "bg-red-700 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Active ({activeOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("COMPLETED")}
            className={`px-4 py-1.5 rounded-lg text-sm font-bold ${
              tab === "COMPLETED" ? "bg-red-700 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Completed ({completedOrders.length})
          </button>
        </div>

        <div className="inline-flex bg-white rounded-xl p-1 border border-slate-200">
          {(["ALL", "SWIGGY", "ZOMATO"] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannelFilter(ch)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                channelFilter === ch ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {ch === "ALL" ? "All Channels" : ch === "SWIGGY" ? "Swiggy" : "Zomato"}
            </button>
          ))}
        </div>
      </div>

      {/* Orders Grid */}
      {visibleOrders.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 border border-slate-200 text-center text-slate-500">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <TruckIcon size={24} />
          </div>
          <p className="font-bold text-slate-700">No {tab.toLowerCase()} Swiggy or Zomato orders</p>
          <p className="text-sm mt-1">
            Tap <strong>Simulate Swiggy Order</strong> or <strong>Simulate Zomato Order</strong> above to test live webhook import.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleOrders.map((order) => {
            const totals = calcTotals(order, settings.gstPercent);
            const orderKot = kots.find((k) => k.orderId === order.id);
            const isSwiggy = order.channel === "SWIGGY";

            return (
              <div
                key={order.id}
                className={`bg-white rounded-2xl p-4 border-2 shadow-sm flex flex-col justify-between ${
                  isSwiggy ? "border-orange-200" : "border-red-200"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-black text-white ${
                          isSwiggy ? "bg-orange-500" : "bg-red-600"
                        }`}
                      >
                        {isSwiggy ? "SWIGGY" : "ZOMATO"}
                      </span>
                      <div className="font-extrabold text-slate-900 mt-1">
                        Order #{order.orderNumber}
                      </div>
                      {order.externalOrderId && (
                        <div className="text-xs font-mono text-slate-500">Ref: {order.externalOrderId}</div>
                      )}
                    </div>
                    <div className="text-right">
                      {orderKot && (
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            KOT_BADGE[orderKot.status]
                          }`}
                        >
                          KOT #{orderKot.kotNumber} · {orderKot.status}
                        </span>
                      )}
                      <div className="text-[11px] text-slate-400 mt-1">
                        {new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-b border-slate-100 py-2.5 mb-3">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-2 text-sm">
                        <div className="flex items-start gap-1.5 min-w-0">
                          <span className="mt-0.5 shrink-0">
                            <VegBadge isVeg={item.isVeg} />
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800">
                              {item.name} ×{item.qty}
                            </span>
                            {item.note && <div className="text-xs text-amber-700">Note: {item.note}</div>}
                          </div>
                        </div>
                        <span className="font-semibold text-slate-700 shrink-0">₹{item.price * item.qty}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500">Total (incl. {settings.gstPercent}% GST)</div>
                    <div className="text-lg font-black text-slate-900">₹{totals.total}</div>
                  </div>
                  <Link
                    href={`/order/${order.id}`}
                    className="px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <ReceiptIcon size={14} />
                    <span>{order.status === "PAID" ? "View Order" : "Bill & Settle"}</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
