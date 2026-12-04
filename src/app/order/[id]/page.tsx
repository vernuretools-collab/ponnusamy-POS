"use client";

import { useParams, useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DishImage } from "@/components/DishImage";
import {
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  MinusIcon,
  PlusIcon,
  PrinterIcon,
  ReceiptIcon,
  SearchIcon,
  SendIcon,
  VegBadge,
} from "@/components/Icons";
import { can } from "@/lib/permissions";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { calcTotals, useStore } from "@/lib/store";
import type { Bill, OrderChannel, PaymentMethod } from "@/lib/types";

const CHANNEL_LABEL: Record<OrderChannel, string> = {
  DINE_IN: "Dine-in",
  TAKEAWAY: "Takeaway",
  SWIGGY: "Swiggy",
  ZOMATO: "Zomato",
};

export default function OrderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-100 text-slate-500 font-medium">
          Loading order...
        </div>
      }
    >
      <OrderPageInner />
    </Suspense>
  );
}

function OrderPageInner() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const {
    orders,
    categories,
    menu,
    settings,
    currentStaff,
    addItemToOrder,
    updateOrderItemQty,
    updateOrderItemNote,
    setOrderDiscount,
    sendKot,
    markOrderBilled,
    settleOrder,
    cancelEmptyOrder,
  } = useStore();

  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showBillModal, setShowBillModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [settledBill, setSettledBill] = useState<Bill | null>(null);

  const order = orders.find((o) => o.id === params.id);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }

  if (!order) {
    return (
      <AppShell requiredPerm="TAKE_ORDER">
        <div className="max-w-md mx-auto mt-12 bg-white rounded-2xl p-6 border border-slate-200 text-center">
          <h2 className="text-lg font-bold text-slate-900">Order not found</h2>
          <p className="text-sm text-slate-500 mt-1">This order may have been closed or cancelled.</p>
          <button
            type="button"
            onClick={() => router.push("/tables")}
            className="mt-4 px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-bold"
          >
            Back to Tables
          </button>
        </div>
      </AppShell>
    );
  }

  const canBill = can(currentStaff?.role, "BILLING");
  const totals = calcTotals(order, settings.gstPercent);
  const pendingKotCount = order.items.reduce((sum, i) => sum + Math.max(0, i.qty - i.kotSentQty), 0);

  const filteredMenu = menu.filter((m) => {
    const matchCat = selectedCat === "ALL" || m.categoryId === selectedCat;
    const matchSearch = !search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchVeg = !vegOnly || m.isVeg;
    return matchCat && matchSearch && matchVeg;
  });

  function handleBack() {
    if (order && order.items.length === 0) {
      cancelEmptyOrder(order.id);
    }
    router.push("/tables");
  }

  function handleSendKot() {
    if (!order) return;
    const res = sendKot(order.id);
    if (res.ok && res.ticket) {
      flash(`KOT #${res.ticket.kotNumber} sent to kitchen`);
    } else {
      flash(res.error ?? "Nothing new to send");
    }
  }

  function openBilling() {
    if (!order) return;
    if (order.items.length === 0) {
      flash("Add items before generating a bill");
      return;
    }
    markOrderBilled(order.id);
    setShowBillModal(true);
  }

  function handleSettle() {
    if (!order) return;
    // Auto-send any unsent items to KOT before settling if needed
    if (pendingKotCount > 0) sendKot(order.id);
    const res = settleOrder(order.id, paymentMethod);
    if (res.ok && res.bill) {
      setSettledBill(res.bill);
    } else {
      flash(res.error ?? "Could not settle bill");
    }
  }

  const orderTitle =
    order.channel === "DINE_IN"
      ? `Table ${order.tableName}`
      : `${CHANNEL_LABEL[order.channel]}${order.externalOrderId ? ` #${order.externalOrderId}` : ""}`;

  function handlePrintBill() {
    if (!order) return;
    const billLabel = settledBill ? `#${settledBill.billNumber}` : `Order #${order.orderNumber}`;
    const dateStr = new Date(settledBill?.paidAt ?? order.createdAt).toLocaleString("en-IN");
    const itemsHtml = order.items
      .map(
        (item) =>
          `<div class="row"><span>${escapeHtml(item.name)} x${item.qty}</span><span>${item.price * item.qty}</span></div>`
      )
      .join("");
    const discountHtml =
      totals.discountAmount > 0
        ? `<div class="row"><span>Discount (${order.discountPercent}%)</span><span>-Rs.${totals.discountAmount}</span></div>`
        : "";
    const fssaiHtml = settings.fssai ? `<div class="center sub">FSSAI: ${escapeHtml(settings.fssai)}</div>` : "";
    const paidHtml = settledBill ? `<div class="sub" style="margin-top:4px;">Paid via: ${settledBill.paymentMethod}</div>` : "";

    printThermalHtml(
      `
      <div class="center title">${escapeHtml(settings.name)}</div>
      <div class="center sub">${escapeHtml(settings.address)}</div>
      <div class="center sub">Ph: ${escapeHtml(settings.phone)}</div>
      <div class="center sub">GSTIN: ${escapeHtml(settings.gstin)}</div>
      ${fssaiHtml}
      <div class="divider"></div>
      <div class="sub">Bill: ${escapeHtml(billLabel)} | ${escapeHtml(orderTitle)}</div>
      <div class="sub">Date: ${escapeHtml(dateStr)}</div>
      <div class="sub">Cashier: ${escapeHtml(currentStaff?.name ?? "Cashier")}</div>
      <div class="divider"></div>
      ${itemsHtml}
      <div class="divider"></div>
      <div class="row"><span>Subtotal</span><span>Rs.${totals.subtotal}</span></div>
      ${discountHtml}
      <div class="row"><span>CGST (${settings.gstPercent / 2}%)</span><span>Rs.${totals.cgst.toFixed(2)}</span></div>
      <div class="row"><span>SGST (${settings.gstPercent / 2}%)</span><span>Rs.${totals.sgst.toFixed(2)}</span></div>
      <div class="row total"><span>TOTAL</span><span>Rs.${totals.total}</span></div>
      ${paidHtml}
      <div class="footer">Thank you! Visit again.</div>
      `,
      `Bill ${billLabel} - ${settings.name}`
    );
  }

  return (
    <AppShell requiredPerm="TAKE_ORDER">
      {/* Top Order Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="w-10 h-10 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700"
            aria-label="Back to tables"
          >
            <ArrowLeftIcon size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">{orderTitle}</h1>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700">
                Order #{order.orderNumber}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {CHANNEL_LABEL[order.channel]} · Taken by {order.staffName}
            </p>
          </div>
        </div>

        {toast && (
          <div className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 shadow-md">
            <CheckIcon size={14} />
            <span>{toast}</span>
          </div>
        )}
      </div>

      {/* Main 2-Column POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Menu Picker */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-3">
          {/* Search + Veg Toggle */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes..."
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:border-red-600"
              />
            </div>
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                vegOnly
                  ? "bg-emerald-50 border-emerald-500 text-emerald-800"
                  : "bg-white border-slate-200 text-slate-700"
              }`}
            >
              <VegBadge isVeg />
              <span>Veg Only</span>
            </button>
          </div>

          {/* Category Tabs */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCat("ALL")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${
                selectedCat === "ALL" ? "bg-red-700 text-white" : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              All Items
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCat(c.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${
                  selectedCat === c.id ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Dish Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredMenu.map((item) => {
              const inCart = order.items.find((i) => i.menuItemId === item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.available || order.status === "PAID"}
                  onClick={() => addItemToOrder(order.id, item)}
                  className={`text-left rounded-2xl border bg-white overflow-hidden transition-all flex flex-col justify-between shadow-xs ${
                    !item.available
                      ? "opacity-45 border-slate-200 cursor-not-allowed"
                      : inCart
                        ? "border-red-500 ring-2 ring-red-500/25 active:scale-[0.98]"
                        : "border-slate-200 hover:border-slate-400 active:scale-[0.98]"
                  }`}
                >
                  <div className="relative w-full">
                    <DishImage src={item.imageUrl} alt={item.name} className="h-28 w-full" />
                    <span className="absolute top-2 right-2 bg-white/95 p-1 rounded-md shadow-xs">
                      <VegBadge isVeg={item.isVeg} />
                    </span>
                    {inCart && (
                      <span className="absolute top-2 left-2 text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-red-700 text-white shadow-sm">
                        {inCart.qty} in cart
                      </span>
                    )}
                    {!item.available && (
                      <span className="absolute inset-0 bg-slate-900/45 flex items-center justify-center text-xs font-extrabold text-white">
                        Out of Stock
                      </span>
                    )}
                  </div>
                  <div className="p-3 flex flex-col justify-between flex-1">
                    <div className="font-bold text-sm text-slate-900 leading-snug line-clamp-2">{item.name}</div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="font-extrabold text-sm text-slate-900">₹{item.price}</span>
                      {item.available && (
                        <span className="text-xs font-bold text-red-700 flex items-center gap-0.5">
                          <PlusIcon size={13} /> Add
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Order Cart & Actions */}
        <div className="lg:col-span-5 xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden lg:sticky lg:top-20">
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
            <div className="font-bold text-sm">Current Order</div>
            <div className="text-xs text-slate-300">
              {order.items.reduce((s, i) => s + i.qty, 0)} items
            </div>
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
            {order.items.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Tap dishes on the left to add them to this order.
              </div>
            ) : (
              order.items.map((item) => {
                const pending = item.qty - item.kotSentQty;
                return (
                  <div key={item.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <VegBadge isVeg={item.isVeg} />
                          <span className="font-bold text-sm text-slate-900 truncate">{item.name}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                          <span className="text-slate-500">₹{item.price} each</span>
                          {item.kotSentQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                              KOT sent: {item.kotSentQty}
                            </span>
                          )}
                          {pending > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                              New: +{pending}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(order.id, item.id, -1)}
                            className="w-7 h-7 flex items-center justify-center bg-slate-50 hover:bg-slate-200 text-slate-700"
                            aria-label="Decrease quantity"
                          >
                            <MinusIcon size={13} />
                          </button>
                          <span className="w-7 text-center text-xs font-extrabold text-slate-900">{item.qty}</span>
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(order.id, item.id, 1)}
                            className="w-7 h-7 flex items-center justify-center bg-slate-50 hover:bg-slate-200 text-slate-700"
                            aria-label="Increase quantity"
                          >
                            <PlusIcon size={13} />
                          </button>
                        </div>
                        <div className="w-14 text-right font-bold text-sm text-slate-900">
                          ₹{item.price * item.qty}
                        </div>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.note ?? ""}
                      onChange={(e) => updateOrderItemNote(order.id, item.id, e.target.value)}
                      placeholder="Kitchen note (e.g. less spicy, no onion)"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 focus:outline-none focus:border-red-500"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Totals Summary */}
          <div className="border-t border-slate-200 p-4 bg-slate-50 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-semibold">₹{totals.subtotal}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount ({order.discountPercent}%)</span>
                <span className="font-semibold">-₹{totals.discountAmount}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>CGST ({settings.gstPercent / 2}%) + SGST ({settings.gstPercent / 2}%)</span>
              <span className="font-semibold">₹{(totals.cgst + totals.sgst).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-base font-extrabold text-slate-900 pt-1.5 border-t border-slate-200">
              <span>Grand Total</span>
              <span>₹{totals.total}</span>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 gap-2 pt-3">
              <button
                type="button"
                disabled={pendingKotCount === 0}
                onClick={handleSendKot}
                className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <SendIcon size={16} />
                <span>
                  {pendingKotCount > 0 ? `Send KOT to Kitchen (${pendingKotCount} new)` : "All Items Sent to KOT"}
                </span>
              </button>

              {canBill && (
                <button
                  type="button"
                  disabled={order.items.length === 0}
                  onClick={openBilling}
                  className="w-full py-3 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  <ReceiptIcon size={16} />
                  <span>Generate Bill &amp; Pay (₹{totals.total})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bill & Payment Modal */}
      {showBillModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold">
                  {settledBill ? `Bill #${settledBill.billNumber} Paid` : `Bill — ${orderTitle}`}
                </h2>
                <p className="text-xs text-slate-300">{settings.name}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowBillModal(false);
                  if (settledBill) router.push("/tables");
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Itemized List */}
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 text-sm">
                {order.items.map((item) => (
                  <div key={item.id} className="py-1.5 flex justify-between">
                    <span className="text-slate-700">
                      {item.name} × {item.qty}
                    </span>
                    <span className="font-semibold text-slate-900">₹{item.price * item.qty}</span>
                  </div>
                ))}
              </div>

              {/* Discount Input (only before payment) */}
              {!settledBill && (
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <label className="text-xs font-bold text-slate-600">Discount (%)</label>
                  <div className="flex gap-1.5">
                    {[0, 5, 10, 15].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setOrderDiscount(order.id, pct)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                          order.discountPercent === pct
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tax & Total */}
              <div className="bg-slate-50 rounded-2xl p-4 space-y-1 text-xs border border-slate-200">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>₹{totals.subtotal}</span>
                </div>
                {totals.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount ({order.discountPercent}%)</span>
                    <span>-₹{totals.discountAmount}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>CGST ({settings.gstPercent / 2}%)</span>
                  <span>₹{totals.cgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>SGST ({settings.gstPercent / 2}%)</span>
                  <span>₹{totals.sgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-lg font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                  <span>Total Payable</span>
                  <span>₹{totals.total}</span>
                </div>
              </div>

              {/* Payment Method */}
              {!settledBill ? (
                <>
                  <div>
                    <div className="text-xs font-bold text-slate-600 mb-2">Payment Method</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(["UPI", "CASH", "CARD"] as PaymentMethod[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`py-2.5 rounded-xl border-2 text-sm font-extrabold ${
                            paymentMethod === m
                              ? "border-red-700 bg-red-50 text-red-700"
                              : "border-slate-200 bg-white text-slate-700"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handlePrintBill}
                      className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm flex items-center gap-1.5"
                    >
                      <PrinterIcon size={16} />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSettle}
                      className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-1.5"
                    >
                      <CheckIcon size={16} />
                      <span>Mark Paid ({paymentMethod})</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                    <CheckIcon size={16} />
                    <span>
                      Paid ₹{settledBill.total} via {settledBill.paymentMethod}. Table is now available.
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handlePrintBill}
                      className="flex-1 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-1.5"
                    >
                      <PrinterIcon size={16} />
                      <span>Print 80mm Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push("/tables")}
                      className="px-5 py-3 rounded-xl bg-red-700 hover:bg-red-800 text-white font-bold text-sm"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
