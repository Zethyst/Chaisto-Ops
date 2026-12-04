const express = require('express');
const mongoose = require('mongoose');
const { query, validationResult } = require('express-validator');
const Invoice = require('../models/Invoice');
const Purchase = require('../models/Purchase');
const Expense = require('../models/Expense');
const Wastage = require('../models/Wastage');
const ShopConfig = require('../models/ShopConfig');
const { authenticate } = require('../middleware/auth');
const { round2 } = require('../utils/invoiceTotals');

const router = express.Router();

const today = () => new Date().toISOString().slice(0, 10);
const resolveShopId = (req, given) => given || req.user.shopId?.toString();
const oid = (id) => new mongoose.Types.ObjectId(id);

/**
 * Day close — what came in, what went out, and what should be in the drawer.
 *
 * The P&L had no cost of goods in it at all, because nothing recorded what
 * stock cost: purchases were kept out of the expense categories on the grounds
 * that they belong here, and this did not exist. So "profit" was revenue minus
 * overheads, which for a shop on a quarter margin reads about four times too
 * high.
 *
 * Cost of goods is summed off the invoice lines themselves, from the cost
 * stamped on each when it sold, not from today's purchases: buying fifty
 * thousand rupees of cement on a slow Tuesday is not a fifty thousand rupee
 * loss, it is stock on a rack. That difference is the whole reason the two
 * figures are reported separately here.
 */
// ─── GET /v1/reports/day-close ───────────────────────────────────────────────
router.get('/day-close', authenticate, [
  query('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const shopId = resolveShopId(req, req.query.shopId);
  const date = req.query.date || today();

  try {
    const scope = (extra = {}) => (shopId ? { shopId: oid(shopId), date, ...extra } : { date, ...extra });

    const [[sales], [cogs], [purchases], [expenses], [wastage]] = await Promise.all([
      Invoice.aggregate([
        { $match: scope({ status: { $ne: 'cancelled' } }) },
        {
          $group: {
            _id: null,
            bills: { $sum: 1 },
            billed: { $sum: '$grandTotal' },
            cash: { $sum: '$payment.cash' },
            upi: { $sum: '$payment.upi' },
            card: { $sum: '$payment.card' },
            udhaarGiven: { $sum: '$payment.credit' },
            gstCollected: { $sum: { $add: ['$cgst', '$sgst', '$igst'] } },
            discountGiven: { $sum: '$discountTotal' },
          },
        },
      ]),
      // Cost of what sold today, line by line
      Invoice.aggregate([
        { $match: scope({ status: { $ne: 'cancelled' } }) },
        { $unwind: '$items' },
        {
          $group: {
            _id: null,
            cogs: { $sum: { $multiply: ['$items.qty', { $ifNull: ['$items.costAtSale', 0] }] } },
            linesPriced: {
              $sum: { $cond: [{ $gt: [{ $ifNull: ['$items.costAtSale', 0] }, 0] }, 1, 0] },
            },
            lines: { $sum: 1 },
          },
        },
      ]),
      Purchase.aggregate([
        { $match: scope({ status: { $ne: 'cancelled' } }) },
        {
          $group: {
            _id: null,
            bills: { $sum: 1 },
            bought: { $sum: '$grandTotal' },
            cash: { $sum: '$payment.cash' },
            upi: { $sum: '$payment.upi' },
            card: { $sum: '$payment.card' },
            onCredit: { $sum: '$payment.credit' },
            gstPaid: { $sum: '$gstTotal' },
          },
        },
      ]),
      Expense.aggregate([
        { $match: scope() },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Wastage.aggregate([
        { $match: scope() },
        { $group: { _id: null, total: { $sum: '$totalEstimatedLoss' }, count: { $sum: 1 } } },
      ]),
    ]);

    const s = sales || {};
    const p = purchases || {};
    const c = cogs || {};

    const revenue = round2(s.billed || 0);
    const costOfGoods = round2(c.cogs || 0);
    const overheads = round2(expenses?.total || 0);
    const wasted = round2(wastage?.total || 0);

    // Cash that should be in the drawer, before whatever was there this
    // morning: takings in cash, less anything paid out of it. Expenses have no
    // payment mode on them, so they are assumed to come out of the drawer,
    // which is how a shop actually pays for tea and a tempo.
    const cashIn = round2(s.cash || 0);
    const cashOut = round2((p.cash || 0) + overheads);

    res.json({
      date,
      sales: {
        bills: s.bills || 0,
        billed: revenue,
        collected: round2((s.cash || 0) + (s.upi || 0) + (s.card || 0)),
        cash: round2(s.cash || 0),
        upi: round2(s.upi || 0),
        card: round2(s.card || 0),
        udhaarGiven: round2(s.udhaarGiven || 0),
        gstCollected: round2(s.gstCollected || 0),
        discountGiven: round2(s.discountGiven || 0),
      },
      purchases: {
        bills: p.bills || 0,
        bought: round2(p.bought || 0),
        cash: round2(p.cash || 0),
        upi: round2(p.upi || 0),
        card: round2(p.card || 0),
        onCredit: round2(p.onCredit || 0),
        gstPaid: round2(p.gstPaid || 0),
      },
      costOfGoods,
      /**
       * How much of the day's selling had a cost behind it. A margin worked out
       * from half-priced lines is worse than no margin at all, so the screen
       * says so rather than printing a confident wrong number.
       */
      costCoverage: { lines: c.lines || 0, priced: c.linesPriced || 0 },
      expenses: { total: overheads, count: expenses?.count || 0 },
      wastage: { total: wasted, count: wastage?.count || 0 },
      grossProfit: round2(revenue - costOfGoods),
      grossMarginPct: revenue > 0 ? round2(((revenue - costOfGoods) / revenue) * 100) : 0,
      netProfit: round2(revenue - costOfGoods - overheads - wasted),
      cash: { in: cashIn, out: cashOut, expectedInDrawer: round2(cashIn - cashOut) },
      /** Input GST less output GST — positive means a claim, negative is payable. */
      gstPosition: round2((p.gstPaid || 0) - (s.gstCollected || 0)),
    });
  } catch (err) {
    console.error('[reports] day-close failed', err);
    res.status(500).json({ error: 'Could not build the day close' });
  }
});

/**
 * GSTR-1, as the return actually wants it.
 *
 * Every input was already in the database and nobody could get at it: a CA
 * re-keys this by hand every month off printed bills. B2B is split from B2C by
 * whether the customer gave a GSTIN, which is exactly the test the return
 * uses, and the HSN summary is the part hand-copying gets wrong most often.
 *
 * Cancelled invoices are listed rather than dropped. The series is gapless by
 * design, so a number the return never mentions looks like a missing invoice
 * to anyone checking.
 */
// ─── GET /v1/reports/gstr1 ───────────────────────────────────────────────────
router.get('/gstr1', authenticate, [
  query('month').matches(/^\d{4}-\d{2}$/).withMessage('month must be YYYY-MM'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const shopId = resolveShopId(req, req.query.shopId);
  const { month } = req.query;

  try {
    const find = { date: { $regex: `^${month}` } };
    if (shopId) find.shopId = shopId;

    const [invoices, config] = await Promise.all([
      Invoice.find(find).sort({ invoiceNo: 1 }),
      shopId ? ShopConfig.findOne({ shopId }) : null,
    ]);

    const live = invoices.filter((i) => i.status !== 'cancelled');

    const b2b = [];
    const b2c = [];
    for (const inv of live) {
      const row = {
        invoiceNo: inv.invoiceNo,
        date: inv.date,
        customerName: inv.customer?.name || 'Cash Customer',
        customerGstin: inv.customer?.gstin || '',
        placeOfSupply: inv.interState ? 'Inter-state' : 'Intra-state',
        taxableValue: round2(inv.taxableTotal),
        cgst: round2(inv.cgst),
        sgst: round2(inv.sgst),
        igst: round2(inv.igst),
        total: round2(inv.grandTotal),
      };
      (inv.customer?.gstin ? b2b : b2c).push(row);
    }

    // HSN summary: quantity and value per code per slab, which is the table
    // that has to reconcile against the invoice totals or the return is queried.
    const hsnMap = new Map();
    for (const inv of live) {
      for (const line of inv.items || []) {
        const key = `${line.hsn || 'NA'}|${line.gstRate}|${line.unit}`;
        const row = hsnMap.get(key) || {
          hsn: line.hsn || '',
          gstRate: line.gstRate,
          unit: line.unit,
          qty: 0,
          taxableValue: 0,
          gstAmount: 0,
        };
        row.qty = round2(row.qty + Number(line.qty || 0));
        row.taxableValue = round2(row.taxableValue + Number(line.taxableValue || 0));
        row.gstAmount = round2(row.gstAmount + Number(line.gstAmount || 0));
        hsnMap.set(key, row);
      }
    }

    const totals = live.reduce((acc, i) => ({
      taxableValue: round2(acc.taxableValue + i.taxableTotal),
      cgst: round2(acc.cgst + i.cgst),
      sgst: round2(acc.sgst + i.sgst),
      igst: round2(acc.igst + i.igst),
      grandTotal: round2(acc.grandTotal + i.grandTotal),
    }), { taxableValue: 0, cgst: 0, sgst: 0, igst: 0, grandTotal: 0 });

    res.json({
      month,
      gstin: config?.gstin || '',
      stateCode: config?.stateCode || '',
      invoiceCount: live.length,
      b2b,
      b2c,
      hsnSummary: [...hsnMap.values()].sort((a, b) => b.taxableValue - a.taxableValue),
      cancelled: invoices
        .filter((i) => i.status === 'cancelled')
        .map((i) => ({ invoiceNo: i.invoiceNo, date: i.date, reason: i.cancelledReason || '' })),
      totals,
    });
  } catch (err) {
    console.error('[reports] gstr1 failed', err);
    res.status(500).json({ error: 'Could not build the GST return' });
  }
});

/** Quotes a field for CSV: anything with a comma, quote or newline in it. */
function csvCell(value) {
  const text = value == null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const csvFrom = (headers, rows) =>
  [headers.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');

/**
 * The same return as a CSV a CA can open, which is what actually gets used.
 *
 * Served as a download rather than JSON because the whole point is to hand the
 * file to somebody else. The three tables go in one file separated by headings:
 * a CA opening this in Excel wants the lot in front of them, not three
 * downloads to reconcile by hand.
 */
// ─── GET /v1/reports/gstr1.csv ───────────────────────────────────────────────
router.get('/gstr1.csv', authenticate, [
  query('month').matches(/^\d{4}-\d{2}$/),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const shopId = resolveShopId(req, req.query.shopId);
  const { month } = req.query;

  try {
    const find = { date: { $regex: `^${month}` } };
    if (shopId) find.shopId = shopId;
    const [invoices, config] = await Promise.all([
      Invoice.find(find).sort({ invoiceNo: 1 }),
      shopId ? ShopConfig.findOne({ shopId }) : null,
    ]);
    const live = invoices.filter((i) => i.status !== 'cancelled');

    const invoiceRows = live.map((i) => [
      i.invoiceNo, i.date, i.customer?.name || 'Cash Customer', i.customer?.gstin || '',
      i.customer?.gstin ? 'B2B' : 'B2C', i.interState ? 'Inter-state' : 'Intra-state',
      round2(i.taxableTotal), round2(i.cgst), round2(i.sgst), round2(i.igst),
      round2(i.discountTotal), round2(i.grandTotal),
    ]);

    const hsnMap = new Map();
    for (const inv of live) {
      for (const line of inv.items || []) {
        const key = `${line.hsn || 'NA'}|${line.gstRate}|${line.unit}`;
        const row = hsnMap.get(key)
          || { hsn: line.hsn || '', gstRate: line.gstRate, unit: line.unit, qty: 0, taxable: 0, gst: 0 };
        row.qty = round2(row.qty + Number(line.qty || 0));
        row.taxable = round2(row.taxable + Number(line.taxableValue || 0));
        row.gst = round2(row.gst + Number(line.gstAmount || 0));
        hsnMap.set(key, row);
      }
    }

    const parts = [
      `GSTR-1 workings,${month}`,
      `GSTIN,${csvCell(config?.gstin || '')}`,
      '',
      'INVOICES',
      csvFrom(
        ['Invoice No', 'Date', 'Customer', 'Customer GSTIN', 'Type', 'Place of supply',
          'Taxable value', 'CGST', 'SGST', 'IGST', 'Discount', 'Invoice total'],
        invoiceRows,
      ),
      '',
      'HSN SUMMARY',
      csvFrom(
        ['HSN', 'GST rate %', 'Unit', 'Quantity', 'Taxable value', 'GST amount'],
        [...hsnMap.values()]
          .sort((a, b) => b.taxable - a.taxable)
          .map((r) => [r.hsn, r.gstRate, r.unit, r.qty, r.taxable, r.gst]),
      ),
      '',
      'CANCELLED INVOICES',
      csvFrom(
        ['Invoice No', 'Date', 'Reason'],
        invoices.filter((i) => i.status === 'cancelled')
          .map((i) => [i.invoiceNo, i.date, i.cancelledReason || '']),
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gstr1-${month}.csv"`);
    res.send(parts.join('\n'));
  } catch (err) {
    console.error('[reports] gstr1 csv failed', err);
    res.status(500).json({ error: 'Could not build the CSV' });
  }
});

module.exports = router;
