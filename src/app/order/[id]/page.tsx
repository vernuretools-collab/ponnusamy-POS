"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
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
import { ModifierModal } from "@/components/ModifierModal";
import { UpiQrCard } from "@/components/UpiQrCard";
import {
  calcEffectiveRecipeLines,
  formatModifierSummary,
  hasModifiers,
  sortModifiersForDisplay,
} from "@/lib/modifiers";
import { can } from "@/lib/permissions";
import { escapeHtml, printThermalHtml } from "@/lib/print";
import { calcItemsTotals, calcTotals, getUnbilledItems, useStore } from "@/lib/store";
import type { Bill, MenuItem, OrderChannel, OrderItem, PaymentMethod } from "@/lib/types";
import { buildUpiPaymentUri, generateUpiQrSvg, isValidUpiId } from "@/lib/upi";
import { OVERLAY_CLASS, useEscapeKey } from "@/lib/useEscapeKey";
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
        <div className="min-h-screen flex items-center justify-center bg-[#f6f5f1] dark:bg-[#0f1115] text-zinc-500 dark:text-zinc-400 font-medium">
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
    kots,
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
    mergeTables,
    splitOrderToTable,
    settleOrder,
    settlePartialOrder,
    cancelEmptyOrder,
    cancelUnsentOrder,
    cancelKotItem,
  } = useStore();

  const [selectedCat, setSelectedCat] = useState("ALL");
  const [search, setSearch] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "error" } | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [mergeModalTab, setMergeModalTab] = useState<"MERGE" | "UNMERGE">("MERGE");
  const [selectedMergeOrderIds, setSelectedMergeOrderIds] = useState<string[]>([]);
  const [unmergeTargetTableId, setUnmergeTargetTableId] = useState<string | null>(null);
  const [unmergeQtyByItemId, setUnmergeQtyByItemId] = useState<Record<string, number>>({});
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

  useEscapeKey(showMobileCart, () => setShowMobileCart(false));
  useEscapeKey(showTransferModal, () => setShowTransferModal(false));
  useEscapeKey(showMergeModal, () => {
    setShowMergeModal(false);
    setSelectedMergeOrderIds([]);
    setUnmergeTargetTableId(null);
    setUnmergeQtyByItemId({});
  });
  useEscapeKey(showBillModal, () => {
    setShowBillModal(false);
    if (settledBill && settledOrderClosed) router.push("/tables");
  });
  const [isItemSplitMode, setIsItemSplitMode] = useState(false);
  const [selectedSplitQty, setSelectedSplitQty] = useState<Record<string, number>>({});
  const [customerPhone, setCustomerPhone] = useState("");
  const [cancelTargetItem, setCancelTargetItem] = useState<OrderItem | null>(null);
  const [modifierTargetItem, setModifierTargetItem] = useState<MenuItem | null>(null);
  const [isSettling, setIsSettling] = useState(false);
  const [isSendingKot, setIsSendingKot] = useState(false);
  const settlingRef = useRef(false);
  const sendingKotRef = useRef(false);

  const order = orders.find((o) => o.id === params.id);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.kind === "error" ? 5000 : 3000);
    return () => clearTimeout(id);
  }, [toast]);

  function flash(text: string, kind: "ok" | "error" = "ok") {
    setToast({ text, kind });
  }

  if (!order) {
    return (
      <AppShell requiredPerm="TAKE_ORDER">
        <div className="max-w-md mx-auto mt-12 bg-white dark:bg-[#181a20] rounded-2xl p-6 border border-zinc-200/80 dark:border-white/10 text-center">
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">Order not found</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">This order may have been closed or cancelled.</p>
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
  const pendingKotCount = order.items.reduce(
    (sum, i) => sum + Math.max(0, i.qty - Math.max(i.kotSentQty, i.billedQty ?? 0)),
    0
  );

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

  // Track ingredients already claimed by unsent items in this order (with chef portion scaling & add-on recipes)
  const pendingUsage: Record<string, number> = {};
  for (const oi of order.items) {
    const delta = Math.max(0, oi.qty - Math.max(oi.kotSentQty, oi.billedQty ?? 0));
    if (delta <= 0) continue;
    const effective = calcEffectiveRecipeLines(recipes[oi.menuItemId] ?? [], oi.modifiers);
    for (const line of effective) {
      pendingUsage[line.inventoryItemId] =
        (pendingUsage[line.inventoryItemId] ?? 0) + line.qtyPerDish * delta;
    }
  }

  function missingIngredientFor(menuItemId: string): string | null {
    const recipe = recipes[menuItemId] ?? [];
    if (recipe.length === 0) return null;
    // Allow ordering if the smallest available PORTION modifier (e.g. Half 0.6x) fits remaining stock
    const menuItem = menu.find((m) => m.id === menuItemId);
    const portionGroup = menuItem?.modifierGroups?.find((g) => g.kind === "PORTION" && g.options.length > 0);
    const minMultiplier = portionGroup
      ? Math.min(...portionGroup.options.map((o) => (o.recipeMultiplier && o.recipeMultiplier > 0 ? o.recipeMultiplier : 1)))
      : 1;
    for (const line of recipe) {
      const inv = inventory.find((x) => x.id === line.inventoryItemId);
      if (!inv) continue;
      const alreadyClaimed = pendingUsage[inv.id] ?? 0;
      const remaining = inv.currentStock - alreadyClaimed;
      const minNeeded = Number((line.qtyPerDish * minMultiplier).toFixed(4));
      if (remaining + 1e-9 < minNeeded) {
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
    if (!order || sendingKotRef.current) return;
    sendingKotRef.current = true;
    setIsSendingKot(true);
    try {
      const res = sendKot(order.id);
      if (res.ok && res.ticket) {
        const kotNums = (res.tickets ?? [res.ticket]).map((t) => `#${t.kotNumber}`).join(", ");
        flash(`KOT ${kotNums} sent to kitchen`, "ok");
      } else {
        flash(res.error ?? "Nothing new to send", "error");
      }
    } finally {
      setTimeout(() => {
        sendingKotRef.current = false;
        setIsSendingKot(false);
      }, 450);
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

  const mergeableOrders = orders.filter(
    (o) => o.id !== order.id && o.channel === "DINE_IN" && (o.status === "OPEN" || o.status === "BILLED")
  );
  const selectedMergeOrders = mergeableOrders.filter((o) => selectedMergeOrderIds.includes(o.id));
  const selectedMergeItemCount = selectedMergeOrders.reduce(
    (sum, o) => sum + o.items.reduce((s, i) => s + i.qty, 0),
    0
  );
  const selectedMergeTotal = selectedMergeOrders.reduce(
    (sum, o) => sum + calcTotals(o, settings.gstPercent).total,
    0
  );

  function toggleMergeOrder(id: string) {
    setSelectedMergeOrderIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handleConfirmMerge() {
    if (!order || selectedMergeOrders.length === 0) return;
    const res = mergeTables(
      order.id,
      selectedMergeOrders.map((o) => o.id)
    );
    setShowMergeModal(false);
    setSelectedMergeOrderIds([]);
    if (res.ok) {
      const names = (res.mergedTableNames ?? []).map((n) => `Table ${n}`).join(", ");
      flash(
        `Merged ${names} (${res.mergedItemCount ?? 0} items) into ${orderTitle}`,
        "ok"
      );
    } else {
      flash(res.error ?? "Could not merge tables", "error");
    }
  }

  const availableTables = tables.filter((t) => t.status === "AVAILABLE");
  const selectedUnmergeTable = availableTables.find((t) => t.id === unmergeTargetTableId) ?? null;
  const unmergePickedCount = unbilledItems.reduce(
    (sum, item) => sum + Math.min(item.qty, Math.max(0, unmergeQtyByItemId[item.id] ?? 0)),
    0
  );
  const totalOrderItemQty = order.items.reduce((sum, i) => sum + i.qty, 0);
  const unmergeMovesEverything = unmergePickedCount > 0 && unmergePickedCount >= totalOrderItemQty;

  function handleConfirmUnmerge() {
    if (!order || !selectedUnmergeTable) return;
    const res = splitOrderToTable(order.id, selectedUnmergeTable.id, unmergeQtyByItemId);
    if (res.ok) {
      setShowMergeModal(false);
      setUnmergeTargetTableId(null);
      setUnmergeQtyByItemId({});
      flash(
        `Unmerged ${res.movedItemCount ?? 0} item(s) to Table ${res.tableName} (no duplicate KOT sent)`,
        "ok"
      );
    } else {
      flash(res.error ?? "Could not unmerge items", "error");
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
    if (!order || settlingRef.current) return;
    if (activeBillItems.length === 0) {
      flash("Select at least one item to bill", "error");
      return;
    }
    if (isSplitMode && splitRemaining !== 0) {
      flash(`Split total (₹${splitSum}) must equal ₹${activeBillTotals.total}`, "error");
      return;
    }

    settlingRef.current = true;
    setIsSettling(true);
    try {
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
    } finally {
      setTimeout(() => {
        settlingRef.current = false;
        setIsSettling(false);
      }, 500);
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
      .map((item) => {
        const modText = formatModifierSummary(item.modifiers);
        const modHtml = modText ? `<div class="note" style="font-size:10px;">${escapeHtml(modText)}</div>` : "";
        return `<div class="row"><span>${escapeHtml(item.name)} x${item.qty}</span><span>${item.price * item.qty}</span></div>${modHtml}`;
      })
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

    const printableTaxable = Math.max(0, activeBillTotals.subtotal - activeBillTotals.discountAmount);
    const printableCgstPct =
      settledBill && printableTaxable > 0
        ? Number(((activeBillTotals.cgst / printableTaxable) * 100).toFixed(2))
        : settings.gstPercent / 2;
    const printableSgstPct =
      settledBill && printableTaxable > 0
        ? Number(((activeBillTotals.sgst / printableTaxable) * 100).toFixed(2))
        : settings.gstPercent / 2;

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
      <div class="sub">Cashier: ${escapeHtml(settledBill?.staffName ?? currentStaff?.name ?? "Cashier")}</div>
      <div class="divider"></div>
      ${itemsHtml}
      <div class="divider"></div>
      <div class="row"><span>Subtotal</span><span>Rs.${activeBillTotals.subtotal}</span></div>
      ${discountHtml}
      <div class="row"><span>CGST (${printableCgstPct}%)</span><span>Rs.${activeBillTotals.cgst.toFixed(2)}</span></div>
      <div class="row"><span>SGST (${printableSgstPct}%)</span><span>Rs.${activeBillTotals.sgst.toFixed(2)}</span></div>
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

        <div className="flex flex-wrap items-center gap-2">
          {order.status !== "PAID" &&
            order.status !== "CANCELLED" &&
            order.items.length > 0 &&
            order.items.every((i) => i.kotSentQty === 0) &&
            orderBills.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  const res = cancelUnsentOrder(order.id);
                  if (res.ok) {
                    router.push("/tables");
                  } else {
                    flash(res.error ?? "Could not cancel order", "error");
                  }
                }}
                className="px-3.5 py-2 min-h-10 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 hover:bg-red-100 dark:hover:bg-red-500/25 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all"
              >
                <CloseIcon size={14} />
                <span>Cancel Order</span>
              </button>
            )}

          {order.channel === "DINE_IN" && order.status !== "PAID" && order.status !== "CANCELLED" && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMergeModalTab("MERGE");
                  setSelectedMergeOrderIds([]);
                  setUnmergeTargetTableId(null);
                  setUnmergeQtyByItemId({});
                  setShowMergeModal(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-100 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all"
              >
                <PlusIcon size={14} />
                <span>Merge / Unmerge</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTransferModal(true)}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#181a20] border border-zinc-200/90 dark:border-white/10 hover:bg-zinc-50 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-100 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all"
              >
                <ArrowRightLeftIcon size={14} />
                <span>Transfer Table</span>
              </button>
            </>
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
              const inCartQty = order.items
                .filter((i) => i.menuItemId === item.id)
                .reduce((sum, i) => sum + i.qty, 0);
              const customizable = hasModifiers(item);
              const missingIng = missingIngredientFor(item.id);
              const isOutOfStock = !item.available || Boolean(missingIng);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isOutOfStock || order.status === "PAID"}
                  onClick={() => {
                    if (customizable) {
                      setModifierTargetItem(item);
                    } else {
                      addItemToOrder(order.id, item);
                    }
                  }}
                  className={`group text-left rounded-2xl border bg-white dark:bg-[#181a20] overflow-hidden pos-card-hover flex flex-col justify-between shadow-[0_1px_2px_rgba(24,24,27,0.04)] ${
                    isOutOfStock
                      ? "opacity-50 border-zinc-200 dark:border-white/10 cursor-not-allowed"
                      : inCartQty > 0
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
                    {inCartQty > 0 && (
                      <span className="absolute top-2 left-2 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-red-600 text-white shadow-sm tabular-nums">
                        {inCartQty} in cart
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
                          <PlusIcon size={13} /> {customizable ? "Options" : "Add"}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Order Cart & Actions (desktop column / mobile bottom sheet) */}
        <div
          role={showMobileCart ? "dialog" : undefined}
          aria-modal={showMobileCart ? true : undefined}
          aria-label={showMobileCart ? "Current order cart" : undefined}
          className={`lg:col-span-5 xl:col-span-4 pos-card overflow-hidden lg:sticky lg:top-20 lg:rounded-3xl ${
            showMobileCart
              ? "fixed inset-x-0 bottom-0 z-50 rounded-t-3xl max-h-[88vh] overflow-y-auto pos-modal-in lg:static lg:inset-auto lg:z-auto lg:max-h-none lg:overflow-hidden lg:block"
              : "hidden lg:block rounded-3xl"
          }`}
        >
          <div className="px-5 py-3.5 bg-zinc-900 dark:bg-[#0f1115] dark:border-b dark:border-white/10 text-white flex items-center justify-between gap-2">
            <div className="font-extrabold text-sm tracking-tight">Current Order</div>
            <div className="flex items-center gap-2">
              <div className="text-xs font-semibold text-zinc-300 bg-white/10 px-2.5 py-0.5 rounded-full tabular-nums">
                {order.items.reduce((s, i) => s + i.qty, 0)} items
              </div>
              <button
                type="button"
                onClick={() => setShowMobileCart(false)}
                aria-label="Close cart"
                className="lg:hidden w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <CloseIcon size={16} />
              </button>
            </div>
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-zinc-100 dark:divide-white/10 max-h-[380px] overflow-y-auto">
            {order.items.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-400 font-medium">
                <span className="hidden lg:inline">Tap dishes on the left to add them to this order.</span>
                <span className="lg:hidden">Tap dishes to add them to this order.</span>
              </div>
            ) : (
              order.items.map((item) => {
                const billedQty = item.billedQty ?? 0;
                const pending = Math.max(0, item.qty - Math.max(item.kotSentQty, billedQty));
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
                        {item.modifiers && item.modifiers.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {sortModifiersForDisplay(item.modifiers).map((m) => (
                              <span
                                key={`${m.groupId}:${m.optionId}`}
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                  m.kind === "PORTION"
                                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                                    : m.kind === "PREP"
                                      ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 border border-amber-200/70 dark:border-amber-500/30"
                                      : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300 border border-red-200/70 dark:border-red-500/30"
                                }`}
                              >
                                {m.kind === "ADDON" || m.priceDelta > 0 ? `+${m.optionName}` : m.optionName}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">₹{item.price} each</span>
                          {item.kotSentQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-500/30 font-bold tabular-nums">
                              KOT sent: {item.kotSentQty}
                            </span>
                          )}
                          {pending > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-500/30 font-bold tabular-nums">
                              New: +{pending}
                            </span>
                          )}
                          {billedQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-500/30 font-bold tabular-nums">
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
                            className={`w-11 h-11 flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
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
                            <MinusIcon size={16} />
                          </button>
                          <span className="w-8 text-center text-sm font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(order.id, item.id, 1)}
                            className="w-11 h-11 flex items-center justify-center bg-zinc-50 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/15 text-zinc-700 dark:text-zinc-200 transition-colors"
                            aria-label="Increase quantity"
                          >
                            <PlusIcon size={16} />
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
                      className="w-full px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 text-xs text-zinc-700 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:bg-white dark:focus:bg-white/10 focus:border-red-500 transition-colors"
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
                disabled={pendingKotCount === 0 || isSendingKot}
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

      {/* Mobile: spacer so the sticky cart bar never hides the last dishes */}
      <div className="h-20 lg:hidden" aria-hidden />

      {/* Mobile: bottom-sheet backdrop */}
      {showMobileCart && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-zinc-950/60 backdrop-blur-sm pos-backdrop-in"
          onClick={() => setShowMobileCart(false)}
          aria-hidden
        />
      )}

      {/* Mobile: sticky cart bar (above Android bottom nav) */}
      {!showMobileCart && (
        <div className="lg:hidden fixed inset-x-0 bottom-[68px] md:bottom-0 z-20 px-3 pb-2 md:pb-3">
          <div className="max-w-3xl mx-auto flex items-center gap-2 p-2 rounded-2xl bg-white/95 dark:bg-[#181a20]/95 backdrop-blur-md border border-zinc-200/90 dark:border-white/10 shadow-[0_8px_30px_rgba(24,24,27,0.18)]">
            <button
              type="button"
              onClick={() => setShowMobileCart(true)}
              className="flex-1 min-w-0 min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
              aria-label="View cart"
            >
              <span className="relative shrink-0 w-9 h-9 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center">
                <ReceiptIcon size={16} />
                {pendingKotCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-black flex items-center justify-center tabular-nums">
                    {pendingKotCount}
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {order.items.reduce((s, i) => s + i.qty, 0)} items · View Cart
                </span>
                <span className="block text-base font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums leading-tight">
                  ₹{totals.total}
                </span>
              </span>
            </button>
            <button
              type="button"
              disabled={pendingKotCount === 0 || isSendingKot}
              onClick={handleSendKot}
              className="min-h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-[0.98] disabled:opacity-40 text-white text-sm font-bold flex items-center gap-1.5 shrink-0 shadow-xs transition-all tabular-nums"
            >
              <SendIcon size={15} />
              <span>{pendingKotCount > 0 ? `Send KOT (${pendingKotCount})` : "KOT Sent"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Bill & Payment Modal */}
      {showBillModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={settledBill ? `Bill #${settledBill.billNumber} Paid` : `Bill — ${orderTitle}`}
          onClick={() => {
            setShowBillModal(false);
            if (settledBill && settledOrderClosed) router.push("/tables");
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
          >
            <div className="px-6 py-4 bg-zinc-900 dark:bg-[#0f1115] dark:border-b dark:border-white/10 text-white flex items-center justify-between shrink-0">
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
              {/* Direct-settlement notice when order has items not yet sent to Kitchen */}
              {!settledBill && pendingKotCount > 0 && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/90 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangleIcon size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    {pendingKotCount} item{pendingKotCount > 1 ? "s" : ""} not sent to Kitchen — settling will close the bill directly without firing a KOT.
                  </span>
                </div>
              )}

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
                            {item.modifiers && item.modifiers.length > 0 && (
                              <div className="text-[11px] font-semibold text-red-700 dark:text-red-300 truncate">
                                {formatModifierSummary(item.modifiers)}
                              </div>
                            )}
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
                                className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                aria-label={`Remove ${item.name} from split bill`}
                              >
                                <MinusIcon size={14} />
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
                                className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                aria-label={`Add ${item.name} to split bill`}
                              >
                                <PlusIcon size={14} />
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
                    <div key={item.id} className="py-1.5 flex justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-zinc-700 dark:text-zinc-200 truncate">
                          {item.name} × {item.qty}
                        </div>
                        {item.modifiers && item.modifiers.length > 0 && (
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {formatModifierSummary(item.modifiers)}
                          </div>
                        )}
                      </div>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums shrink-0">₹{item.price * item.qty}</span>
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
                        className={`min-h-10 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors tabular-nums ${
                          order.discountPercent === pct
                            ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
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
                      disabled={activeBillItems.length === 0 || (isSplitMode && splitRemaining !== 0) || isSettling}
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
                      className="flex-1 py-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white text-white dark:text-zinc-900 font-bold text-sm flex items-center justify-center gap-1.5 transition-colors"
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

      {/* Merge / Unmerge Table Modal */}
      {showMergeModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={mergeModalTab === "MERGE" ? `Merge into ${orderTitle}` : `Unmerge from ${orderTitle}`}
          onClick={() => {
            setShowMergeModal(false);
            setSelectedMergeOrderIds([]);
            setUnmergeTargetTableId(null);
            setUnmergeQtyByItemId({});
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden flex flex-col max-h-[90vh] pos-modal-in"
          >
            <div className="px-6 py-4 bg-zinc-900 dark:bg-[#0f1115] dark:border-b dark:border-white/10 text-white flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">
                  {mergeModalTab === "MERGE" ? `Merge into ${orderTitle}` : `Unmerge from ${orderTitle}`}
                </h2>
                <p className="text-xs text-zinc-300">
                  {mergeModalTab === "MERGE"
                    ? `Select 1 or more occupied tables to combine into Order #${order.orderNumber}`
                    : "Move selected dishes back to an available table without re-firing KOTs"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMergeModal(false);
                  setSelectedMergeOrderIds([]);
                  setUnmergeTargetTableId(null);
                  setUnmergeQtyByItemId({});
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className="px-5 pt-4 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setMergeModalTab("MERGE")}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    mergeModalTab === "MERGE"
                      ? "bg-white dark:bg-[#181a20] text-zinc-900 dark:text-zinc-50 shadow-xs"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                  }`}
                >
                  Merge Tables
                </button>
                <button
                  type="button"
                  onClick={() => setMergeModalTab("UNMERGE")}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    mergeModalTab === "UNMERGE"
                      ? "bg-white dark:bg-[#181a20] text-zinc-900 dark:text-zinc-50 shadow-xs"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                  }`}
                >
                  Unmerge to Table
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {mergeModalTab === "MERGE" ? (
                <>
                  {mergeableOrders.length > 1 && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-zinc-500 dark:text-zinc-400">
                        Tap tables to multi-select ({selectedMergeOrders.length} selected)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedMergeOrderIds(mergeableOrders.map((o) => o.id))}
                          className="font-bold text-red-600 dark:text-red-400 hover:underline"
                        >
                          Select All
                        </button>
                        <span className="text-zinc-300 dark:text-zinc-600">·</span>
                        <button
                          type="button"
                          onClick={() => setSelectedMergeOrderIds([])}
                          className="font-bold text-zinc-500 dark:text-zinc-400 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  )}

                  {zones.map((zone) => {
                    const zoneMergeable = mergeableOrders
                      .map((mo) => ({
                        mo,
                        table: tables.find((t) => t.id === mo.tableId),
                      }))
                      .filter((x) => x.table && x.table.zoneId === zone.id)
                      .sort((a, b) =>
                        (a.table?.name ?? "").localeCompare(b.table?.name ?? "", undefined, {
                          numeric: true,
                          sensitivity: "base",
                        })
                      );
                    if (zoneMergeable.length === 0) return null;
                    return (
                      <div key={zone.id}>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zone.color }} />
                          <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                            {zone.name}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {zoneMergeable.map(({ mo, table }) => {
                            const moTotal = calcTotals(mo, settings.gstPercent).total;
                            const moQty = mo.items.reduce((s, i) => s + i.qty, 0);
                            const isSelected = selectedMergeOrderIds.includes(mo.id);
                            return (
                              <button
                                key={mo.id}
                                type="button"
                                onClick={() => toggleMergeOrder(mo.id)}
                                className={`p-3 rounded-2xl border-2 text-left transition-all ${
                                  isSelected
                                    ? "border-red-600 bg-red-50 dark:bg-red-500/15 ring-2 ring-red-500/20"
                                    : "border-amber-200 dark:border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 hover:border-amber-400"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50">
                                    Table {table?.name ?? mo.tableName}
                                  </span>
                                  {isSelected ? (
                                    <span className="w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0">
                                      <CheckIcon size={12} />
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                                      #{mo.orderNumber}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between mt-1.5 text-xs">
                                  <span className="font-semibold text-zinc-600 dark:text-zinc-300 tabular-nums">
                                    {moQty} item{moQty === 1 ? "" : "s"}
                                  </span>
                                  <span className="font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                                    ₹{moTotal}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {mergeableOrders.length === 0 && (
                    <div className="text-center py-8 text-sm text-zinc-500 dark:text-zinc-400">
                      No other occupied dine-in tables available to merge right now.
                    </div>
                  )}

                  {selectedMergeOrders.length > 0 && (
                    <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-white/5 border border-zinc-200/80 dark:border-white/10 space-y-3">
                      <div className="text-xs text-zinc-700 dark:text-zinc-200 leading-relaxed">
                        Merge{" "}
                        <span className="font-extrabold">
                          {selectedMergeOrders.map((o) => `Table ${o.tableName}`).join(", ")}
                        </span>{" "}
                        (
                        <span className="tabular-nums font-bold">
                          {selectedMergeItemCount} items · ₹{selectedMergeTotal}
                        </span>
                        ) into <span className="font-extrabold">{orderTitle}</span>? All selected tables will be
                        freed and their items &amp; active KOTs will combine onto {orderTitle}.
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedMergeOrderIds([])}
                          className="px-4 py-2.5 rounded-xl bg-zinc-200/80 dark:bg-white/10 text-zinc-800 dark:text-zinc-100 text-xs font-bold"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmMerge}
                          className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                        >
                          <CheckIcon size={15} />
                          <span>
                            Confirm Merge ({selectedMergeOrders.length} table
                            {selectedMergeOrders.length === 1 ? "" : "s"})
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Step 1: Pick Available Target Table */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-extrabold text-zinc-600 dark:text-zinc-400">
                      1. Choose an available table
                    </div>
                    {zones.map((zone) => {
                      const avail = availableTables
                        .filter((t) => t.zoneId === zone.id)
                        .sort((a, b) =>
                          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
                        );
                      if (avail.length === 0) return null;
                      return (
                        <div key={zone.id}>
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: zone.color }} />
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                              {zone.name}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {avail.map((t) => {
                              const picked = unmergeTargetTableId === t.id;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => setUnmergeTargetTableId(t.id)}
                                  className={`p-2.5 rounded-xl border-2 text-left transition-all ${
                                    picked
                                      ? "border-red-600 bg-red-50 dark:bg-red-500/15"
                                      : "border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 hover:border-emerald-400"
                                  }`}
                                >
                                  <div className="font-extrabold text-xs text-zinc-900 dark:text-zinc-50">
                                    {t.name}
                                  </div>
                                  <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    {t.seats} seats
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    {availableTables.length === 0 && (
                      <div className="text-center py-4 text-xs text-zinc-500 dark:text-zinc-400">
                        No available tables right now.
                      </div>
                    )}
                  </div>

                  {/* Step 2: Pick Dishes to Move */}
                  {availableTables.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-zinc-200/80 dark:border-white/10">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-zinc-600 dark:text-zinc-400">
                          2. Select dishes to move ({unmergePickedCount} picked)
                        </span>
                        {unmergePickedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setUnmergeQtyByItemId({})}
                            className="font-bold text-zinc-500 dark:text-zinc-400 hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      {unbilledItems.length === 0 ? (
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 py-3 text-center">
                          No unbilled items left to move.
                        </div>
                      ) : (
                        <div className="max-h-44 overflow-y-auto divide-y divide-zinc-100 dark:divide-white/10 rounded-2xl border border-zinc-200/80 dark:border-white/10 px-3 bg-zinc-50/50 dark:bg-white/[0.02]">
                          {unbilledItems.map((item) => {
                            const picked = Math.min(item.qty, Math.max(0, unmergeQtyByItemId[item.id] ?? 0));
                            return (
                              <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="min-w-0">
                                  <div className="font-bold text-zinc-900 dark:text-zinc-50 truncate">
                                    {item.name}
                                  </div>
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                                    ₹{item.price} · {item.qty} available
                                  </div>
                                </div>
                                <div className="flex items-center border border-zinc-200 dark:border-white/15 rounded-xl overflow-hidden bg-white dark:bg-[#181a20] shrink-0">
                                  <button
                                    type="button"
                                    disabled={picked <= 0}
                                    onClick={() =>
                                      setUnmergeQtyByItemId((prev) => ({
                                        ...prev,
                                        [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                                      }))
                                    }
                                    className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                    aria-label={`Decrease ${item.name} to move`}
                                  >
                                    <MinusIcon size={14} />
                                  </button>
                                  <span className="w-8 text-center font-extrabold text-zinc-900 dark:text-zinc-50 tabular-nums">
                                    {picked}/{item.qty}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={picked >= item.qty}
                                    onClick={() =>
                                      setUnmergeQtyByItemId((prev) => ({
                                        ...prev,
                                        [item.id]: Math.min(item.qty, (prev[item.id] ?? 0) + 1),
                                      }))
                                    }
                                    className="w-11 h-11 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-35 text-zinc-700 dark:text-zinc-200"
                                    aria-label={`Increase ${item.name} to move`}
                                  >
                                    <PlusIcon size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {unmergeMovesEverything && (
                        <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 rounded-xl px-3 py-2">
                          Leave at least 1 item on {orderTitle}, or use Transfer Table to move the entire order.
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!selectedUnmergeTable || unmergePickedCount === 0 || unmergeMovesEverything}
                        onClick={handleConfirmUnmerge}
                        className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition-all"
                      >
                        <CheckIcon size={15} />
                        <span>
                          {selectedUnmergeTable
                            ? `Unmerge ${unmergePickedCount} Item${unmergePickedCount === 1 ? "" : "s"} to Table ${selectedUnmergeTable.name}`
                            : "Select a Table & Items to Unmerge"}
                        </span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Transfer Table Modal */}
      {showTransferModal && (
        <div
          className={OVERLAY_CLASS}
          role="dialog"
          aria-modal="true"
          aria-label={`Transfer ${orderTitle}`}
          onClick={() => setShowTransferModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#181a20] rounded-3xl shadow-2xl border border-zinc-200/80 dark:border-white/10 overflow-hidden pos-modal-in"
          >
            <div className="px-6 py-4 bg-zinc-900 dark:bg-[#0f1115] dark:border-b dark:border-white/10 text-white flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">Transfer {orderTitle}</h2>
                <p className="text-xs text-zinc-300">Pick an available table to move Order #{order.orderNumber} &amp; active KOTs</p>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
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

      {/* Item Modifiers & Variants Picker Modal */}
      {modifierTargetItem && (
        <ModifierModal
          item={modifierTargetItem}
          inventory={inventory}
          baseRecipe={recipes[modifierTargetItem.id] ?? []}
          pendingUsage={pendingUsage}
          onClose={() => setModifierTargetItem(null)}
          onConfirm={(mods, qty, note) => {
            addItemToOrder(order.id, modifierTargetItem, mods, qty, note);
            setModifierTargetItem(null);
          }}
        />
      )}

      {/* Manager PIN Approval Modal for Cancelling Already-Sent KOT Item */}
      {cancelTargetItem && (() => {
        const orderActiveKots = kots.filter((k) => k.orderId === order.id && k.status !== "SERVED");
        const notStartedCooking =
          orderActiveKots.length > 0 && orderActiveKots.every((k) => k.status === "NEW");
        return (
          <ManagerAuthModal
            title="Cancel Sent KOT Item"
            subtitle={`${orderTitle} · Order #${order.orderNumber}`}
            impactLabel={`Cancel 1× ${cancelTargetItem.name}${cancelTargetItem.modifiers?.length ? ` (${formatModifierSummary(cancelTargetItem.modifiers)})` : ""} (₹${cancelTargetItem.price}) already sent to kitchen`}
            maxQty={Math.max(1, cancelTargetItem.kotSentQty - (cancelTargetItem.billedQty ?? 0))}
            itemName={
              cancelTargetItem.modifiers?.length
                ? `${cancelTargetItem.name} (${formatModifierSummary(cancelTargetItem.modifiers)})`
                : cancelTargetItem.name
            }
            unitPrice={cancelTargetItem.price}
            showRestoreStockToggle
            defaultRestoreStock={notStartedCooking}
            quickReasons={[
              "Customer changed mind",
              "Wrong item punched",
              "Kitchen out of stock",
              "Long wait time",
            ]}
            confirmLabel="Approve & Cancel Item"
            onConfirm={(reason, pin, qty, restoreStock) => {
              const res = cancelKotItem(
                order.id,
                cancelTargetItem.id,
                reason,
                pin,
                qty,
                Boolean(restoreStock)
              );
              if (res.ok) {
                if (res.orderCancelled) {
                  router.push("/tables");
                } else {
                  flash(
                    `Cancelled ${res.cancelledQty ?? qty}× ${cancelTargetItem.name}${res.stockRestored ? " · Stock restored" : ""} (approved by ${res.approvedBy})`,
                    "ok"
                  );
                }
              }
              return res;
            }}
            onClose={() => setCancelTargetItem(null)}
          />
        );
      })()}
    </AppShell>
  );
}
