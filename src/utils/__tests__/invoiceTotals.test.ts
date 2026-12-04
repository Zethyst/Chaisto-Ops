import { computeInvoiceTotals, billDiscountAmount } from '../invoiceTotals';
import { InvoiceDraftLine } from '../../types';

// The server is authoritative and recomputes everything on save. These tests
// exist because the counter shows its own figures while the customer is still
// standing there — if the two ever disagree, the bill changes after the staff
// member has already said the total out loud.

const server = require('../../../backend/src/utils/invoiceTotals');

const line = (over: Partial<InvoiceDraftLine> = {}): InvoiceDraftLine => ({
  productKey: 'p',
  sku: 'SKU',
  name: 'Item',
  unit: 'piece',
  qty: 1,
  rate: 100,
  discountPct: 0,
  gstRate: 18,
  ...over,
});

const items = [line({ qty: 2, rate: 100 }), line({ qty: 1, rate: 300 })];

describe('bill-level discount', () => {
  it('takes a flat amount off the bill', () => {
    const t = computeInvoiceTotals(items, {
      billDiscount: { type: 'amount', value: 50 },
    });
    expect(t.billDiscountTotal).toBe(50);
    expect(t.grandTotal).toBe(450);
  });

  it('takes a percentage off the bill', () => {
    const t = computeInvoiceTotals(items, {
      billDiscount: { type: 'percent', value: 10 },
    });
    expect(t.billDiscountTotal).toBe(50);
    expect(t.grandTotal).toBe(450);
  });

  it('spreads it pro-rata so each line keeps its own GST', () => {
    const t = computeInvoiceTotals(items, {
      billDiscount: { type: 'amount', value: 50 },
    });
    expect(t.items[0].discount).toBe(20);
    expect(t.items[1].discount).toBe(30);
    expect(Math.round(t.items.reduce((s, i) => s + i.lineTotal, 0))).toBe(
      t.grandTotal,
    );
  });

  it('stacks on top of a discount already given on a line', () => {
    const t = computeInvoiceTotals([line({ rate: 200, discountPct: 10 })], {
      billDiscount: { type: 'amount', value: 20 },
    });
    expect(t.discountTotal).toBe(40);
    expect(t.grandTotal).toBe(160);
  });

  it('never takes a bill below nothing', () => {
    const t = computeInvoiceTotals(items, {
      billDiscount: { type: 'amount', value: 9999 },
    });
    expect(t.grandTotal).toBe(0);
  });

  it('is nothing at all when none was given', () => {
    expect(computeInvoiceTotals(items).billDiscountTotal).toBe(0);
    expect(billDiscountAmount([], null)).toBe(0);
  });
});

describe('agreeing with the server', () => {
  const cases: { name: string; items: InvoiceDraftLine[]; options: any }[] = [
    { name: 'a plain bill', items, options: {} },
    {
      name: 'a flat discount on the bill',
      items,
      options: { billDiscount: { type: 'amount', value: 75 } },
    },
    {
      name: 'a percentage off the bill',
      items,
      options: { billDiscount: { type: 'percent', value: 12.5 } },
    },
    {
      name: 'line discounts and a bill discount together',
      items: [
        line({ qty: 3, rate: 149, discountPct: 5 }),
        line({ qty: 2, rate: 87 }),
      ],
      options: { billDiscount: { type: 'amount', value: 40 } },
    },
    {
      name: 'rates quoted before tax',
      items,
      options: {
        pricesIncludeTax: false,
        billDiscount: { type: 'percent', value: 10 },
      },
    },
    {
      name: 'an inter-state sale',
      items,
      options: {
        interState: true,
        billDiscount: { type: 'amount', value: 30 },
      },
    },
  ];

  it.each(cases)('matches the server on $name', ({ items: rows, options }) => {
    const mine = computeInvoiceTotals(rows, options);
    const theirs = server.computeInvoiceTotals(rows, options);
    expect(mine.grandTotal).toBe(theirs.grandTotal);
    expect(mine.taxableTotal).toBe(theirs.taxableTotal);
    expect(mine.discountTotal).toBe(theirs.discountTotal);
    expect(mine.billDiscountTotal).toBe(theirs.billDiscountTotal);
    expect(mine.cgst).toBe(theirs.cgst);
    expect(mine.sgst).toBe(theirs.sgst);
    expect(mine.igst).toBe(theirs.igst);
  });
});
