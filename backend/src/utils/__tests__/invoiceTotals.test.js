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
  it('marks a fully paid bill paid and leaves no credit', () => {
    const s = settlePayment({ cash: 500, upi: 370 }, 870);
    expect(s.status).toBe('paid');
    expect(s.balanceDue).toBe(0);
    expect(s.payment.credit).toBe(0);
  });

  it('treats whatever is unpaid as credit, whatever the staff member typed', () => {
    const s = settlePayment({ cash: 300, credit: 0 }, 870);
    expect(s.status).toBe('partial');
    expect(s.balanceDue).toBe(570);
    expect(s.payment.credit).toBe(570);
  });

  it('marks a bill with nothing collected as credit', () => {
    const s = settlePayment({}, 870);
    expect(s.status).toBe('credit');
    expect(s.payment.credit).toBe(870);
  });

  it('does not hand back change as negative credit when the customer overpays', () => {
    const s = settlePayment({ cash: 1000 }, 870);
    expect(s.balanceDue).toBe(0);
    expect(s.status).toBe('paid');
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
