// GST maths for a counter invoice, in one place.
//
// Pure functions, no database: the same rules decide what the staff member
// sees in the cart before they save, what the server stores, and what gets
// printed. Keeping them here is what stops those three drifting apart.
//
// Counter rates at a hardware shop are quoted inclusive of GST — the customer
// is told "₹120" and that is what they pay — so the tax has to be worked
// *backwards* out of the rate. A shop that quotes rates before tax flips
// `pricesIncludeTax` and the tax is added on instead.

/** Money, to the paisa. Every intermediate result goes through this. */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Works one cart line into the figures an invoice line carries.
 *
 * @param {object} line - { qty, rate, discountPct, gstRate }
 * @param {boolean} pricesIncludeTax
 */
function computeLine(line, pricesIncludeTax) {
  const qty = Math.max(0, num(line.qty));
  const rate = Math.max(0, num(line.rate));
  const discountPct = Math.min(100, Math.max(0, num(line.discountPct)));
  const gstRate = Math.max(0, num(line.gstRate));

  const gross = round2(qty * rate);
  const discount = round2(gross * (discountPct / 100));
  const net = round2(gross - discount);

  let taxableValue;
  let gstAmount;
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
 * What a bill-level discount is worth in rupees.
 *
 * `{ type: 'percent' | 'amount', value }`. A percentage is taken off what the
 * lines come to after their own discounts; a flat amount is never allowed to
 * exceed that, because a bill cannot go negative.
 */
function billDiscountAmount(items, billDiscount) {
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
 * Spreads a bill-level discount back over the lines.
 *
 * It cannot simply come off the grand total: GST is worked out line by line,
 * so money taken off the bill has to be taken off the lines, or tax would be
 * charged on a sum nobody paid. Each line gives up a share in proportion to
 * what it is worth after its own discount, and that share is folded into the
 * line's own percentage — which is why an invoice line needs no extra field
 * to carry it.
 */
function spreadBillDiscount(items, billCut, pricesIncludeTax) {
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
 * Totals a whole invoice.
 *
 * `interState` decides how the one pot of GST is split: a sale inside the
 * shop's own state is half central and half state tax, a sale across a state
 * line is a single integrated tax. The customer's GSTIN is what says which —
 * see `isInterState`.
 *
 * The grand total is rounded to the rupee, because that is what changes hands
 * at a counter, and the difference is carried as an explicit round-off line so
 * the invoice still adds up.
 */
function computeInvoiceTotals(rawItems = [], options = {}) {
  const { pricesIncludeTax = true, interState = false, billDiscount = null } = options;

  const lines = rawItems.map((line) => computeLine(line, pricesIncludeTax));
  const billCut = billDiscountAmount(lines, billDiscount);
  const items = spreadBillDiscount(lines, billCut, pricesIncludeTax);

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
  const roundOff = round2(grandTotal - payable);

  return {
    items,
    subtotal,
    billDiscountTotal: billCut,
    discountTotal,
    taxableTotal,
    gstTotal,
    cgst,
    sgst,
    igst,
    roundOff,
    grandTotal,
  };
}

/**
 * A GSTIN starts with the two-digit state code of whoever it belongs to, so a
 * customer billing from another state is an inter-state supply. A walk-in with
 * no GSTIN is always local.
 */
function isInterState(customerGstin, shopStateCode) {
  const gstin = String(customerGstin || '').trim();
  if (gstin.length < 2) return false;
  const shop = String(shopStateCode || '').trim();
  if (shop.length < 2) return false;
  return gstin.slice(0, 2) !== shop.slice(0, 2);
}

/**
 * What was actually collected over the counter, and what went on udhaar.
 *
 * Udhaar has to be asked for. The counter either chooses it — `onUdhaar` — or
 * the bill must be covered in full; a split that merely falls short comes back
 * as a `shortfall` for the caller to refuse. That distinction is the whole
 * point: a debt the shop decided to extend is a ledger entry, while a debt
 * arrived at by mistyping 450 as 45 is a hole in the day's cash that nobody
 * notices until the customer denies owing anything.
 *
 * Paying over the total is ordinary — a customer hands over a 500 note for a
 * 420 bill — and the difference is change, not takings. It is trimmed off the
 * recorded split, cash first, so what is stored is what the till kept and the
 * day's cash figure stays exact.
 */
function settlePayment(payment = {}, grandTotal = 0, { onUdhaar = false } = {}) {
  const tendered = {
    cash: Math.max(0, round2(num(payment.cash))),
    upi: Math.max(0, round2(num(payment.upi))),
    card: Math.max(0, round2(num(payment.card))),
  };
  const total = round2(tendered.cash + tendered.upi + tendered.card);
  const shortfall = Math.max(0, round2(grandTotal - total));

  // Change comes out of the drawer, so it comes off cash before anything else.
  let over = Math.max(0, round2(total - grandTotal));
  const kept = { ...tendered };
  for (const mode of ['cash', 'card', 'upi']) {
    if (over <= 0) break;
    const trim = Math.min(kept[mode], over);
    kept[mode] = round2(kept[mode] - trim);
    over = round2(over - trim);
  }

  const amountPaid = round2(kept.cash + kept.upi + kept.card);
  const balanceDue = onUdhaar ? shortfall : 0;

  let status = 'paid';
  if (balanceDue > 0) status = amountPaid > 0 ? 'partial' : 'credit';

  return {
    // `credit` mirrors the balance rather than being typed in: the two must
    // agree or the ledger drifts from the bill.
    payment: { ...kept, credit: balanceDue },
    amountPaid,
    balanceDue,
    /** What is uncollected and was NOT asked for — the caller refuses on this. */
    shortfall: onUdhaar ? 0 : shortfall,
    status,
  };
}

/**
 * The Indian financial year a date falls in, as `2026-27`. Invoice numbers are
 * series'd by it, which is what the GST return expects.
 */
function financialYear(date) {
  const d = date instanceof Date ? date : new Date(`${date}T00:00:00`);
  const year = d.getFullYear();
  // April (month 3) starts the new year.
  const start = d.getMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** `SRH/2026-27/0042` — prefix, series, then the running number. */
function formatInvoiceNo(prefix, fy, seq) {
  return `${prefix || 'SRH'}/${fy}/${String(seq).padStart(4, '0')}`;
}

module.exports = {
  round2,
  computeLine,
  computeInvoiceTotals,
  billDiscountAmount,
  isInterState,
  settlePayment,
  financialYear,
  formatInvoiceNo,
};
