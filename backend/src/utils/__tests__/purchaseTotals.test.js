const {
  computePurchaseLine, computePurchaseTotals, movingAverageCost,
} = require('../purchaseTotals');

/**
 * A supplier's bill is the counter's arithmetic run backwards: wholesale quotes
 * ex-GST and adds it at the foot, retail quotes the price of the thing. Both
 * have to total the same when they describe the same money.
 */
describe('computePurchaseTotals — ex-GST wholesale bill', () => {
  it('adds GST on top of the quoted rate', () => {
    const t = computePurchaseTotals([{ name: 'Bolt', qty: 100, rate: 38, gstRate: 18 }]);
    expect(t.subtotal).toBe(3800);
    expect(t.gstTotal).toBe(684);
    expect(t.grandTotal).toBe(4484);
  });

  it('splits GST into CGST and SGST within the state', () => {
    const t = computePurchaseTotals([{ name: 'Bolt', qty: 100, rate: 38, gstRate: 18 }]);
    expect(t.cgst).toBe(342);
    expect(t.sgst).toBe(342);
    expect(t.igst).toBe(0);
  });

  it('charges IGST on an inter-state purchase', () => {
    const t = computePurchaseTotals(
      [{ name: 'Bolt', qty: 100, rate: 38, gstRate: 18 }],
      { interState: true },
    );
    expect(t.igst).toBe(684);
    expect(t.cgst).toBe(0);
    expect(t.sgst).toBe(0);
  });

  it('keeps the taxable value apart from the total, because cost is the taxable value', () => {
    // GST on a purchase is claimed back, so cost of goods is 3800 and not 4484.
    // Counting the gross would understate every margin by the tax rate.
    const t = computePurchaseTotals([{ name: 'Bolt', qty: 100, rate: 38, gstRate: 18 }]);
    expect(t.subtotal).toBe(3800);
    expect(t.grandTotal - t.subtotal).toBe(t.gstTotal);
  });
});

describe('computePurchaseTotals — a bill quoted inclusive of tax', () => {
  it('works the GST back out of the rate', () => {
    const t = computePurchaseTotals(
      [{ name: 'Bolt', qty: 100, rate: 44.84, gstRate: 18 }],
      { costsIncludeTax: true },
    );
    expect(t.subtotal).toBe(3800);
    expect(t.gstTotal).toBe(684);
    expect(t.grandTotal).toBe(4484);
  });

  it('agrees with the ex-GST form of the same bill', () => {
    const exclusive = computePurchaseTotals([{ qty: 10, rate: 100, gstRate: 18, name: 'A' }]);
    const inclusive = computePurchaseTotals(
      [{ qty: 10, rate: 118, gstRate: 18, name: 'A' }],
      { costsIncludeTax: true },
    );
    expect(inclusive.subtotal).toBe(exclusive.subtotal);
    expect(inclusive.grandTotal).toBe(exclusive.grandTotal);
  });

  it('handles a nil-rated purchase without dividing by nothing', () => {
    const t = computePurchaseTotals(
      [{ name: 'Exempt goods', qty: 5, rate: 100, gstRate: 0 }],
      { costsIncludeTax: true },
    );
    expect(t.subtotal).toBe(500);
    expect(t.gstTotal).toBe(0);
    expect(t.grandTotal).toBe(500);
  });

  it('rounds the bill to the rupee and records what it moved', () => {
    const t = computePurchaseTotals([{ name: 'Wire', qty: 3, rate: 33.33, gstRate: 18 }]);
    expect(Number.isInteger(t.grandTotal)).toBe(true);
    expect(t.grandTotal).toBe(Math.round(t.subtotal + t.gstTotal));
    expect(t.roundOff).toBeCloseTo(t.grandTotal - (t.subtotal + t.gstTotal), 2);
  });
});

describe('computePurchaseLine', () => {
  it('refuses a negative quantity or rate rather than crediting the shop', () => {
    const line = computePurchaseLine({ name: 'Bolt', qty: -5, rate: -10, gstRate: 18 }, false);
    expect(line.qty).toBe(0);
    expect(line.rate).toBe(0);
    expect(line.lineTotal).toBe(0);
  });
});

/**
 * Cost of goods needs one cost per product, and a shop buys the same bolt at a
 * different price every few months. A moving average is the figure a shopkeeper
 * means by "what does that cost me", and needs no lot tracking — which this app
 * has nowhere to keep.
 */
describe('movingAverageCost', () => {
  it('blends the arriving price against what is already on the rack', () => {
    expect(movingAverageCost({ stockOnHand: 50, avgCost: 40, qtyIn: 50, unitCostIn: 30 })).toBe(35);
  });

  it('weights by quantity, not by how many times stock arrived', () => {
    // 90 at 40 and 10 at 30 is nearly 40, not 35
    expect(movingAverageCost({ stockOnHand: 90, avgCost: 40, qtyIn: 10, unitCostIn: 30 })).toBe(39);
  });

  it('takes the arriving price outright on a first purchase', () => {
    expect(movingAverageCost({ stockOnHand: 0, avgCost: 0, qtyIn: 10, unitCostIn: 38 })).toBe(38);
  });

  it('takes the arriving price when stock ran out, rather than averaging against nothing', () => {
    expect(movingAverageCost({ stockOnHand: 0, avgCost: 40, qtyIn: 10, unitCostIn: 30 })).toBe(30);
  });

  it('ignores a rack with no cost recorded yet', () => {
    // an item seeded before purchases existed has stock but no cost behind it
    expect(movingAverageCost({ stockOnHand: 20, avgCost: 0, qtyIn: 10, unitCostIn: 30 })).toBe(30);
  });

  it('leaves the cost alone when nothing arrives', () => {
    expect(movingAverageCost({ stockOnHand: 20, avgCost: 37.5, qtyIn: 0, unitCostIn: 99 })).toBe(37.5);
  });

  it('rounds to paise', () => {
    const avg = movingAverageCost({ stockOnHand: 3, avgCost: 10, qtyIn: 4, unitCostIn: 13.33 });
    expect(avg).toBe(Number(avg.toFixed(2)));
  });
});

/**
 * The whole point of the feature: a margin that is true.
 */
describe('margin, end to end', () => {
  it('gives the real margin on a sale once the purchase is recorded', () => {
    const bought = computePurchaseTotals([{ name: 'Bolt', qty: 100, rate: 38, gstRate: 18 }]);
    const unitCost = bought.subtotal / 100;          // 38, net of claimable GST
    const sellInclusive = 50;
    const sellTaxable = sellInclusive / 1.18;        // what the shop keeps

    const margin = ((sellTaxable - unitCost) / sellTaxable) * 100;
    expect(unitCost).toBe(38);
    expect(Math.round(margin)).toBe(10);
    // and the old P&L, with no cost at all, would have called the whole 50 profit
    expect(Math.round(((sellTaxable - 0) / sellTaxable) * 100)).toBe(100);
  });
});
