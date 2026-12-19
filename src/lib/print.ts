/**
 * Prints a clean 80mm thermal receipt or KOT slip inside a hidden iframe
 * so Chrome / Android never prints extra blank pages from the background POS UI.
 */
export function printThermalHtml(bodyHtml: string, title = "Ponnusami POS Receipt") {
  if (typeof window === "undefined") return;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-9999px";
  iframe.style.top = "0";
  iframe.style.width = "80mm";
  iframe.style.height = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: "Courier New", Courier, monospace;
      font-size: 12px;
      line-height: 1.4;
    }
    .receipt {
      width: 72mm;
      max-width: 100%;
      margin: 0 auto;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .title { font-size: 15px; font-weight: bold; }
    .sub { font-size: 11px; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .row > span:last-child { white-space: nowrap; flex-shrink: 0; }
    .receipt svg { max-width: 100%; height: auto; }
    .total { font-size: 14px; font-weight: bold; padding-top: 4px; margin-top: 4px; border-top: 1px dashed #000; }
    .note { font-size: 11px; padding-left: 8px; }
    .footer { text-align: center; margin-top: 10px; font-size: 11px; }
  </style>
</head>
<body><div class="receipt">${bodyHtml}</div></body>
</html>`);
  doc.close();

  let cleaned = false;
  const removeIframe = () => {
    if (cleaned) return;
    cleaned = true;
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  setTimeout(() => {
    const win = iframe.contentWindow;
    if (!win) {
      removeIframe();
      return;
    }
    // Wait for Android / Chrome Print Spooler to finish via onafterprint (with 60s safety fallback)
    win.onafterprint = removeIframe;
    win.focus();
    win.print();
    setTimeout(removeIframe, 60_000);
  }, 80);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
