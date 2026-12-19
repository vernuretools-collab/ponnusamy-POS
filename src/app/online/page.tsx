"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  CheckIcon,
  ChefHatIcon,
  CloseIcon,
  ReceiptIcon,
  SendIcon,
  SettingsIcon,
  TruckIcon,
  VegBadge,
} from "@/components/Icons";
import { can } from "@/lib/permissions";
import { calcTotals, useStore } from "@/lib/store";
import type { KotStatus, KotTicket, Order } from "@/lib/types";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";

const KOT_BADGE: Record<KotStatus, string> = {
  NEW: "bg-red-100 dark:bg-red-500/20 text-red-800 dark:text-red-300",
  PREPARING: "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300",
  READY: "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300",
  SERVED: "bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-zinc-300",
};

export default function OnlineOrdersPage() {
  const { currentStaff, orders, kots, menu, settings, importOnlineOrder } = useStore();
  const canManageWebhook = can(currentStaff?.role, "REPORTS");
  const [tab, setTab] = useState<"ACTIVE" | "COMPLETED">("ACTIVE");
  const [channelFilter, setChannelFilter] = useState<"ALL" | "SWIGGY" | "ZOMATO">("ALL");
  const [webhookUrl, setWebhookUrl] = useState("/api/webhooks/urbanpiper");
  const [copied, setCopied] = useState(false);
  const [simulating, setSimulating] = useState<"SWIGGY" | "ZOMATO" | null>(null);
  const [simMessage, setSimMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [webhookSecretInput, setWebhookSecretInput] = useState("");
  const [showWebhookModal, setShowWebhookModal] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      setWebhookUrl(`${window.location.origin}/api/webhooks/urbanpiper`);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEscapeKey(showWebhookModal && canManageWebhook, () => setShowWebhookModal(false));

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

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (webhookSecretInput.trim()) {
        headers["x-urbanpiper-secret"] = webhookSecretInput.trim();
      }
      const res = await fetch("/api/webhooks/urbanpiper", {
        method: "POST",
        headers,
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
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            Online Orders (Swiggy &amp; Zomato)
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Auto-imported orders via UrbanPiper webhook + instant Kitchen KOT sync
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canManageWebhook && (
            <button
              type="button"
              onClick={() => setShowWebhookModal(true)}
              className="min-h-11 px-4 py-2.5 rounded-xl bg-white dark:bg-white/10 hover:bg-zinc-50 dark:hover:bg-white/15 active:scale-[0.98] text-zinc-800 dark:text-zinc-100 border border-zinc-200/90 dark:border-white/15 text-xs sm:text-sm font-bold flex items-center gap-2 shadow-2xs transition-all"
            >
              <SettingsIcon size={16} className="text-red-600 dark:text-red-400" />
              <span>Webhook &amp; Test</span>
            </button>
          )}
          <Link
            href="/kitchen"
            className="min-h-11 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white active:scale-[0.98] text-white dark:text-zinc-900 text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs transition-all"
          >
            <ChefHatIcon size={16} />
            <span>Open Kitchen KOT</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mb-6">
        <div className="pos-card rounded-2xl p-4">
          <div className="text-xs font-bold text-zinc-500 dark:text-zinc-400">Active Online</div>
          <div className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">{activeOrders.length}</div>
        </div>
        <div className="bg-gradient-to-b from-orange-50/80 to-white dark:from-orange-500/15 dark:to-[#181a20] rounded-2xl p-4 border border-orange-200/80 dark:border-orange-500/30 shadow-2xs">
          <div className="text-xs font-bold text-orange-700 dark:text-orange-300">Swiggy Active</div>
          <div className="text-2xl font-extrabold text-orange-800 dark:text-orange-200 mt-1 tabular-nums">{swiggyActiveCount}</div>
        </div>
        <div className="bg-gradient-to-b from-red-50/80 to-white dark:from-red-500/15 dark:to-[#181a20] rounded-2xl p-4 border border-red-200/80 dark:border-red-500/30 shadow-2xs">
          <div className="text-xs font-bold text-red-700 dark:text-red-300">Zomato Active</div>
          <div className="text-2xl font-extrabold text-red-800 dark:text-red-200 mt-1 tabular-nums">{zomatoActiveCount}</div>
        </div>
        <div className="bg-gradient-to-b from-emerald-50/80 to-white dark:from-emerald-500/15 dark:to-[#181a20] rounded-2xl p-4 border border-emerald-200/80 dark:border-emerald-500/30 shadow-2xs">
          <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">Completed Online</div>
          <div className="text-2xl font-extrabold text-emerald-800 dark:text-emerald-200 mt-1 tabular-nums">{completedOrders.length}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="inline-flex bg-white/90 dark:bg-[#181a20] rounded-2xl p-1 border border-zinc-200/80 dark:border-white/10 shadow-2xs gap-1">
          <button
            type="button"
            onClick={() => setTab("ACTIVE")}
            className={`px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all tabular-nums ${
              tab === "ACTIVE" ? "bg-red-600 text-white shadow-xs" : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10"
            }`}
          >
            Active ({activeOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("COMPLETED")}
            className={`px-4 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all tabular-nums ${
              tab === "COMPLETED"
                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs"
                : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10"
            }`}
          >
            Completed ({completedOrders.length})
          </button>
        </div>

        <div className="inline-flex bg-white/90 dark:bg-[#181a20] rounded-2xl p-1 border border-zinc-200/80 dark:border-white/10 shadow-2xs gap-1">
          {(["ALL", "SWIGGY", "ZOMATO"] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannelFilter(ch)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                channelFilter === ch
                  ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs"
                  : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10"
              }`}
            >
              {ch === "ALL" ? "All Channels" : ch === "SWIGGY" ? "Swiggy" : "Zomato"}
            </button>
          ))}
        </div>
      </div>

      {/* Orders Grid */}
      {visibleOrders.length === 0 ? (
        <div className="pos-card rounded-3xl p-12 text-center text-zinc-500 dark:text-zinc-400">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-white/10 text-zinc-400 flex items-center justify-center mx-auto mb-3 border border-zinc-200/70 dark:border-white/10">
            <TruckIcon size={24} />
          </div>
          <p className="font-extrabold text-zinc-800 dark:text-zinc-100">No {tab.toLowerCase()} Swiggy or Zomato orders</p>
          <p className="text-sm mt-1">
            {canManageWebhook
              ? "Live orders from UrbanPiper will appear here automatically, or open the test simulator to send a sample order."
              : "Live Swiggy and Zomato orders from UrbanPiper will appear here automatically."}
          </p>
          {canManageWebhook && (
            <button
              type="button"
              onClick={() => setShowWebhookModal(true)}
              className="mt-4 min-h-11 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-white/10 hover:bg-zinc-800 dark:hover:bg-white/15 border border-transparent dark:border-white/15 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-all active:scale-[0.98]"
            >
              <SettingsIcon size={15} />
              <span>Open Webhook &amp; Test Simulator</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleOrders.map((order) => {
            const totals = calcTotals(order, settings.gstPercent);
            const orderKots = kots.filter((k) => k.orderId === order.id);
            const isSwiggy = order.channel === "SWIGGY";

            return (
              <div
                key={order.id}
                className="relative overflow-hidden pos-card pos-card-hover rounded-2xl p-5 pt-6 flex flex-col justify-between"
              >
                <div className={`absolute top-0 inset-x-0 h-1.5 ${isSwiggy ? "bg-orange-500" : "bg-red-600"}`} />
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3.5">
                    <div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-extrabold tracking-wide text-white ${
                          isSwiggy ? "bg-orange-500" : "bg-red-600"
                        }`}
                      >
                        {isSwiggy ? "SWIGGY" : "ZOMATO"}
                      </span>
                      <div className="font-extrabold text-zinc-900 dark:text-zinc-50 mt-1.5 tabular-nums">
                        Order #{order.orderNumber}
                      </div>
                      {order.externalOrderId && (
                        <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">Ref: {order.externalOrderId}</div>
                      )}
                    </div>
                    <div className="text-right">
                      {orderKots.length > 0 && (
                        <div className="flex flex-col items-end gap-1">
                          {orderKots.map((kot) => (
                            <span
                              key={kot.id}
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                                KOT_BADGE[kot.status]
                              }`}
                            >
                              KOT #{kot.kotNumber}
                              {kot.stationName ? ` · ${kot.stationName}` : ""} · {kot.status}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="text-[11px] text-zinc-400 mt-1 tabular-nums">
                        {new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-b border-zinc-100 dark:border-white/10 py-3 mb-3.5">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-2 text-sm">
                        <div className="flex items-start gap-1.5 min-w-0">
                          <span className="mt-0.5 shrink-0">
                            <VegBadge isVeg={item.isVeg} />
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                              {item.name} ×{item.qty}
                            </span>
                            {item.note && <div className="text-xs text-amber-700 dark:text-amber-300">Note: {item.note}</div>}
                          </div>
                        </div>
                        <span className="font-semibold text-zinc-700 dark:text-zinc-200 shrink-0 tabular-nums">
                          ₹{item.price * item.qty}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">Total (incl. {settings.gstPercent}% GST)</div>
                    <div className="text-lg font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">₹{totals.total}</div>
                  </div>
                  <Link
                    href={`/order/${order.id}`}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all"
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
      {/* UrbanPiper Webhook & Test Simulator Popup Modal */}
      {showWebhookModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-labelledby="webhook-modal-title"
          onClick={() => setShowWebhookModal(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-zinc-200/80 dark:border-white/10 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-500/15 border border-red-100 dark:border-red-500/25 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <TruckIcon size={20} />
                </div>
                <div>
                  <h2 id="webhook-modal-title" className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight">
                    UrbanPiper Webhook &amp; Test Simulator
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Connect Swiggy &amp; Zomato via UrbanPiper or trigger a free test order.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWebhookModal(false)}
                aria-label="Close webhook modal"
                className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors shrink-0"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5">
              <div>
                <label
                  htmlFor="urbanpiper-webhook-url"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2"
                >
                  Webhook Endpoint URL
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="urbanpiper-webhook-url"
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 min-h-11 px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-mono text-zinc-700 dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white active:scale-[0.98] text-white dark:text-zinc-900 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shrink-0 transition-all"
                  >
                    {copied ? <CheckIcon size={15} /> : null}
                    <span>{copied ? "Copied URL" : "Copy URL"}</span>
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                  Configure UrbanPiper to send <code className="font-mono font-bold">x-urbanpiper-secret</code> matching your server <code className="font-mono font-bold">URBANPIPER_WEBHOOK_SECRET</code>.
                </p>
              </div>

              <div className="pt-4 border-t border-zinc-100 dark:border-white/10 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Free Live Webhook Simulator
                </div>
                <div>
                  <label
                    htmlFor="urbanpiper-webhook-secret"
                    className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Webhook Secret (required in production, kept in memory only)
                  </label>
                  <input
                    id="urbanpiper-webhook-secret"
                    type="password"
                    autoComplete="off"
                    value={webhookSecretInput}
                    onChange={(e) => setWebhookSecretInput(e.target.value)}
                    placeholder="Optional locally; required if URBANPIPER_WEBHOOK_SECRET is set"
                    className="w-full min-h-11 px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs text-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={simulating !== null}
                    onClick={() => simulateIncomingOrder("SWIGGY")}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.98] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all"
                  >
                    <SendIcon size={15} />
                    <span>{simulating === "SWIGGY" ? "Sending Swiggy..." : "Simulate Swiggy Order"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={simulating !== null}
                    onClick={() => simulateIncomingOrder("ZOMATO")}
                    className="min-h-11 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.98] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all"
                  >
                    <SendIcon size={15} />
                    <span>{simulating === "ZOMATO" ? "Sending Zomato..." : "Simulate Zomato Order"}</span>
                  </button>
                </div>
              </div>

              {simMessage && (
                <div
                  className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-semibold ${
                    simMessage.ok
                      ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30"
                      : "bg-red-50 dark:bg-red-500/15 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-500/30"
                  }`}
                >
                  {simMessage.text}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
