const {
  computeInvoiceTotals,
  isInterState,
  settlePayment,
  financialYear,
  formatInvoiceNo,
} = require('../invoiceTotals');

const line = (over = {}) => ({ qty: 1, rate: 100, discountPct: 0, gstRate: 18, ...over });

describe('computeInvoiceTotals — tax-inclusive counter rates', () => {
  it('works the GST backwards out of the quoted rate', () => {
    const t = computeInvoiceTotals([line({ rate: 118 })], { pricesIncludeTax: true });
    expect(t.taxableTotal).toBe(100);
    expect(t.gstTotal).toBe(18);
    // The customer still pays the rate they were quoted.
    expect(t.grandTotal).toBe(118);
  });

  it('splits GST half and half for a sale inside the state', () => {
    const t = computeInvoiceTotals([line({ rate: 118 })], { pricesIncludeTax: true, interState: false });
    expect(t.cgst).toBe(9);
    expect(t.sgst).toBe(9);
    expect(t.igst).toBe(0);
  });

  it('puts the whole lot in IGST for a sale across a state line', () => {
    const t = computeInvoiceTotals([line({ rate: 118 })], { pricesIncludeTax: true, interState: true });
    expect(t.igst).toBe(18);
    expect(t.cgst).toBe(0);
    expect(t.sgst).toBe(0);
  });

  it('never loses an odd paisa when halving the GST', () => {
    // 18% of this nets a GST that does not halve cleanly.
    const t = computeInvoiceTotals([line({ rate: 111, qty: 3 })], { pricesIncludeTax: true });
    expect(t.cgst + t.sgst).toBeCloseTo(t.gstTotal, 2);
  });

  it('discounts before tax, not after', () => {
    const t = computeInvoiceTotals([line({ rate: 118, discountPct: 50 })], { pricesIncludeTax: true });
    expect(t.discountTotal).toBe(59);
    expect(t.grandTotal).toBe(59);
    expect(t.taxableTotal).toBe(50);
  });

  it('carries the rupee rounding as an explicit round-off', () => {
    const t = computeInvoiceTotals([line({ rate: 15 })], { pricesIncludeTax: true });
    expect(t.grandTotal).toBe(15);
    expect(t.taxableTotal + t.cgst + t.sgst + t.roundOff).toBeCloseTo(t.grandTotal, 2);
  });

  it('totals several lines on different GST slabs', () => {
    const t = computeInvoiceTotals([
      line({ rate: 110, gstRate: 12 }),   // LED bulb
      line({ rate: 420, gstRate: 28 }),   // cement
      line({ rate: 85, gstRate: 18, qty: 4 }), // pipe, 4 metres
    ], { pricesIncludeTax: true });
    expect(t.subtotal).toBe(870);
    expect(t.grandTotal).toBe(870);
    expect(t.taxableTotal + t.gstTotal).toBeCloseTo(870, 2);
  });
});

describe('computeInvoiceTotals — rates quoted before tax', () => {
  it('adds the GST on top', () => {
    const t = computeInvoiceTotals([line({ rate: 100 })], { pricesIncludeTax: false });
    expect(t.taxableTotal).toBe(100);
    expect(t.gstTotal).toBe(18);
    expect(t.grandTotal).toBe(118);
  });
});

describe('computeInvoiceTotals — bad input', () => {
  it('treats a missing or negative quantity as nothing sold', () => {
    const t = computeInvoiceTotals([line({ qty: -5 }), line({ qty: undefined })], {});
    expect(t.grandTotal).toBe(0);
  });

  it('caps a discount at the whole line', () => {
    const t = computeInvoiceTotals([line({ rate: 100, discountPct: 500 })], {});
    expect(t.grandTotal).toBe(0);
    expect(t.discountTotal).toBe(100);
  });

  it('totals an empty cart to zero rather than NaN', () => {
    const t = computeInvoiceTotals([], {});
    expect(t.grandTotal).toBe(0);
    expect(t.taxableTotal).toBe(0);
  });
});

describe('isInterState', () => {
  it('reads the state off the front of the customer GSTIN', () => {
    expect(isInterState('09ABCDE1234F1Z5', '09')).toBe(false);
    expect(isInterState('27ABCDE1234F1Z5', '09')).toBe(true);
  });

  it('treats a walk-in with no GSTIN as a local sale', () => {
    expect(isInterState('', '09')).toBe(false);
    expect(isInterState(undefined, '09')).toBe(false);
  });

  it('stays local when the shop has not set its own state code', () => {
    expect(isInterState('27ABCDE1234F1Z5', '')).toBe(false);
  });
});

describe('settlePayment', () => {
  it('marks a fully paid bill paid', () => {
    const s = settlePayment({ cash: 500, upi: 370 }, 870);
    expect(s.status).toBe('paid');
    expect(s.shortfall).toBe(0);
    expect(s.amountPaid).toBe(870);
  });

  it('reports a shortfall rather than quietly booking a debt', () => {
    // The shop does not sell on credit, so an underpaid bill is a mistake the
    // caller has to refuse — not a balance to carry.
    const s = settlePayment({ cash: 300 }, 870);
    expect(s.shortfall).toBe(570);
  });

  it('reports the whole bill as short when nothing was collected', () => {
    expect(settlePayment({}, 870).shortfall).toBe(870);
  });

  it('keeps change out of the takings when the customer overpays', () => {
    // A 500 note against a 420 bill is 80 of change, not 80 of revenue.
    const s = settlePayment({ cash: 500 }, 420);
    expect(s.amountPaid).toBe(420);
    expect(s.payment.cash).toBe(420);
    expect(s.shortfall).toBe(0);
  });

  it('takes the change out of cash before the cashless parts', () => {
    // Change comes out of the drawer, so a card payment is never trimmed while
    // there is cash on the counter to give back from.
    const s = settlePayment({ cash: 200, card: 300 }, 420);
    expect(s.payment.card).toBe(300);
    expect(s.payment.cash).toBe(120);
    expect(s.amountPaid).toBe(420);
  });
});

describe('bill-level discount', () => {
  const items = [
    { qty: 2, rate: 100, gstRate: 18 },
    { qty: 1, rate: 300, gstRate: 18 },
  ];

  it('takes a flat amount off the bill', () => {
    const t = computeInvoiceTotals(items, {
      pricesIncludeTax: true,
      billDiscount: { type: 'amount', value: 50 },
    });
    expect(t.billDiscountTotal).toBe(50);
    expect(t.discountTotal).toBe(50);
    // 500 gross less 50 is 450, rounded to the rupee
    expect(t.grandTotal).toBe(450);
  });

  it('takes a percentage off the bill', () => {
    const t = computeInvoiceTotals(items, {
      pricesIncludeTax: true,
      billDiscount: { type: 'percent', value: 10 },
    });
    expect(t.billDiscountTotal).toBe(50);
    expect(t.grandTotal).toBe(450);
  });

  it('spreads the discount across lines so the GST still adds up', () => {
    const t = computeInvoiceTotals(items, {
      pricesIncludeTax: true,
      billDiscount: { type: 'amount', value: 50 },
    });
    const lineSum = t.items.reduce((sum, i) => sum + i.lineTotal, 0);
    expect(Math.round(lineSum)).toBe(t.grandTotal);
    // Pro-rata: the 200 line gives up 20, the 300 line gives up 30
    expect(t.items[0].discount).toBe(20);
    expect(t.items[1].discount).toBe(30);
  });

  it('stacks on top of a discount already given on a line', () => {
    const t = computeInvoiceTotals(
      [{ qty: 1, rate: 200, gstRate: 18, discountPct: 10 }],
      { pricesIncludeTax: true, billDiscount: { type: 'amount', value: 20 } },
    );
    // 20 off the line, then 20 off the bill, leaves 160
    expect(t.discountTotal).toBe(40);
    expect(t.grandTotal).toBe(160);
  });

  it('never discounts a bill below nothing', () => {
    const t = computeInvoiceTotals(items, {
      pricesIncludeTax: true,
      billDiscount: { type: 'amount', value: 9999 },
    });
    expect(t.grandTotal).toBe(0);
    expect(t.billDiscountTotal).toBe(500);
  });
});

describe('financialYear', () => {
  it('starts the series in April', () => {
    expect(financialYear('2026-04-01')).toBe('2026-27');
    expect(financialYear('2027-03-31')).toBe('2026-27');
  });

  it('keeps January to March in the year that began the previous April', () => {
    expect(financialYear('2026-01-15')).toBe('2025-26');
  });

  it('rolls the century over cleanly', () => {
    expect(financialYear('2099-05-01')).toBe('2099-00');
  });
});

describe('formatInvoiceNo', () => {
  it('pads the running number', () => {
    expect(formatInvoiceNo('SRH', '2026-27', 42)).toBe('SRH/2026-27/0042');
  });

  it('falls back to the brand prefix', () => {
    expect(formatInvoiceNo('', '2026-27', 1)).toBe('SRH/2026-27/0001');
  });
});
