import { BillDiscount, InvoiceDraftLine } from '../types';

/**
 * GST maths for a counter invoice.
 *
 * Mirrors `backend/src/utils/invoiceTotals.js`, which is authoritative — the
 * server recomputes every figure on save and the client's numbers are never
 * trusted. This exists so the staff member sees the real total while they are
 * still building the bill, with the customer standing at the counter, instead
 * of discovering it after a round trip.
 *
 * Counter rates at a hardware shop are quoted inclusive of GST — the customer
 * is told "₹120" and that is what they pay — so the tax is worked *backwards*
 * out of the rate. A shop that quotes rates before tax flips
 * `pricesIncludeTax` and the tax is added on instead.
 */

/** Money, to the paisa. Every intermediate result goes through this. */
export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface ComputedLine extends InvoiceDraftLine {
  gross: number;
  discount: number;
  taxableValue: number;
  gstAmount: number;
  lineTotal: number;
}

export interface InvoiceTotals {
  items: ComputedLine[];
  subtotal: number;
  /** What the bill-level discount came to, in ₹. */
  billDiscountTotal: number;
  discountTotal: number;
  taxableTotal: number;
  gstTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
}

export function computeLine(line: InvoiceDraftLine, pricesIncludeTax: boolean): ComputedLine {
  const qty = Math.max(0, num(line.qty));
  const rate = Math.max(0, num(line.rate));
  const discountPct = Math.min(100, Math.max(0, num(line.discountPct)));
  const gstRate = Math.max(0, num(line.gstRate));

  const gross = round2(qty * rate);
  const discount = round2(gross * (discountPct / 100));
  const net = round2(gross - discount);

  let taxableValue: number;
  let gstAmount: number;
  if (pricesIncludeTax) {
    taxableValue = round2(net / (1 + gstRate / 100));
    gstAmount = round2(net - taxableValue);
  } else {
    taxableValue = net;
    gstAmount = round2(net * (gstRate / 100));
  }

  return {
    ...line,
    qty,
    rate,
    discountPct,
    gstRate,
    gross,
    discount,
    taxableValue,
    gstAmount,
    lineTotal: round2(taxableValue + gstAmount),
  };
}

/**
 * What a bill-level discount is worth in rupees. A percentage comes off what
 * the lines total after their own discounts; a flat amount can never exceed
 * that, because a bill cannot go negative.
 */
export function billDiscountAmount(
  items: ComputedLine[],
  billDiscount?: BillDiscount | null,
): number {
  if (!billDiscount) return 0;
  const net = round2(items.reduce((s, i) => s + i.gross - i.discount, 0));
  const value = Math.max(0, num(billDiscount.value));
  if (value <= 0 || net <= 0) return 0;
  if (billDiscount.type === 'percent') {
    return round2((net * Math.min(100, value)) / 100);
  }
  return round2(Math.min(value, net));
}

/**
 * Spreads a bill-level discount back over the lines, pro-rata on what each is
 * worth after its own discount. GST is worked out per line, so money taken off
 * the bill has to be taken off the lines or the tax would be charged on a sum
 * nobody paid.
 */
function spreadBillDiscount(
  items: ComputedLine[],
  billCut: number,
  pricesIncludeTax: boolean,
): ComputedLine[] {
  const net = round2(items.reduce((s, i) => s + i.gross - i.discount, 0));
  if (billCut <= 0 || net <= 0) return items;
  const share = Math.min(1, billCut / net);

  return items.map((line) => {
    if (line.gross <= 0) return line;
    const lineNet = round2(line.gross - line.discount);
    const extra = round2(lineNet * share);
    const discountPct = Math.min(100, ((line.discount + extra) / line.gross) * 100);
    return computeLine({ ...line, discountPct }, pricesIncludeTax);
  });
}

/**
 * Totals a whole bill.
 *
 * `interState` decides how the one pot of GST is split: a sale inside the
 * shop's own state is half central and half state tax, a sale across a state
 * line is a single integrated tax.
 *
 * The grand total is rounded to the rupee, because that is what changes hands
 * at a counter, and the difference is carried as an explicit round-off so the
 * invoice still adds up.
 */
export function computeInvoiceTotals(
  rawItems: InvoiceDraftLine[] = [],
  options: {
    pricesIncludeTax?: boolean;
    interState?: boolean;
    billDiscount?: BillDiscount | null;
  } = {},
): InvoiceTotals {
  const { pricesIncludeTax = true, interState = false, billDiscount = null } = options;

  const lines = rawItems.map((line) => computeLine(line, pricesIncludeTax));
  const billDiscountTotal = billDiscountAmount(lines, billDiscount);
  const items = spreadBillDiscount(lines, billDiscountTotal, pricesIncludeTax);

  const subtotal = round2(items.reduce((s, i) => s + i.gross, 0));
  const discountTotal = round2(items.reduce((s, i) => s + i.discount, 0));
  const taxableTotal = round2(items.reduce((s, i) => s + i.taxableValue, 0));
  const gstTotal = round2(items.reduce((s, i) => s + i.gstAmount, 0));

  const cgst = interState ? 0 : round2(gstTotal / 2);
  // The other half takes the remainder, so an odd paisa is never lost.
  const sgst = interState ? 0 : round2(gstTotal - cgst);
  const igst = interState ? gstTotal : 0;

  const payable = round2(taxableTotal + cgst + sgst + igst);
  const grandTotal = Math.round(payable);

  return {
    items,
    subtotal,
    billDiscountTotal,
    discountTotal,
    taxableTotal,
    gstTotal,
    cgst,
    sgst,
    igst,
    roundOff: round2(grandTotal - payable),
    grandTotal,
  };
}

/**
 * A GSTIN starts with the two-digit state code of whoever it belongs to, so a
 * customer billing from another state is an inter-state supply. A walk-in with
 * no GSTIN is always local.
 */
export function isInterState(customerGstin?: string, shopStateCode?: string): boolean {
  const gstin = (customerGstin || '').trim();
  if (gstin.length < 2) return false;
  const shop = (shopStateCode || '').trim();
  if (shop.length < 2) return false;
  return gstin.slice(0, 2) !== shop.slice(0, 2);
}

/**
 * Splits what is still uncollected into a debt and a mistake.
 *
 * Udhaar is only ever extended on purpose. When the counter has asked for it,
 * the uncollected part is a `balanceDue` the shop is choosing to carry; when it
 * has not, the same figure is a `shortfall` — a mistyped amount, which the save
 * button refuses rather than turning into a debt nobody agreed to. The server
 * applies the identical rule in `settlePayment`, and refuses the bill on its
 * own account if the two ever disagree.
 */
export function splitUncollected(
  grandTotal: number,
  collected: number,
  onUdhaar: boolean,
): { balanceDue: number; shortfall: number } {
  const uncollected = Math.max(0, round2(num(grandTotal) - num(collected)));
  return {
    balanceDue: onUdhaar ? uncollected : 0,
    shortfall: onUdhaar ? 0 : uncollected,
  };
}

/** `1,23,456` — Indian digit grouping, which is what a bill here looks like. */
export function inr(value: number, decimals = 0): string {
  const n = Number(value) || 0;
  const [whole, frac] = Math.abs(n).toFixed(decimals).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${n < 0 ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}
