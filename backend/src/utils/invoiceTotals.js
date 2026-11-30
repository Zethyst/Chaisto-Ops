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
  const { pricesIncludeTax = true, interState = false } = options;

  const items = rawItems.map((line) => computeLine(line, pricesIncludeTax));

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

/** What has actually been collected, as against what was put on udhaar. */
function settlePayment(payment = {}, grandTotal = 0) {
  const cash = Math.max(0, round2(num(payment.cash)));
  const upi = Math.max(0, round2(num(payment.upi)));
  const card = Math.max(0, round2(num(payment.card)));
  const amountPaid = round2(cash + upi + card);
  // Whatever is still owed is credit, whether or not the staff member typed it
  // into the credit box — the two must agree or the ledger drifts.
  const balanceDue = Math.max(0, round2(grandTotal - amountPaid));

  let status;
  if (balanceDue <= 0) status = 'paid';
  else if (amountPaid > 0) status = 'partial';
  else status = 'credit';

  return {
    payment: { cash, upi, card, credit: balanceDue },
    amountPaid,
    balanceDue,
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
  isInterState,
  settlePayment,
  financialYear,
  formatInvoiceNo,
};
