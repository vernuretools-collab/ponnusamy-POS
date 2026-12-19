import { formatModifierSummary } from "./modifiers";
import type { Bill, RestaurantSettings } from "./types";

/**
 * Formats a clean, itemized GST digital receipt for WhatsApp (zero external APIs, 100% free via wa.me).
 */
export function buildWhatsAppBillText(bill: Bill, settings: RestaurantSettings): string {
  const dateStr = new Date(bill.paidAt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const source = bill.tableName
    ? `Table ${bill.tableName}`
    : bill.externalOrderId
      ? `${bill.channel} #${bill.externalOrderId}`
      : bill.channel;

  const paidLabel = bill.paymentSplit
    ? Object.entries(bill.paymentSplit)
        .map(([m, amt]) => `${m} Rs.${amt}`)
        .join(" + ")
    : bill.paymentMethod;

  const taxableAmount = Math.max(0, bill.subtotal - bill.discountAmount);
  const cgstRate =
    taxableAmount > 0
      ? Number(((bill.cgst / taxableAmount) * 100).toFixed(2))
      : settings.gstPercent / 2;
  const sgstRate =
    taxableAmount > 0
      ? Number(((bill.sgst / taxableAmount) * 100).toFixed(2))
      : settings.gstPercent / 2;

  const lines: string[] = [
    bill.voided ? "*[VOIDED BILL — NOT VALID]*" : "",
    `*${settings.name}*`,
    settings.address ? settings.address : "",
    settings.phone ? `Ph: ${settings.phone}` : "",
    settings.gstin ? `GSTIN: ${settings.gstin}` : "",
    settings.fssai ? `FSSAI: ${settings.fssai}` : "",
    "------------------------------",
    `*Bill #${bill.billNumber}* | ${source}`,
    `Date: ${dateStr}`,
    "------------------------------",
    ...bill.items.map((item) => {
      const modText = formatModifierSummary(item.modifiers);
      return `- ${item.name}${modText ? ` (${modText})` : ""} x${item.qty} = Rs.${item.price * item.qty}`;
    }),
    "------------------------------",
    `Subtotal: Rs.${bill.subtotal}`,
    bill.discountAmount > 0 ? `Discount (${bill.discountPercent}%): -Rs.${bill.discountAmount}` : "",
    `CGST (${cgstRate}%): Rs.${bill.cgst.toFixed(2)}`,
    `SGST (${sgstRate}%): Rs.${bill.sgst.toFixed(2)}`,
    bill.voided ? `*VOIDED TOTAL: Rs.${bill.total}*` : `*TOTAL PAID: Rs.${bill.total}*`,
    `Paid via: ${paidLabel}`,
    bill.voided && bill.voidReason ? `Void Reason: ${bill.voidReason}` : "",
    "------------------------------",
    "Thank you for dining with us! Visit again.",
  ].filter(Boolean);

  return lines.join("\n");
}

/**
 * Normalizes a 10-digit Indian phone number (or international number with country code)
 * and returns a free wa.me URL pre-filled with the itemized bill.
 */
export function buildWhatsAppBillUrl(rawPhone: string, bill: Bill, settings: RestaurantSettings): string | null {
  let digits = rawPhone.replace(/\D/g, "");
  // Strip leading trunk '0' on 11-digit Indian numbers (e.g. 09876543210 -> 9876543210)
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (digits.length < 10) return null;
  const fullPhone = digits.length === 10 ? `91${digits}` : digits;
  const text = buildWhatsAppBillText(bill, settings);
  return `https://wa.me/${fullPhone}?text=${encodeURIComponent(text)}`;
}
