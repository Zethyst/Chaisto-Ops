/**
 * Invoice numbering, as the phone has to do it when there is no connection.
 *
 * The server owns the series: `InvoiceCounter` hands out each number exactly
 * once, atomically, so two staff billing in the same second cannot both get
 * 0042. That is the right design and it is why billing offline was expensive
 * to contemplate — until the shop told us one person works this counter. With
 * a single till there is no race to lose: the phone can take the next number
 * itself, and the server's only job is to honour it and move its own series
 * past it when the bill syncs.
 *
 * These have to agree with `backend/src/utils/invoiceTotals.js` exactly. A
 * number in a different shape would be rejected on sync, and the shopkeeper
 * would already have handed the customer a printed bill carrying it.
 */

/** The Indian financial year a date falls in, as `2026-27`. April starts it. */
export function financialYear(date: string | Date): string {
  const d = date instanceof Date ? date : new Date(`${date}T00:00:00`);
  const year = d.getFullYear();
  const start = d.getMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** `SRH/2026-27/0007`. Four digits, and more when a shop bills past 9999. */
export function formatInvoiceNo(prefix: string, fy: string, seq: number): string {
  return `${prefix}/${fy}/${String(seq).padStart(4, '0')}`;
}

/**
 * The sequence number out of a formatted invoice number, or 0 if it is not one.
 *
 * Used to keep the phone's idea of the series level with the server's: every
 * bill that comes back from an online save drags the local high-water mark up,
 * so the first offline bill continues the series rather than restarting it.
 */
export function seqFromInvoiceNo(invoiceNo?: string): number {
  const tail = String(invoiceNo || '').split('/').pop() || '';
  const n = Number(tail);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** The financial year an invoice number belongs to, or '' if it is not one. */
export function fyFromInvoiceNo(invoiceNo?: string): string {
  const parts = String(invoiceNo || '').split('/');
  return parts.length >= 3 ? parts[parts.length - 2] : '';
}
