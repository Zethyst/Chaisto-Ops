import AsyncStorage from '@react-native-async-storage/async-storage';
import { Invoice } from '../types';
import { invoiceService, CreateInvoiceInput } from './invoiceService';
import { computeInvoiceTotals } from '../utils/invoiceTotals';
import { financialYear, formatInvoiceNo, seqFromInvoiceNo, fyFromInvoiceNo } from '../utils/invoiceSeries';
import { todayISO } from '../utils/date';

/**
 * Billing that survives the connection dropping.
 *
 * A counter that cannot sell is the most expensive failure this app has: the
 * customer is standing there with the goods. Until now a dead connection meant
 * no bill, and the shop has already met it — "can't reach the server" on the
 * OnePlus.
 *
 * One person works this till, which is what makes it tractable. The server's
 * atomic counter exists so two staff cannot both be handed 0042; with a single
 * operator there is no one to collide with, so the phone takes the next number
 * itself, prints the bill, and the server moves its series up behind it when
 * the bill syncs.
 *
 * Three things keep that honest:
 *   - the queue is on disk, so a bill survives the app being killed;
 *   - every queued bill carries a `clientRef`, so a reply lost on the way back
 *     cannot bill the customer twice on retry;
 *   - the local series is advanced by every bill the server confirms, so the
 *     phone's next guess continues the real series rather than restarting it.
 */

const QUEUE_KEY = 'srh.billing.queue.v1';
const SERIES_KEY = 'srh.billing.series.v1';

export interface QueuedBill {
  clientRef: string;
  invoiceNo: string;
  /** The request as it will be replayed, verbatim. */
  input: CreateInvoiceInput;
  /** What the counter showed the customer, so the queue can be listed. */
  snapshot: Invoice;
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

interface SeriesState {
  /** Highest sequence known to be used, per financial year. */
  highest: Record<string, number>;
}

const readJson = async <T>(key: string, fallback: T): Promise<T> => {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    // Unreadable storage must not stop a sale; the bill goes out either way.
    return fallback;
  }
};

const writeJson = async (key: string, value: unknown): Promise<void> => {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* nothing useful to do at the counter */
  }
};

/** A key unique to this bill, for the server to recognise a retry by. */
function makeClientRef(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rand}`;
}

/** Remembers that a number has been used, so the next one follows it. */
export async function noteInvoiceNo(invoiceNo?: string): Promise<void> {
  const seq = seqFromInvoiceNo(invoiceNo);
  const fy = fyFromInvoiceNo(invoiceNo);
  if (!seq || !fy) return;

  const series = await readJson<SeriesState>(SERIES_KEY, { highest: {} });
  if ((series.highest[fy] || 0) >= seq) return;
  series.highest[fy] = seq;
  await writeJson(SERIES_KEY, series);
}

/**
 * The number the next offline bill should carry.
 *
 * Counting queued bills is not enough on its own — the highest confirmed
 * number has to be in it too, or a phone that has synced everything and then
 * goes offline would reissue a number the server already has.
 */
async function nextOfflineNo(prefix: string, date: string): Promise<string> {
  const fy = financialYear(date);
  const [series, queue] = await Promise.all([
    readJson<SeriesState>(SERIES_KEY, { highest: {} }),
    readJson<QueuedBill[]>(QUEUE_KEY, []),
  ]);

  const queuedHigh = queue
    .filter((b) => fyFromInvoiceNo(b.invoiceNo) === fy)
    .reduce((max, b) => Math.max(max, seqFromInvoiceNo(b.invoiceNo)), 0);

  return formatInvoiceNo(prefix, fy, Math.max(series.highest[fy] || 0, queuedHigh) + 1);
}

/** A network failure, as against the server refusing the bill on its merits. */
function isOffline(err: any): boolean {
  if (err?.response) return false;          // the server answered, so it is reachable
  const code = err?.code;
  return code === 'ECONNABORTED' || code === 'ERR_NETWORK' || code === 'ETIMEDOUT'
    || /network|timeout|Network Error/i.test(String(err?.message || ''));
}

/** The bill the counter shows when the server never saw it. */
function localInvoice(
  input: CreateInvoiceInput,
  invoiceNo: string,
  clientRef: string,
  opts: { pricesIncludeTax: boolean; interState: boolean; shopName?: string },
): Invoice {
  const totals = computeInvoiceTotals(input.items, {
    pricesIncludeTax: opts.pricesIncludeTax,
    interState: opts.interState,
    billDiscount: input.billDiscount ?? null,
  });
  const paid = (input.payment.cash || 0) + (input.payment.upi || 0) + (input.payment.card || 0);
  const balanceDue = input.onUdhaar ? Math.max(0, totals.grandTotal - paid) : 0;

  // No `id`, `createdAt` or `shareToken`: the server mints those, and it has
  // not seen this bill yet. It is an Invoice in every way the counter needs.
  return {
    invoiceNo,
    clientRef,
    raisedOffline: true,
    shopId: input.shopId,
    shopName: opts.shopName,
    date: input.date || todayISO(),
    customer: {
      name: input.customer?.name || 'Cash Customer',
      phone: input.customer?.phone || '',
      address: input.customer?.address || '',
      gstin: input.customer?.gstin || '',
    },
    items: totals.items as any,
    pricesIncludeTax: opts.pricesIncludeTax,
    interState: opts.interState,
    subtotal: totals.subtotal,
    billDiscount: input.billDiscount,
    billDiscountTotal: totals.billDiscountTotal,
    discountTotal: totals.discountTotal,
    taxableTotal: totals.taxableTotal,
    cgst: totals.cgst,
    sgst: totals.sgst,
    igst: totals.igst,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    paymentMode: input.paymentMode,
    payment: {
      cash: input.payment.cash || 0,
      upi: input.payment.upi || 0,
      card: input.payment.card || 0,
      credit: balanceDue,
    },
    amountPaid: Math.min(paid, totals.grandTotal),
    balanceDue,
    status: balanceDue > 0 ? (paid > 0 ? 'partial' : 'credit') : 'paid',
    notes: input.notes,
  } as unknown as Invoice;
}

export const billingService = {
  /**
   * Raises a bill, online if it can and on the phone if it cannot.
   *
   * The caller gets an invoice either way and does not have to care which —
   * except that an offline one has `raisedOffline` set, which the counter shows
   * so the shopkeeper knows it has not reached the server yet. It cannot be
   * printed from the server until it syncs, so there is no `printUrl` on it.
   */
  async raise(
    input: CreateInvoiceInput,
    opts: { pricesIncludeTax: boolean; interState: boolean; invoicePrefix: string; shopName?: string },
  ): Promise<{ invoice: Invoice; queued: boolean }> {
    const clientRef = makeClientRef();
    try {
      const invoice = await invoiceService.create({ ...input, clientRef });
      await noteInvoiceNo(invoice.invoiceNo);
      return { invoice, queued: false };
    } catch (err) {
      if (!isOffline(err)) throw err;      // a refusal is the counter's problem to fix

      const date = input.date || todayISO();
      const invoiceNo = await nextOfflineNo(opts.invoicePrefix || 'SRH', date);
      const snapshot = localInvoice(input, invoiceNo, clientRef, opts);

      const queue = await readJson<QueuedBill[]>(QUEUE_KEY, []);
      queue.push({
        clientRef,
        invoiceNo,
        input: { ...input, clientRef, invoiceNo },
        snapshot,
        queuedAt: new Date().toISOString(),
        attempts: 0,
      });
      await writeJson(QUEUE_KEY, queue);

      return { invoice: snapshot, queued: true };
    }
  },

  /**
   * Learns where the series has got to, from the server.
   *
   * The phone only knew a number had been used if it had sent that bill
   * itself. A fresh install has sent none — so the first bill raised with no
   * connection restarted at 0001, which the server already had, and the sync
   * came back "already saved" with a printed bill in the customer's hand. A
   * reinstall or a new phone hits this every time.
   *
   * The newest bill carries the highest number, because numbers are handed out
   * in order as bills are raised. Silent on failure: this runs where there may
   * be no connection, and not knowing is the state it started in.
   */
  async primeSeries(shopId?: string): Promise<void> {
    try {
      const [newest] = await invoiceService.list({ shopId, limit: 1 });
      if (newest?.invoiceNo) await noteInvoiceNo(newest.invoiceNo);
    } catch {
      /* offline, or an older server: leave the local series as it is */
    }
  },

  async pending(): Promise<QueuedBill[]> {
    return readJson<QueuedBill[]>(QUEUE_KEY, []);
  },

  async pendingCount(): Promise<number> {
    return (await readJson<QueuedBill[]>(QUEUE_KEY, [])).length;
  },

  /**
   * Sends everything waiting, oldest first.
   *
   * Order matters: the numbers were handed out in sequence and the server drags
   * its counter up to each as it arrives, so syncing 0009 before 0008 would
   * leave 0008 looking like it was issued after a later bill. A network failure
   * stops the run and leaves the rest queued; a refusal on the merits — a
   * duplicate number, say — is recorded against that bill and the run carries
   * on, because one bad bill must not block the day's takings.
   */
  async sync(): Promise<{ sent: number; failed: number; remaining: number }> {
    const queue = await readJson<QueuedBill[]>(QUEUE_KEY, []);
    if (!queue.length) return { sent: 0, failed: 0, remaining: 0 };

    const ordered = [...queue].sort((a, b) => seqFromInvoiceNo(a.invoiceNo) - seqFromInvoiceNo(b.invoiceNo));
    const keep: QueuedBill[] = [];
    let sent = 0;
    let failed = 0;
    let offline = false;

    for (const bill of ordered) {
      if (offline) { keep.push(bill); continue; }
      try {
        const saved = await invoiceService.create(bill.input);
        await noteInvoiceNo(saved.invoiceNo);
        sent += 1;
      } catch (err: any) {
        if (isOffline(err)) {
          offline = true;
          keep.push({ ...bill, attempts: bill.attempts + 1 });
          continue;
        }
        // The server answered and said no. Keep it with the reason on it so the
        // shopkeeper can be told, rather than dropping a bill that was printed.
        failed += 1;
        keep.push({
          ...bill,
          attempts: bill.attempts + 1,
          lastError: err?.response?.data?.error || err?.message || 'Rejected',
        });
      }
    }

    await writeJson(QUEUE_KEY, keep);
    return { sent, failed, remaining: keep.length };
  },

  /** Drops a queued bill the shopkeeper has decided to abandon. */
  async discard(clientRef: string): Promise<void> {
    const queue = await readJson<QueuedBill[]>(QUEUE_KEY, []);
    await writeJson(QUEUE_KEY, queue.filter((b) => b.clientRef !== clientRef));
  },
};

export const _internals = { isOffline, nextOfflineNo, localInvoice, QUEUE_KEY, SERIES_KEY };
