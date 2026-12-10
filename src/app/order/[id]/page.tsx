"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DishImage } from "@/components/DishImage";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightLeftIcon,
  CheckIcon,
  CloseIcon,
  MessageCircleIcon,
  MinusIcon,
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  ReceiptIcon,
  SearchIcon,
  SendIcon,
  VegBadge,
} from "@/components/Icons";
import { ManagerAuthModal } from "@/components/ManagerAuthModal";
import { UpiQrCard } from "@/components/UpiQrCard";
import { can } from "@/lib/permissions";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { calcItemsTotals, calcTotals, getUnbilledItems, useStore } from "@/lib/store";
import type { Bill, OrderChannel, OrderItem, PaymentMethod } from "@/lib/types";
import { buildUpiPaymentUri, generateUpiQrSvg, isValidUpiId } from "@/lib/upi";
import { buildWhatsAppBillUrl } from "@/lib/whatsapp";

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
    bills,
    zones,
    tables,
    categories,
    menu,
    inventory,
    recipes,
    settings,
    currentStaff,
    addItemToOrder,
    updateOrderItemQty,
    updateOrderItemNote,
    setOrderDiscount,
    sendKot,
    markOrderBilled,
    transferTable,
    settleOrder,
    settlePartialOrder,
    cancelEmptyOrder,
    cancelKotItem,
  } = useStore();

  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "error" } | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showBillModal, setShowBillModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<PaymentMethod, string>>({
    UPI: "",
    CASH: "",
    CARD: "",
  });
  const [settledBill, setSettledBill] = useState<Bill | null>(null);
  const [settledOrderClosed, setSettledOrderClosed] = useState(true);
  const [isItemSplitMode, setIsItemSplitMode] = useState(false);
  const [selectedSplitQty, setSelectedSplitQty] = useState<Record<string, number>>({});
  const [customerPhone, setCustomerPhone] = useState("");
  const [cancelTargetItem, setCancelTargetItem] = useState<OrderItem | null>(null);

  const order = orders.find((o) => o.id === params.id);

  function flash(text: string, kind: "ok" | "error" = "ok") {
    setToast({ text, kind });
    setTimeout(() => setToast(null), kind === "error" ? 5000 : 3000);
  }

  if (!order) {
    return (
      <AppShell requiredPerm="TAKE_ORDER">
        <div className="max-w-md mx-auto mt-12 bg-white dark:bg-[#181a20] rounded-2xl p-6 border border-slate-200 text-center">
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
  const unbilledItems = getUnbilledItems(order);
  const unbilledTotalQty = unbilledItems.reduce((sum, i) => sum + i.qty, 0);
  const orderBills = bills.filter((b) => b.orderId === order.id && !b.voided);
  const paidSplitsTotal = orderBills.reduce((sum, b) => sum + b.total, 0);
  const totals = calcTotals(order, settings.gstPercent);
  const pendingKotCount = order.items.reduce((sum, i) => sum + Math.max(0, i.qty - i.kotSentQty), 0);

  // Active items & totals for the Billing modal (supports both Full Bill and Split by Items)
  const activeBillItems: OrderItem[] = settledBill
    ? settledBill.items
    : isItemSplitMode
      ? unbilledItems
          .map((item) => {
            const q = Math.min(item.qty, Math.max(0, selectedSplitQty[item.id] ?? 0));
            return q > 0 ? { ...item, qty: q } : null;
          })
          .filter((i): i is OrderItem => i !== null)
      : unbilledItems;

  const activeBillTotals = settledBill
    ? {
        subtotal: settledBill.subtotal,
        discountAmount: settledBill.discountAmount,
        taxable: Math.max(0, settledBill.subtotal - settledBill.discountAmount),
        cgst: settledBill.cgst,
        sgst: settledBill.sgst,
        total: settledBill.total,
      }
    : calcItemsTotals(activeBillItems, order.discountPercent || 0, settings.gstPercent);

  // Track ingredients already claimed by unsent items in this order
  const pendingUsage: Record<string, number> = {};
  for (const oi of order.items) {
    const delta = Math.max(0, oi.qty - oi.kotSentQty);
    if (delta <= 0) continue;
    for (const line of recipes[oi.menuItemId] ?? []) {
      pendingUsage[line.inventoryItemId] =
        (pendingUsage[line.inventoryItemId] ?? 0) + line.qtyPerDish * delta;
    }
  }

  function missingIngredientFor(menuItemId: string): string | null {
    const recipe = recipes[menuItemId] ?? [];
    for (const line of recipe) {
      const inv = inventory.find((x) => x.id === line.inventoryItemId);
      if (!inv) continue;
      const alreadyClaimed = pendingUsage[inv.id] ?? 0;
      const remaining = inv.currentStock - alreadyClaimed;
      if (remaining + 1e-9 < line.qtyPerDish) {
        return inv.name;
      }
    }
    return null;
  }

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
      flash(`KOT #${res.ticket.kotNumber} sent to kitchen`, "ok");
    } else {
      flash(res.error ?? "Nothing new to send", "error");
    }
  }

  function openBilling(startInItemSplit = false) {
    if (!order) return;
    if (unbilledItems.length === 0) {
      flash("No unbilled items remaining on this order", "error");
      return;
    }
    markOrderBilled(order.id);
    setSettledBill(null);
    setSettledOrderClosed(true);
    setIsItemSplitMode(startInItemSplit && unbilledTotalQty > 1);
    setSelectedSplitQty({});
    setIsSplitMode(false);
    setSplitAmounts({ UPI: "", CASH: "", CARD: "" });
    setCustomerPhone("");
    setShowBillModal(true);
  }

  function handleTransferTo(targetTableId: string) {
    if (!order) return;
    const res = transferTable(order.id, targetTableId);
    setShowTransferModal(false);
    if (res.ok && res.tableName) {
      flash(`Transferred Order #${order.orderNumber} to Table ${res.tableName}`, "ok");
    } else {
      flash(res.error ?? "Could not transfer table", "error");
    }
  }

  const splitParsed: Record<PaymentMethod, number> = {
    UPI: Math.max(0, Math.round(Number(splitAmounts.UPI) || 0)),
    CASH: Math.max(0, Math.round(Number(splitAmounts.CASH) || 0)),
    CARD: Math.max(0, Math.round(Number(splitAmounts.CARD) || 0)),
  };
  const splitSum = splitParsed.UPI + splitParsed.CASH + splitParsed.CARD;
  const splitRemaining = activeBillTotals.total - splitSum;

  function handleSettle() {
    if (!order) return;
    if (activeBillItems.length === 0) {
      flash("Select at least one item to bill", "error");
      return;
    }
    if (isSplitMode && splitRemaining !== 0) {
      flash(`Split total (₹${splitSum}) must equal ₹${activeBillTotals.total}`, "error");
      return;
    }
    // Auto-send any unsent items to KOT before settling if needed
    if (pendingKotCount > 0) {
      const kotRes = sendKot(order.id);
      if (!kotRes.ok) {
        setShowBillModal(false);
        flash(kotRes.error ?? "Insufficient stock for pending KOT items", "error");
        return;
      }
    }

    if (isItemSplitMode) {
      const res = settlePartialOrder(
        order.id,
        selectedSplitQty,
        paymentMethod,
        isSplitMode ? splitParsed : undefined
      );
      if (res.ok && res.bill) {
        setSettledBill(res.bill);
        setSettledOrderClosed(Boolean(res.orderClosed));
      } else {
        flash(res.error ?? "Could not settle split bill", "error");
      }
      return;
    }

    const res = settleOrder(order.id, paymentMethod, isSplitMode ? splitParsed : undefined);
    if (res.ok && res.bill) {
      setSettledBill(res.bill);
      setSettledOrderClosed(true);
    } else {
      flash(res.error ?? "Could not settle bill", "error");
    }
  }

  const orderTitle =
    order.channel === "DINE_IN"
      ? `Table ${order.tableName}`
      : `${CHANNEL_LABEL[order.channel]}${order.externalOrderId ? ` #${order.externalOrderId}` : ""}`;

  async function handlePrintBill() {
    if (!order || activeBillItems.length === 0) return;
    const billLabel = settledBill ? `#${settledBill.billNumber}` : `Order #${order.orderNumber}`;
    const printSourceTitle = settledBill?.tableName
      ? `Table ${settledBill.tableName}`
      : isItemSplitMode && order.tableName
        ? `Table ${order.tableName} · Split ${orderBills.length + 1}`
        : orderTitle;
    const dateStr = new Date(settledBill?.paidAt ?? order.createdAt).toLocaleString("en-IN");
    const itemsHtml = activeBillItems
      .map(
        (item) =>
          `<div class="row"><span>${escapeHtml(item.name)} x${item.qty}</span><span>${item.price * item.qty}</span></div>`
      )
      .join("");
    const discountHtml =
      activeBillTotals.discountAmount > 0
        ? `<div class="row"><span>Discount (${settledBill?.discountPercent ?? order.discountPercent}%)</span><span>-Rs.${activeBillTotals.discountAmount}</span></div>`
        : "";
    const fssaiHtml = settings.fssai ? `<div class="center sub">FSSAI: ${escapeHtml(settings.fssai)}</div>` : "";
    const paidLabel = settledBill?.paymentSplit
      ? Object.entries(settledBill.paymentSplit)
          .map(([m, amt]) => `${m} Rs.${amt}`)
          .join(" + ")
      : settledBill?.paymentMethod;
    const paidHtml = settledBill ? `<div class="sub" style="margin-top:4px;">Paid via: ${escapeHtml(paidLabel ?? "")}</div>` : "";

    // Print exact-amount UPI QR on UNPAID bills only (omitted on already-paid receipts to prevent double payment)
    let upiQrHtml = "";
    const qrAmount = isSplitMode && splitParsed.UPI > 0 ? splitParsed.UPI : activeBillTotals.total;
    if (!settledBill && isValidUpiId(settings.upiId) && qrAmount > 0) {
      try {
        const upiUri = buildUpiPaymentUri({
          upiId: settings.upiId!,
          payeeName: settings.upiPayeeName || settings.name,
          amount: qrAmount,
          lockAmount: Boolean(settings.upiLockAmount),
        });
        const qrSvg = await generateUpiQrSvg(upiUri, 150);
        upiQrHtml = `
          <div class="divider"></div>
          <div class="center bold" style="font-size:11px; margin-bottom:4px;">Scan &amp; Pay Rs.${Math.round(qrAmount)} via UPI</div>
          <div class="center" style="width:140px; height:140px; margin:0 auto;">${qrSvg}</div>
          <div class="center sub" style="margin-top:3px;">${escapeHtml(settings.upiId!.trim())}</div>
        `;
      } catch {
        upiQrHtml = "";
      }
    }

    printThermalHtml(
      `
      <div class="center title">${escapeHtml(settings.name)}</div>
      <div class="center sub">${escapeHtml(settings.address)}</div>
      <div class="center sub">Ph: ${escapeHtml(settings.phone)}</div>
      <div class="center sub">GSTIN: ${escapeHtml(settings.gstin)}</div>
      ${fssaiHtml}
      <div class="divider"></div>
      <div class="sub">Bill: ${escapeHtml(billLabel)} | ${escapeHtml(printSourceTitle)}</div>
      <div class="sub">Date: ${escapeHtml(dateStr)}</div>
      <div class="sub">Cashier: ${escapeHtml(currentStaff?.name ?? "Cashier")}</div>
      <div class="divider"></div>
      ${itemsHtml}
      <div class="divider"></div>
      <div class="row"><span>Subtotal</span><span>Rs.${activeBillTotals.subtotal}</span></div>
      ${discountHtml}
      <div class="row"><span>CGST (${settings.gstPercent / 2}%)</span><span>Rs.${activeBillTotals.cgst.toFixed(2)}</span></div>
      <div class="row"><span>SGST (${settings.gstPercent / 2}%)</span><span>Rs.${activeBillTotals.sgst.toFixed(2)}</span></div>
      <div class="row total"><span>TOTAL</span><span>Rs.${activeBillTotals.total}</span></div>
      ${paidHtml}
      ${upiQrHtml}
      <div class="footer">Thank you! Visit again.</div>
      `,
      `Bill ${billLabel} - ${settings.name}`
    );
  }

  return (
    <AppShell requiredPerm="TAKE_ORDER">
      {/* Top Order Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="w-10 h-10 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 active:scale-[0.97] flex items-center justify-center text-zinc-700 dark:text-zinc-200 shadow-2xs transition-all"
            aria-label="Back to tables"
          >
            <ArrowLeftIcon size={18} />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">{orderTitle}</h1>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-200/80 dark:bg-white/15 text-zinc-700 dark:text-zinc-200 tabular-nums">
                Order #{order.orderNumber}
              </span>
              {orderBills.length > 0 && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 tabular-nums">
                  {orderBills.length} Split{orderBills.length > 1 ? "s" : ""} Paid (₹{paidSplitsTotal})
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
              {CHANNEL_LABEL[order.channel]} · Taken by {order.staffName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {order.channel === "DINE_IN" && order.status !== "PAID" && order.status !== "CANCELLED" && (
            <button
              type="button"
              onClick={() => setShowTransferModal(true)}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-100 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all"
            >
              <ArrowRightLeftIcon size={14} />
              <span>Transfer Table</span>
            </button>
          )}

          {toast && (
            <div
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg ${
                toast.kind === "error"
                  ? "bg-red-600 text-white"
                  : "bg-zinc-900 dark:bg-emerald-600 text-white"
              }`}
            >
              {toast.kind === "error" ? (
                <AlertTriangleIcon size={15} className="shrink-0" />
              ) : (
                <CheckIcon size={14} className="text-emerald-300 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          )}
        </div>
      </div>

      {/* Main 2-Column POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Menu Picker */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-3.5">
          {/* Search + Veg Toggle */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <SearchIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes..."
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 shadow-2xs focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600 transition-all"
              />
            </div>
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-2xs transition-all ${
                vegOnly
                  ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300"
                  : "bg-white dark:bg-[#181a20] border-zinc-200/90 dark:border-white/10 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-white/10"
              }`}
            >
              <VegBadge isVeg />
              <span>Veg Only</span>
            </button>
          </div>

          {/* Category Tabs */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar bg-white/80 dark:bg-[#181a20] p-1.5 rounded-2xl border border-zinc-200/80 dark:border-white/10 shadow-2xs">
            <button
              type="button"
              onClick={() => setSelectedCat("ALL")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                selectedCat === "ALL"
                  ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100/80 dark:hover:bg-white/5"
              }`}
            >
              All Items
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCat(c.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  selectedCat === c.id
                    ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100/80 dark:hover:bg-white/5"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Dish Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {filteredMenu.map((item) => {
              const inCart = order.items.find((i) => i.menuItemId === item.id);
              const missingIng = missingIngredientFor(item.id);
              const isOutOfStock = !item.available || Boolean(missingIng);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isOutOfStock || order.status === "PAID"}
                  onClick={() => addItemToOrder(order.id, item)}
                  className={`group text-left rounded-2xl border bg-white dark:bg-[#181a20] overflow-hidden pos-card-hover flex flex-col justify-between shadow-[0_1px_2px_rgba(24,24,27,0.04)] ${
                    isOutOfStock
                      ? "opacity-50 border-zinc-200 dark:border-white/10 cursor-not-allowed"
                      : inCart
                        ? "border-red-500 ring-2 ring-red-500/20 active:scale-[0.98]"
                        : "border-zinc-200/90 dark:border-white/10 hover:border-zinc-300 active:scale-[0.98]"
                  }`}
                >
                  <div className="relative w-full overflow-hidden">
                    <DishImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-28 w-full group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <span className="absolute top-2 right-2 bg-white/95 backdrop-blur-xs p-1 rounded-lg shadow-xs">
                      <VegBadge isVeg={item.isVeg} />
                    </span>
                    {inCart && (
                      <span className="absolute top-2 left-2 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-red-600 text-white shadow-sm tabular-nums">
                        {inCart.qty} in cart
                      </span>
                    )}
                    {isOutOfStock && (
                      <span className="absolute inset-0 bg-zinc-950/60 backdrop-blur-[1px] flex flex-col items-center justify-center px-2 text-center text-white">
                        <span className="text-xs font-extrabold">Out of Stock</span>
                        {missingIng && (
                          <span className="text-[10px] font-semibold text-amber-200 mt-0.5 line-clamp-1">
                            No {missingIng}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="p-3.5 flex flex-col justify-between flex-1">
                    <div className="font-bold text-sm text-zinc-900 dark:text-zinc-50 leading-snug line-clamp-2">{item.name}</div>
                    <div className="flex items-center justify-between mt-2.5">
                      <span className="font-extrabold text-[15px] text-zinc-900 dark:text-zinc-50 tabular-nums">₹{item.price}</span>
                      {!isOutOfStock && (
                        <span className="text-xs font-bold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-500/15 group-hover:bg-red-100 dark:group-hover:bg-red-500/25 px-2 py-0.5 rounded-lg flex items-center gap-0.5 transition-colors">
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
        <div className="lg:col-span-5 xl:col-span-4 pos-card rounded-3xl overflow-hidden lg:sticky lg:top-20">
          <div className="px-5 py-3.5 bg-zinc-900 text-white flex items-center justify-between">
            <div className="font-extrabold text-sm tracking-tight">Current Order</div>
            <div className="text-xs font-semibold text-zinc-300 bg-white/10 px-2.5 py-0.5 rounded-full tabular-nums">
              {order.items.reduce((s, i) => s + i.qty, 0)} items
            </div>
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-zinc-100 dark:divide-white/10 max-h-[380px] overflow-y-auto">
            {order.items.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-400 font-medium">
                Tap dishes on the left to add them to this order.
              </div>
            ) : (
              order.items.map((item) => {
                const pending = item.qty - item.kotSentQty;
                const billedQty = item.billedQty ?? 0;
                const cancellableSentQty = Math.max(0, item.kotSentQty - billedQty);
                const fullyBilled = item.qty <= billedQty && billedQty > 0;
                return (
                  <div key={item.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <VegBadge isVeg={item.isVeg} />
                          <span className="font-bold text-sm text-zinc-900 dark:text-zinc-50 truncate">{item.name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">₹{item.price} each</span>
                          {item.kotSentQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 font-bold tabular-nums">
                              KOT sent: {item.kotSentQty}
                            </span>
                          )}
                          {pending > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200/70 font-bold tabular-nums">
                              New: +{pending}
                            </span>
                          )}
                          {billedQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-200/70 font-bold tabular-nums">
                              Paid: {billedQty}/{item.qty}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center border border-zinc-200 dark:border-white/10 rounded-xl overflow-hidden bg-white dark:bg-[#181a20] shadow-2xs">
                          <button
                            type="button"
                            disabled={fullyBilled}
                            onClick={() => {
                              if (item.qty > item.kotSentQty) {
                                updateOrderItemQty(order.id, item.id, -1);
                              } else if (cancellableSentQty > 0) {
                                setCancelTargetItem(item);
                              }
                            }}
                            className={`w-7 h-7 flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                              !fullyBilled && item.qty <= item.kotSentQty && cancellableSentQty > 0
                                ? "bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-700 dark:text-red-300"
                                : "bg-zinc-50 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200"
                            }`}
                            title={
                              fullyBilled
                                ? "Already billed — void the settled bill in Reports to reverse"
                                : item.qty <= item.kotSentQty && cancellableSentQty > 0
                                  ? "Requires Manager PIN to cancel sent KOT item"
                                  : "Decrease quantity"
                            }
                            aria-label="Decrease quantity"
                          >
                            <MinusIcon size={13} />
                          </button>
                          <span className="w-7 text-center text-xs font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(order.id, item.id, 1)}
                            className="w-7 h-7 flex items-center justify-center bg-zinc-50 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 transition-colors"
                            aria-label="Increase quantity"
                          >
                            <PlusIcon size={13} />
                          </button>
                        </div>
                        <div className="w-14 text-right font-extrabold text-sm text-zinc-900 dark:text-zinc-50 tabular-nums">
                          ₹{item.price * item.qty}
                        </div>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.note ?? ""}
                      onChange={(e) => updateOrderItemNote(order.id, item.id, e.target.value)}
                      placeholder="Kitchen note (e.g. less spicy, no onion)"
                      className="w-full px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 text-xs text-zinc-700 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-red-500 transition-colors"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Totals Summary */}
          <div className="border-t border-zinc-200/80 dark:border-white/10 p-4 bg-zinc-50/90 dark:bg-[#14161b] space-y-1.5 text-xs">
            <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
              <span>Subtotal</span>
              <span className="font-semibold tabular-nums">₹{totals.subtotal}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                <span>Discount ({order.discountPercent}%)</span>
                <span className="font-semibold tabular-nums">-₹{totals.discountAmount}</span>
              </div>
            )}
            <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
              <span>CGST ({settings.gstPercent / 2}%) + SGST ({settings.gstPercent / 2}%)</span>
              <span className="font-semibold tabular-nums">₹{(totals.cgst + totals.sgst).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-base font-extrabold text-zinc-900 dark:text-zinc-50 pt-2 border-t border-zinc-200/80 dark:border-white/10">
              <span>{orderBills.length > 0 ? "Balance Due" : "Grand Total"}</span>
              <span className="tabular-nums">₹{totals.total}</span>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 gap-2 pt-3">
              <button
                type="button"
                disabled={pendingKotCount === 0}
                onClick={handleSendKot}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xs transition-all"
              >
                <SendIcon size={16} />
                <span>
                  {pendingKotCount > 0 ? `Send KOT to Kitchen (${pendingKotCount} new)` : "All Items Sent to KOT"}
                </span>
              </button>

              {canBill && (
                <div className={unbilledTotalQty > 1 ? "grid grid-cols-1 sm:grid-cols-5 gap-2" : ""}>
                  <button
                    type="button"
                    disabled={unbilledItems.length === 0}
                    onClick={() => openBilling(false)}
                    className={`${unbilledTotalQty > 1 ? "sm:col-span-3" : "w-full"} py-3 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.99] disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xs transition-all tabular-nums`}
                  >
                    <ReceiptIcon size={16} />
                    <span>{orderBills.length > 0 ? `Bill Balance (₹${totals.total})` : `Bill & Pay (₹${totals.total})`}</span>
                  </button>
                  {unbilledTotalQty > 1 && (
                    <button
                      type="button"
                      onClick={() => openBilling(true)}
                      className="sm:col-span-2 py-3 px-3 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-300 dark:border-white/15 hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-[0.99] text-zinc-900 dark:text-zinc-50 font-bold text-sm flex items-center justify-center gap-1.5 shadow-2xs transition-all"
                    >
                      <span>Split Bill</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bill & Payment Modal */}
      {showBillModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden">
            <div className="px-6 py-4 bg-zinc-900 text-white flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">
                  {settledBill ? `Bill #${settledBill.billNumber} Paid` : `Bill — ${orderTitle}`}
                </h2>
                <p className="text-xs text-zinc-300">{settings.name}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowBillModal(false);
                  if (settledBill && settledOrderClosed) router.push("/tables");
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              {/* Full Bill vs Split by Items Mode Toggle (only before payment) */}
              {!settledBill && unbilledTotalQty > 1 && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setIsItemSplitMode(false);
                      setIsSplitMode(false);
                      setSplitAmounts({ UPI: "", CASH: "", CARD: "" });
                    }}
                    className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                      !isItemSplitMode
                        ? "bg-white dark:bg-[#181a20] text-zinc-900 dark:text-zinc-50 shadow-xs"
                        : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                    }`}
                  >
                    {orderBills.length > 0 ? "Remaining Full Bill" : "Full Bill"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsItemSplitMode(true);
                      setIsSplitMode(false);
                      setSplitAmounts({ UPI: "", CASH: "", CARD: "" });
                    }}
                    className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                      isItemSplitMode
                        ? "bg-white dark:bg-[#181a20] text-zinc-900 dark:text-zinc-50 shadow-xs"
                        : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                    }`}
                  >
                    Split by Items (Guest {orderBills.length + 1})
                  </button>
                </div>
              )}

              {/* Itemized List / Split Picker */}
              {!settledBill && isItemSplitMode ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-zinc-600 dark:text-zinc-400">
                      Select dishes for Guest {orderBills.length + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, number> = {};
                          for (const item of unbilledItems) all[item.id] = item.qty;
                          setSelectedSplitQty(all);
                        }}
                        className="font-bold text-red-600 dark:text-red-400 hover:underline"
                      >
                        Select All
                      </button>
                      <span className="text-zinc-300 dark:text-zinc-600">·</span>
                      <button
                        type="button"
                        onClick={() => setSelectedSplitQty({})}
                        className="font-bold text-zinc-500 dark:text-zinc-400 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-zinc-100 dark:divide-white/10 rounded-2xl border border-zinc-200/80 dark:border-white/10 px-3 bg-zinc-50/50 dark:bg-white/[0.02]">
                    {unbilledItems.map((item) => {
                      const picked = Math.min(item.qty, Math.max(0, selectedSplitQty[item.id] ?? 0));
                      return (
                        <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                          <div className="min-w-0">
                            <div className="font-bold text-zinc-900 dark:text-zinc-50 truncate">{item.name}</div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                              ₹{item.price} · {item.qty} unbilled
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center border border-zinc-200 dark:border-white/15 rounded-xl overflow-hidden bg-white dark:bg-[#181a20]">
                              <button
                                type="button"
                                disabled={picked <= 0}
                                onClick={() =>
                                  setSelectedSplitQty((prev) => ({
                                    ...prev,
                                    [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                                  }))
                                }
                                className="w-8 h-8 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                aria-label={`Remove ${item.name} from split bill`}
                              >
                                <MinusIcon size={13} />
                              </button>
                              <span className="w-8 text-center text-xs font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                                {picked}/{item.qty}
                              </span>
                              <button
                                type="button"
                                disabled={picked >= item.qty}
                                onClick={() =>
                                  setSelectedSplitQty((prev) => ({
                                    ...prev,
                                    [item.id]: Math.min(item.qty, (prev[item.id] ?? 0) + 1),
                                  }))
                                }
                                className="w-8 h-8 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                aria-label={`Add ${item.name} to split bill`}
                              >
                                <PlusIcon size={13} />
                              </button>
                            </div>
                            <span className="w-14 text-right font-bold text-zinc-900 dark:text-zinc-50 tabular-nums">
                              ₹{item.price * picked}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto divide-y divide-zinc-100 dark:divide-white/10 text-sm">
                  {activeBillItems.map((item) => (
                    <div key={item.id} className="py-1.5 flex justify-between">
                      <span className="text-zinc-700 dark:text-zinc-200">
                        {item.name} × {item.qty}
                      </span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums">₹{item.price * item.qty}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Discount Input (only before payment) */}
              {!settledBill && (
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-white/10">
                  <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Discount (%)</label>
                  <div className="flex gap-1.5">
                    {[0, 5, 10, 15].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setOrderDiscount(order.id, pct)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors tabular-nums ${
                          order.discountPercent === pct
                            ? "bg-zinc-900 text-white"
                            : "bg-zinc-100 dark:bg-white/10 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-white/15"
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tax & Total */}
              <div className="bg-zinc-50 dark:bg-white/5 rounded-2xl p-4 space-y-1 text-xs border border-zinc-200/80 dark:border-white/10">
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Subtotal</span>
                  <span className="tabular-nums">₹{activeBillTotals.subtotal}</span>
                </div>
                {activeBillTotals.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                    <span>Discount ({settledBill?.discountPercent ?? order.discountPercent}%)</span>
                    <span className="tabular-nums">-₹{activeBillTotals.discountAmount}</span>
                  </div>
                )}
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>CGST ({settings.gstPercent / 2}%)</span>
                  <span className="tabular-nums">₹{activeBillTotals.cgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>SGST ({settings.gstPercent / 2}%)</span>
                  <span className="tabular-nums">₹{activeBillTotals.sgst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-lg font-extrabold text-zinc-900 dark:text-zinc-50 pt-2 border-t border-zinc-200 dark:border-white/10">
                  <span>Total Payable</span>
                  <span className="tabular-nums">₹{activeBillTotals.total}</span>
                </div>
              </div>

              {/* Payment Method */}
              {!settledBill ? (
                <>
                  <div>
                    <div className="text-xs font-bold text-zinc-600 dark:text-zinc-400 mb-2">Payment Method</div>
                    <div className="grid grid-cols-4 gap-2">
                      {(["UPI", "CASH", "CARD"] as PaymentMethod[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setIsSplitMode(false);
                            setPaymentMethod(m);
                          }}
                          className={`py-2.5 rounded-xl border-2 text-xs sm:text-sm font-extrabold transition-all ${
                            !isSplitMode && paymentMethod === m
                              ? "border-red-600 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300"
                              : "border-zinc-200 dark:border-white/10 bg-white dark:bg-[#181a20] text-zinc-700 dark:text-zinc-200 hover:border-zinc-300"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setIsSplitMode(true);
                          if (!splitAmounts.UPI && !splitAmounts.CASH && !splitAmounts.CARD) {
                            const half = Math.floor(activeBillTotals.total / 2);
                            setSplitAmounts({
                              CASH: String(half),
                              UPI: String(activeBillTotals.total - half),
                              CARD: "",
                            });
                          }
                        }}
                        className={`py-2.5 rounded-xl border-2 text-xs sm:text-sm font-extrabold transition-all ${
                          isSplitMode
                            ? "border-red-600 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300"
                            : "border-zinc-200 dark:border-white/10 bg-white dark:bg-[#181a20] text-zinc-700 dark:text-zinc-200 hover:border-zinc-300"
                        }`}
                      >
                        SPLIT
                      </button>
                    </div>

                    {isSplitMode && (
                      <div className="mt-3 p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2">
                          {(["CASH", "UPI", "CARD"] as PaymentMethod[]).map((m) => (
                            <div key={m}>
                              <label className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400 mb-1">
                                {m} (₹)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={splitAmounts[m]}
                                onChange={(e) =>
                                  setSplitAmounts((prev) => ({ ...prev, [m]: e.target.value }))
                                }
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 text-sm font-bold text-zinc-900 dark:text-zinc-50 tabular-nums focus:outline-none focus:border-red-500"
                              />
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-zinc-500 dark:text-zinc-400">
                            Entered: ₹{splitSum} / ₹{activeBillTotals.total}
                          </span>
                          <span
                            className={
                              splitRemaining === 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-red-600 dark:text-red-400"
                            }
                          >
                            {splitRemaining === 0
                              ? "Balanced"
                              : splitRemaining > 0
                                ? `₹${splitRemaining} left`
                                : `₹${Math.abs(splitRemaining)} over`}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Dynamic Exact-Amount UPI QR Code */}
                    {(() => {
                      const upiAmount = isSplitMode ? splitParsed.UPI : paymentMethod === "UPI" ? activeBillTotals.total : 0;
                      if (upiAmount <= 0) return null;
                      if (isValidUpiId(settings.upiId)) {
                        return (
                          <div className="mt-3">
                            <UpiQrCard
                              compact
                              upiId={settings.upiId!}
                              payeeName={settings.upiPayeeName || settings.name}
                              amount={upiAmount}
                              lockAmount={Boolean(settings.upiLockAmount)}
                              note={`Order #${order.orderNumber} - ${orderTitle}`}
                              subtitle={isSplitMode ? "Split UPI portion" : undefined}
                            />
                          </div>
                        );
                      }
                      return (
                        <div className="mt-3 p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-dashed border-zinc-300 dark:border-white/15 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                            <QrCodeIcon size={15} className="shrink-0 text-zinc-400" />
                            <span>Add your UPI ID in Bill Settings to auto-show a scannable QR.</span>
                          </div>
                          {currentStaff && can(currentStaff.role, "MANAGE_STAFF") && (
                            <Link
                              href="/admin/staff?tab=settings"
                              className="shrink-0 font-bold text-red-600 dark:text-red-400 hover:underline"
                            >
                              Set up
                            </Link>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={activeBillItems.length === 0}
                      onClick={handlePrintBill}
                      className="px-4 py-3 rounded-xl bg-zinc-100 dark:bg-white/10 hover:bg-zinc-200 dark:hover:bg-white/15 disabled:opacity-40 text-zinc-800 dark:text-zinc-100 font-bold text-sm flex items-center gap-1.5 transition-colors"
                    >
                      <PrinterIcon size={16} />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeBillItems.length === 0 || (isSplitMode && splitRemaining !== 0)}
                      onClick={handleSettle}
                      className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 active:scale-[0.99] text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-xs transition-all"
                    >
                      <CheckIcon size={16} />
                      <span>
                        {isItemSplitMode
                          ? `Pay Split ₹${activeBillTotals.total} (${isSplitMode ? "Split" : paymentMethod})`
                          : `Mark Paid (${isSplitMode ? "Split" : paymentMethod})`}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
                    <CheckIcon size={16} />
                    <span>
                      Paid ₹{settledBill.total} via{" "}
                      {settledBill.paymentSplit
                        ? Object.entries(settledBill.paymentSplit)
                            .map(([m, amt]) => `${m} ₹${amt}`)
                            .join(" + ")
                        : settledBill.paymentMethod}
                      .{" "}
                      {settledOrderClosed
                        ? "Table is now available."
                        : `Remaining items stay open on ${orderTitle}.`}
                    </span>
                  </div>

                  {/* Free 1-Tap WhatsApp Digital Receipt */}
                  <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 space-y-2">
                    <label className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                      Send Free WhatsApp Receipt (Optional)
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">
                          +91
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={13}
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="Customer mobile number"
                          className="w-full pl-10 pr-3 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200 dark:border-white/10 text-sm font-semibold text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-600 tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={customerPhone.replace(/\D/g, "").length < 10}
                        onClick={() => {
                          const url = buildWhatsAppBillUrl(customerPhone, settledBill, settings);
                          if (url) window.open(url, "_blank", "noopener,noreferrer");
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
                      >
                        <MessageCircleIcon size={15} />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handlePrintBill}
                      className="flex-1 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <PrinterIcon size={16} />
                      <span>Print 80mm Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (settledOrderClosed) {
                          router.push("/tables");
                        } else {
                          setSettledBill(null);
                          setSelectedSplitQty({});
                          setIsSplitMode(false);
                          setSplitAmounts({ UPI: "", CASH: "", CARD: "" });
                          setShowBillModal(false);
                        }
                      }}
                      className="px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm transition-colors"
                    >
                      {settledOrderClosed ? "Done" : "Back to Order"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Transfer Table Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden">
            <div className="px-6 py-4 bg-zinc-900 text-white flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">Transfer {orderTitle}</h2>
                <p className="text-xs text-zinc-300">Pick an available table to move Order #{order.orderNumber} &amp; active KOTs</p>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="p-5 max-h-[65vh] overflow-y-auto space-y-4">
              {zones.map((zone) => {
                const avail = tables
                  .filter((t) => t.zoneId === zone.id && t.status === "AVAILABLE")
                  .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
                if (avail.length === 0) return null;
                return (
                  <div key={zone.id}>
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zone.color }} />
                      <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        {zone.name}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {avail.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleTransferTo(t.id)}
                          className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-left transition-colors"
                        >
                          <div className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50">{t.name}</div>
                          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {t.seats} seats
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {tables.filter((t) => t.status === "AVAILABLE").length === 0 && (
                <div className="text-center py-8 text-sm text-zinc-500">
                  No available tables to transfer to right now.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manager PIN Approval Modal for Cancelling Already-Sent KOT Item */}
      {cancelTargetItem && (
        <ManagerAuthModal
          title="Cancel Sent KOT Item"
          subtitle={`${orderTitle} · Order #${order.orderNumber}`}
          impactLabel={`Cancel 1× ${cancelTargetItem.name} (₹${cancelTargetItem.price}) already sent to kitchen`}
          maxQty={Math.max(1, cancelTargetItem.kotSentQty - (cancelTargetItem.billedQty ?? 0))}
          itemName={cancelTargetItem.name}
          unitPrice={cancelTargetItem.price}
          quickReasons={[
            "Customer changed mind",
            "Wrong item punched",
            "Kitchen out of stock",
            "Long wait time",
          ]}
          confirmLabel="Approve & Cancel Item"
          onConfirm={(reason, pin, qty) => {
            const res = cancelKotItem(order.id, cancelTargetItem.id, reason, pin, qty);
            if (res.ok) {
              flash(
                `Cancelled ${res.cancelledQty ?? qty}× ${cancelTargetItem.name} (approved by ${res.approvedBy})`,
                "ok"
              );
            }
            return res;
          }}
          onClose={() => setCancelTargetItem(null)}
        />
      )}
    </AppShell>
  );
}
