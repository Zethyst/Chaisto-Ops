import { Platform } from 'react-native';
import { htmlToPdf } from '../native/htmlToPdf';
import { Invoice } from '../types';

/**
 * The bill as a file the customer can keep.
 *
 * A link needs a signal and a browser, and it stops being a bill the moment
 * either is missing — which at a counter in Katra is often. A PDF sits in the
 * chat, opens offline and can be forwarded to an accountant.
 *
 * The page is not rebuilt here. The server already renders the invoice, and
 * that rendering is what prints and what the share link opens; this fetches
 * that same page with `embed=1` — the reading furniture stripped off — and
 * asks the phone's own print engine to lay it onto paper. One invoice, one
 * layout, whichever way it leaves the shop.
 */

/** Keeps the file name recognisable in a chat: `SRH-2026-27-0042.pdf`. */
export function pdfFileName(invoice: Invoice): string {
  const safe = String(invoice.invoiceNo || 'invoice').replace(/[^A-Za-z0-9-]+/g, '-');
  return safe.replace(/^-+|-+$/g, '') || 'invoice';
}

/** How long to wait for the page before giving up and sending the link instead. */
const FETCH_TIMEOUT_MS = 12000;

async function fetchPrintHtml(printUrl: string): Promise<string> {
  const url = `${printUrl}${printUrl.includes('?') ? '&' : '?'}embed=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`The bill page answered ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Writes the bill to a PDF and hands back its path.
 *
 * Throws rather than returning null: every caller has something better to do
 * than send nothing, and the reason belongs in the message they show.
 */
export async function buildInvoicePdf(invoice: Invoice): Promise<string> {
  if (!invoice.printUrl) throw new Error('This bill has no printable page yet.');

  const html = await fetchPrintHtml(invoice.printUrl);

  const { filePath } = await htmlToPdf({ html, fileName: pdfFileName(invoice) });

  if (!filePath) throw new Error('The phone could not write the PDF.');
  // Android hands back a bare path; a share needs a URI.
  return Platform.OS === 'android' && !filePath.startsWith('file://')
    ? `file://${filePath}`
    : filePath;
}
