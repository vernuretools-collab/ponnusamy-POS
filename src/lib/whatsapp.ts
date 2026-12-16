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

  const lines: string[] = [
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
    `CGST (${settings.gstPercent / 2}%): Rs.${bill.cgst.toFixed(2)}`,
    `SGST (${settings.gstPercent / 2}%): Rs.${bill.sgst.toFixed(2)}`,
    `*TOTAL PAID: Rs.${bill.total}*`,
    `Paid via: ${paidLabel}`,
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
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const fullPhone = digits.length === 10 ? `91${digits}` : digits;
  const text = buildWhatsAppBillText(bill, settings);
  return `https://wa.me/${fullPhone}?text=${encodeURIComponent(text)}`;
}
