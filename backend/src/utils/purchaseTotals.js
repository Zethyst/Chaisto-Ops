const { round2, isInterState, settlePayment } = require('./invoiceTotals');

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * GST maths for a supplier's bill.
 *
 * It is the counter's arithmetic run the other way round. Our rates include
 * GST because a customer asks the price of a thing, not the price plus tax; a
 * wholesale bill almost always quotes ex-GST and adds it at the foot. Both
 * have to work, so `costsIncludeTax` says which kind of bill is being entered.
 *
 * The taxable value matters beyond the total: it is the cost that belongs in
 * cost of goods, because the GST on a purchase is claimed back rather than
 * spent. Treating the gross as cost would understate every margin in the shop
 * by the tax rate.
 */
function computePurchaseLine(line, costsIncludeTax) {
  const qty = Math.max(0, num(line.qty));
  const rate = Math.max(0, num(line.rate));
  const gstRate = Math.max(0, num(line.gstRate));

  const gross = round2(qty * rate);
  const taxableValue = costsIncludeTax
    ? round2(gross / (1 + gstRate / 100))
    : gross;
  const gstAmount = round2(taxableValue * (gstRate / 100));

  return {
    ...line,
    qty,
    rate,
    gstRate,
    taxableValue,
    gstAmount,
    lineTotal: round2(taxableValue + gstAmount),
  };
}

/**
 * Totals a supplier's bill.
 *
 * Inter-state purchases carry IGST instead of CGST plus SGST, decided by the
 * supplier's GSTIN against our own state code — the same test as a sale, with
 * the parties swapped.
 */
function computePurchaseTotals(rawItems = [], options = {}) {
  const { costsIncludeTax = false, interState = false } = options;

  const items = rawItems.map((line) => computePurchaseLine(line, costsIncludeTax));

  const subtotal = round2(items.reduce((s, i) => s + i.taxableValue, 0));
  const gstTotal = round2(items.reduce((s, i) => s + i.gstAmount, 0));
  const beforeRounding = round2(subtotal + gstTotal);
  const grandTotal = Math.round(beforeRounding);
  const roundOff = round2(grandTotal - beforeRounding);

  return {
    items,
    subtotal,
    gstTotal,
    cgst: interState ? 0 : round2(gstTotal / 2),
    sgst: interState ? 0 : round2(gstTotal / 2),
    igst: interState ? gstTotal : 0,
    roundOff,
    grandTotal,
  };
}

/**
 * The new weighted average cost of a rack after stock arrives on it.
 *
 * Cost of goods needs one number per product, and a shop buys the same bolt at
 * a different price every few months. A moving average is what a counter can
 * actually reason about — it is the figure a shopkeeper means by "what does
 * that cost me" — and unlike FIFO it needs no lot tracking, which this app has
 * nowhere to put.
 *
 * Stock that has gone negative or missing is treated as nothing on the rack,
 * so the arriving price simply becomes the cost rather than skewing an average
 * against a quantity that is not there.
 */
function movingAverageCost({ stockOnHand = 0, avgCost = 0, qtyIn = 0, unitCostIn = 0 }) {
  const onHand = Math.max(0, num(stockOnHand));
  const held = Math.max(0, num(avgCost));
  const arriving = Math.max(0, num(qtyIn));
  const price = Math.max(0, num(unitCostIn));

  if (arriving <= 0) return round2(held);
  if (onHand <= 0 || held <= 0) return round2(price);

  return round2(((onHand * held) + (arriving * price)) / (onHand + arriving));
}

module.exports = {
  computePurchaseLine,
  computePurchaseTotals,
  movingAverageCost,
  // re-exported so a purchase settles by exactly the rule a sale does
  settlePayment,
  isInterState,
  round2,
};
