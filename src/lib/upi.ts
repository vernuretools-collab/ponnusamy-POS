import QRCode from "qrcode";

/**
 * Validates standard Indian UPI VPA format (e.g. "ponnusami@okaxis", "9876543210@ybl").
 */
export function isValidUpiId(upiId?: string | null): boolean {
  const trimmed = (upiId ?? "").trim();
  if (!trimmed) return false;
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$/.test(trimmed);
}

/**
 * Builds an NPCI-compliant UPI payment deep-link URI.
 * - Universal mode (`lockAmount = false`, default): `upi://pay?pa=<vpa>&pn=<name>&cu=INR`
 *   Works on ALL UPI apps (BHIM, GPay, PhonePe, Paytm) even with a personal UPI ID.
 * - Merchant exact-amount mode (`lockAmount = true`): adds `&am=<amount>` for Business/Merchant VPAs.
 * Note: Builds query manually (not URLSearchParams) so '@' in `pa` stays raw (not '%40')
 * and spaces encode as '%20' (not '+').
 */
export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
  lockAmount?: boolean;
}): string {
  const pa = params.upiId.trim().toLowerCase();
  const pn = (params.payeeName || "Ponnusami Restaurant")
    .replace(/[^a-zA-Z0-9 .&-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);

  const parts = [
    `pa=${pa}`,
    `pn=${encodeURIComponent(pn || "Ponnusami Restaurant")}`,
  ];

  if (params.lockAmount) {
    const am = Math.max(0, Number(params.amount) || 0).toFixed(2);
    parts.push(`am=${am}`);
  }

  parts.push("cu=INR");

  return `upi://pay?${parts.join("&")}`;
}

/**
 * Generates an offline black-on-white SVG QR code string for a UPI payment URI.
 * Uses ISO-standard 4-module quiet zone (`margin: 4`) so strict scanners like BHIM read it reliably.
 */
export async function generateUpiQrSvg(uri: string, sizePx = 180): Promise<string> {
  const svg = await QRCode.toString(uri, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 4,
    width: sizePx,
    color: {
      dark: "#000000",
      light: "#ffffff",
    },
  });
  return svg;
}
