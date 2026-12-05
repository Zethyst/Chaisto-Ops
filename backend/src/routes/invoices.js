const express = require('express');
const { body, query, validationResult } = require('express-validator');
const mongoose = require('mongoose');

const Invoice = require('../models/Invoice');
const InvoiceCounter = require('../models/InvoiceCounter');
const ShopConfig = require('../models/ShopConfig');
const { Shop, InventoryItem, InventoryTransaction } = require('../models/Shop');
const notificationService = require('../services/notificationService');
const { crossedLowStock } = require('../utils/stock');
const { authenticate } = require('../middleware/auth');
const {
  computeInvoiceTotals, isInterState, settlePayment,
  financialYear, formatInvoiceNo, round2,
} = require('../utils/invoiceTotals');
const { renderInvoiceHtml } = require('../utils/invoiceHtml');
// One list of the fields a shop is read with, shared with the shops route so
// a field added there cannot go missing from the printed invoice.
const { SHOP_FIELDS } = require('./shops');
const { today, daysAgo, yesterday } = require('../utils/date');

const router = express.Router();

const BRAND = {
  name: 'Shri Ram Hardware',
  addressLine: '14 Old, Katra, Prayagraj - 211002',
  stateCode: '09',
};



/** The shop a request is about, defaulting to the one the account is set to. */
function resolveShopId(req, bodyShopId) {
  return bodyShopId || req.user.shopId?.toString();
}

/** Where this server is reachable, for a link the customer can open. */
function publicBaseUrl(req) {
  return (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

const withPrintUrl = (req, invoice) => {
  const obj = invoice.toObject ? invoice.toObject() : { ...invoice };
  obj.printUrl = `${publicBaseUrl(req)}/v1/invoices/${obj._id}/print?token=${obj.shareToken}`;
  return obj;
};

/**
 * Draws the sold quantity off the rack, where the rack is known.
 *
 * Matched by SKU, and silent when there is no match: the catalogue is the
 * price list and inventory is what is physically counted, and plenty of shops
 * only track the fast-moving half. A sale must never fail because a SKU was
 * not set up in inventory.
 */
async function drawDownStock(invoice, { reverse = false } = {}) {
  const skus = invoice.items.map((i) => i.sku).filter(Boolean);
  if (!skus.length) return;

  const racks = await InventoryItem.find({ shopId: invoice.shopId, sku: { $in: skus } });
  if (!racks.length) return;

  const bySku = new Map(racks.map((r) => [r.sku, r]));
  const wentLow = [];

  for (const line of invoice.items) {
    const rack = bySku.get(line.sku);
    if (!rack) continue;
    const before = rack.currentStock;
    const delta = reverse ? Number(line.qty) : -Number(line.qty);
    rack.currentStock = Math.max(0, round2(rack.currentStock + delta));
    rack.lastUpdated = new Date();
    await rack.save();
    await InventoryTransaction.create({
      shopId: invoice.shopId,
      itemId: rack._id,
      type: reverse ? 'return' : 'sale',
      quantity: delta,
      invoiceId: invoice._id,
      notes: `${reverse ? 'Cancelled' : 'Sold on'} invoice ${invoice.invoiceNo}`,
    });

    // Putting stock back on the rack is never news.
    if (!reverse && crossedLowStock({
      before, after: rack.currentStock, minThreshold: rack.minThreshold,
    })) {
      wentLow.push(rack);
    }
  }

  // Alerts go out after every rack is written, and one failing to send must
  // not cost the shop the stock movement that is already saved.
  for (const rack of wentLow) {
    try {
      await notificationService.notifyLowStock(rack.name, rack.currentStock, rack.unit);
    } catch (err) {
      console.error('[invoices] low-stock alert failed', rack.sku, err.message);
    }
  }
}

/**
 * Stamps each line with what the goods cost, for cost of goods on the P&L.
 *
 * The rack's moving average is the real figure, because it came from supplier
 * bills. The catalogue's `costPrice` is a fallback for a product nobody tracks
 * stock on — better than nothing, and nothing is what there was. A line with
 * neither is left at zero, which overstates margin rather than inventing a cost.
 */
async function stampCosts(shopId, items, config) {
  const skus = items.map((i) => i.sku).filter(Boolean);
  const racks = skus.length
    ? await InventoryItem.find({ shopId, sku: { $in: skus } }).select('sku avgCost')
    : [];
  const costBySku = new Map(racks.map((r) => [r.sku, r.avgCost]));
  const catalogue = new Map((config?.products || []).map((p) => [p.sku, p.costPrice]));

  return items.map((line) => {
    const fromRack = Number(costBySku.get(line.sku)) || 0;
    const fromCatalogue = Number(catalogue.get(line.sku)) || 0;
    return { ...line, costAtSale: round2(fromRack || fromCatalogue || 0) };
  });
}

// ─── POST /v1/invoices — raise a bill ────────────────────────────────────────
router.post('/', authenticate, [
  body('items').isArray({ min: 1, max: 100 }).withMessage('Add at least one item to the bill'),
  body('items.*.name').isString().trim().isLength({ min: 1, max: 120 }),
  body('items.*.sku').isString().trim().isLength({ min: 1, max: 40 }),
  body('items.*.qty').isFloat({ gt: 0, max: 100000 }).withMessage('Quantity must be more than zero'),
  body('items.*.rate').isFloat({ min: 0, max: 1000000 }),
  body('items.*.discountPct').optional().isFloat({ min: 0, max: 100 }),
  body('items.*.gstRate').optional().isFloat({ min: 0, max: 100 }),
  body('items.*.hsn').optional().isString().trim().isLength({ max: 10 }),
  body('customer.name').optional().isString().trim().isLength({ max: 80 }),
  body('customer.phone').optional().isString().trim().isLength({ max: 20 }),
  body('customer.address').optional().isString().trim().isLength({ max: 200 }),
  body('customer.gstin').optional().isString().trim().isLength({ max: 20 }),
  body('notes').optional().isString().trim().isLength({ max: 300 }),
  body('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  body('paymentMode').optional().isIn(['cash', 'upi', 'card', 'credit', 'split']),
  body('onUdhaar').optional().isBoolean(),
  body('clientRef').optional().isString().trim().isLength({ min: 8, max: 64 }),
  body('invoiceNo').optional().isString().trim().isLength({ min: 3, max: 40 }),
  body('billDiscount.type').optional().isIn(['amount', 'percent']),
  body('billDiscount.value').optional().isFloat({ min: 0, max: 1000000 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const shopId = resolveShopId(req, req.body.shopId);
  if (!shopId) return res.status(400).json({ error: 'No shop to bill against' });

  const date = req.body.date || today();
  if (date > today()) return res.status(400).json({ error: 'Cannot bill for a future date' });

  try {
    // A bill raised offline is retried until the server answers, and an answer
    // lost on the way back is indistinguishable from a request that never
    // arrived. Returning the bill that is already saved makes the retry
    // harmless instead of billing the customer twice.
    if (req.body.clientRef) {
      const already = await Invoice.findOne({ clientRef: req.body.clientRef });
      if (already) return res.status(200).json(withPrintUrl(req, already));
    }

    const [shop, config] = await Promise.all([
      Shop.findById(shopId).select('name'),
      ShopConfig.findOne({ shopId }),
    ]);
    if (!shop) return res.status(404).json({ error: 'Shop not found' });

    const pricesIncludeTax = config?.pricesIncludeTax ?? true;
    const stateCode = config?.stateCode || BRAND.stateCode;
    const interState = isInterState(req.body.customer?.gstin, stateCode);

    // Totals are never taken from the client — the phone computes the same
    // figures only so the staff member can see the bill before saving.
    const totals = computeInvoiceTotals(req.body.items, {
      pricesIncludeTax,
      interState,
      billDiscount: req.body.billDiscount,
    });
    // Udhaar is only ever extended on purpose, either by billing to udhaar
    // outright or by ticking it on a split. Anything else short of the total
    // is a slip at the counter and is refused, so a debt is never created by
    // accident.
    const onUdhaar = req.body.onUdhaar === true || req.body.paymentMode === 'credit';
    const settled = settlePayment(req.body.payment, totals.grandTotal, { onUdhaar });

    if (settled.shortfall > 0) {
      return res.status(400).json({
        error: `₹${settled.shortfall.toFixed(2)} short of the bill total. Collect the full amount, or put the rest on udhaar.`,
      });
    }

    const fy = financialYear(date);
    const prefix = config?.invoicePrefix || 'SRH';

    // A phone with no connection takes the next number itself. One person works
    // this counter, so nobody else can have taken it — the server's job is to
    // honour it and move its own series past it, not to hand out a second one.
    let invoiceNo;
    const claimed = typeof req.body.invoiceNo === 'string' ? req.body.invoiceNo.trim() : '';
    if (claimed) {
      const expected = new RegExp(`^${prefix}/${fy}/\\d{4,}$`);
      if (!expected.test(claimed)) {
        return res.status(400).json({ error: `"${claimed}" is not a number in this shop's series` });
      }
      if (await Invoice.exists({ invoiceNo: claimed })) {
        return res.status(409).json({ error: `${claimed} is already saved` });
      }
      invoiceNo = claimed;
      await InvoiceCounter.catchUpTo(shopId, fy, Number(claimed.split('/').pop()));
    } else {
      invoiceNo = formatInvoiceNo(prefix, fy, await InvoiceCounter.next(shopId, fy));
    }

    const invoice = await Invoice.create({
      invoiceNo,
      shopId,
      shopName: shop.name,
      date,
      customer: req.body.customer || {},
      items: await stampCosts(shopId, totals.items, config),
      pricesIncludeTax,
      interState,
      subtotal: totals.subtotal,
      billDiscount: req.body.billDiscount || undefined,
      billDiscountTotal: totals.billDiscountTotal,
      discountTotal: totals.discountTotal,
      taxableTotal: totals.taxableTotal,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      paymentMode: req.body.paymentMode || 'cash',
      payment: settled.payment,
      amountPaid: settled.amountPaid,
      balanceDue: settled.balanceDue,
      status: settled.status,
      notes: req.body.notes || '',
      clientRef: req.body.clientRef || undefined,
      raisedOffline: !!claimed,
    });

    // Stock keeps moving even if the rack is not set up — never fail the sale.
    try {
      await drawDownStock(invoice);
    } catch (err) {
      console.error('[invoices] stock draw-down failed', invoice.invoiceNo, err.message);
    }

    res.status(201).json(withPrintUrl(req, invoice));
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'That invoice number was just taken. Try again.' });
    }
    console.error('[invoices] create failed', err);
    res.status(500).json({ error: 'Could not save the invoice' });
  }
});

// ─── GET /v1/invoices — the day's or month's bills ───────────────────────────
router.get('/', authenticate, [
  query('month').optional().matches(/^\d{4}-\d{2}$/),
  query('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  query('limit').optional().isInt({ min: 1, max: 200 }),
], async (req, res) => {
  const { month, date, from, to, status, q } = req.query;
  const filter = {};

  if (req.query.shopId) filter.shopId = req.query.shopId;

  if (date) filter.date = date;
  else if (month) filter.date = { $gte: `${month}-01`, $lte: `${month}-31` };
  else if (from || to) filter.date = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  if (status) filter.status = status;
  if (q) {
    const safe = String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { invoiceNo: new RegExp(safe, 'i') },
      { 'customer.name': new RegExp(safe, 'i') },
      { 'customer.phone': new RegExp(safe, 'i') },
    ];
  }

  try {
    const invoices = await Invoice.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .limit(Number(req.query.limit) || 100);
    res.json(invoices.map((inv) => withPrintUrl(req, inv)));
  } catch (err) {
    console.error('[invoices] list failed', err);
    res.status(500).json({ error: 'Could not fetch invoices' });
  }
});

// ─── GET /v1/invoices/summary — what the day took ────────────────────────────
// Feeds the day-close screen, which must not ask the staff member to retype
// figures the bills already know.
router.get('/summary', authenticate, async (req, res) => {
  const shopId = resolveShopId(req, req.query.shopId);
  const { month, date } = req.query;
  const match = { status: { $ne: 'cancelled' } };
  if (shopId) match.shopId = new mongoose.Types.ObjectId(shopId);
  if (date) match.date = date;
  else if (month) match.date = { $gte: `${month}-01`, $lte: `${month}-31` };
  else match.date = today();

  try {
    const [totals] = await Invoice.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          invoiceCount: { $sum: 1 },
          invoicedTotal: { $sum: '$grandTotal' },
          taxableTotal: { $sum: '$taxableTotal' },
          gstTotal: { $sum: { $add: ['$cgst', '$sgst', '$igst'] } },
          discountTotal: { $sum: '$discountTotal' },
          cash: { $sum: '$payment.cash' },
          upi: { $sum: '$payment.upi' },
          card: { $sum: '$payment.card' },
          credit: { $sum: '$payment.credit' },
        },
      },
    ]);

    const topProducts = await Invoice.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.sku',
          name: { $first: '$items.name' },
          qty: { $sum: '$items.qty' },
          revenue: { $sum: '$items.lineTotal' },
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
      { $project: { _id: 0, sku: '$_id', name: 1, qty: 1, revenue: 1 } },
    ]);

    res.json({
      invoiceCount: totals?.invoiceCount || 0,
      invoicedTotal: round2(totals?.invoicedTotal || 0),
      taxableTotal: round2(totals?.taxableTotal || 0),
      gstTotal: round2(totals?.gstTotal || 0),
      discountTotal: round2(totals?.discountTotal || 0),
      payments: {
        cash: round2(totals?.cash || 0),
        upi: round2(totals?.upi || 0),
        card: round2(totals?.card || 0),
        credit: round2(totals?.credit || 0),
      },
      topProducts,
    });
  } catch (err) {
    console.error('[invoices] summary failed', err);
    res.status(500).json({ error: 'Could not total the invoices' });
  }
});

// ─── GET /v1/invoices/analytics — how the shop is doing ─────────────────────
// Registered before /:id so "analytics" is not read as an invoice id.
router.get('/analytics', authenticate, async (req, res) => {
  const { shopId, days = 30, month } = req.query;

  const match = { status: { $ne: 'cancelled' } };
  if (shopId) match.shopId = new mongoose.Types.ObjectId(String(shopId));
  if (/^\d{4}-\d{2}$/.test(month || '')) {
    match.date = { $gte: `${month}-01`, $lte: `${month}-31` };
  } else {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (parseInt(days, 10) || 30));
    match.date = { $gte: daysAgo(days) };
  }

  try {
    const [summary] = await Invoice.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          invoiceCount: { $sum: 1 },
          totalRevenue: { $sum: '$grandTotal' },
          taxableTotal: { $sum: '$taxableTotal' },
          gstCollected: { $sum: { $add: ['$cgst', '$sgst', '$igst'] } },
          discountTotal: { $sum: '$discountTotal' },
          totalCash: { $sum: '$payment.cash' },
          totalUPI: { $sum: '$payment.upi' },
          totalCard: { $sum: '$payment.card' },
          creditGiven: { $sum: '$payment.credit' },
        },
      },
    ]);

    // Cost of what sold in the window, off each bill's own lines. The P&L had
    // no cost of goods in it at all and called revenue minus overheads profit.
    const [cost] = await Invoice.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          costOfGoods: { $sum: { $multiply: ['$items.qty', { $ifNull: ['$items.costAtSale', 0] }] } },
          lines: { $sum: 1 },
          linesPriced: {
            $sum: { $cond: [{ $gt: [{ $ifNull: ['$items.costAtSale', 0] }, 0] }, 1, 0] },
          },
        },
      },
    ]);

    const daily = await Invoice.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$date',
          invoices: { $sum: 1 },
          revenue: { $sum: '$grandTotal' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const topProducts = await Invoice.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.sku',
          name: { $first: '$items.name' },
          qty: { $sum: '$items.qty' },
          revenue: { $sum: '$items.lineTotal' },
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
      { $project: { _id: 0, sku: '$_id', name: 1, qty: 1, revenue: 1 } },
    ]);

    // Outstanding udhaar is a balance, not a flow: a debt from six weeks ago is
    // still owed today. Summing it inside the windowed aggregation meant an old
    // debt silently dropped off the dashboard the moment its bill aged past 7 or
    // 30 days, while the customer still owed the money. creditGiven stays
    // windowed — credit *extended* during a period really is a flow.
    const outstandingMatch = { status: { $ne: 'cancelled' }, balanceDue: { $gt: 0 } };
    if (shopId) outstandingMatch.shopId = new mongoose.Types.ObjectId(shopId);
    const [outstanding] = await Invoice.aggregate([
      { $match: outstandingMatch },
      { $group: { _id: null, creditOutstanding: { $sum: '$balanceDue' }, billsOwing: { $sum: 1 } } },
    ]);

    const base = summary || {
      invoiceCount: 0, totalRevenue: 0, taxableTotal: 0, gstCollected: 0,
      discountTotal: 0, totalCash: 0, totalUPI: 0, totalCard: 0,
      creditGiven: 0,
    };

    res.json({
      summary: {
        ...base,
        totalRevenue: round2(base.totalRevenue),
        gstCollected: round2(base.gstCollected),
        discountTotal: round2(base.discountTotal),
        costOfGoods: round2(cost?.costOfGoods || 0),
        grossProfit: round2((base.totalRevenue || 0) - (cost?.costOfGoods || 0)),
        /** How much of what sold had a cost behind it, so a margin can be trusted. */
        costCoverage: { lines: cost?.lines || 0, priced: cost?.linesPriced || 0 },
        creditOutstanding: round2(outstanding?.creditOutstanding || 0),
        /** How many bills that balance is spread across. */
        billsOwing: outstanding?.billsOwing || 0,
        avgInvoiceValue: base.invoiceCount ? round2(base.totalRevenue / base.invoiceCount) : 0,
        /** Days that actually saw a bill — the divisor for a daily average. */
        tradingDays: daily.length,
      },
      daily,
      topProducts,
    });
  } catch (err) {
    console.error('[invoices] analytics failed', err);
    res.status(500).json({ error: 'Could not work out the figures' });
  }
});

// ─── GET /v1/invoices/:id/print — the printable copy ─────────────────────────
//
// Deliberately outside the JSON API's auth: a bill is for the customer as much
// as the shop, and the share token on the invoice is what authorises it. A
// signed-in staff member can also open it with their bearer token.
router.get('/:id/print', async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).type('html').send('<h1>Invoice not found</h1>');

    const token = String(req.query.token || '');
    const tokenOk = token.length > 0 && token === invoice.shareToken;
    if (!tokenOk) {
      // Fall back to a normal signed-in request.
      const header = req.headers.authorization || '';
      if (!header.startsWith('Bearer ')) {
        return res.status(403).type('html').send('<h1>This link is not valid</h1>');
      }
      try {
        require('jsonwebtoken').verify(header.split(' ')[1], process.env.JWT_SECRET);
      } catch (err) {
        console.error('[invoices] GET /:id/print failed', err.message);
        return res.status(403).type('html').send('<h1>This link is not valid</h1>');
      }
    }

    const [shop, config] = await Promise.all([
      Shop.findById(invoice.shopId).select(SHOP_FIELDS),
      ShopConfig.findOne({ shopId: invoice.shopId }),
    ]);

    // The page's two buttons need a script, and helmet's default policy blocks
    // both inline handlers (script-src-attr 'none') and inline blocks. Rather
    // than loosen the policy for the whole app, this one page gets a per-
    // request nonce and a policy of its own, no looser than the default.
    const cspNonce = require('crypto').randomBytes(16).toString('base64');

    // `?embed=1` is the phone asking for the page to turn into a PDF, not to
    // read: no toolbar, no script, and the sheet flat on the paper rather than
    // floating on a grey background with a shadow.
    const embed = req.query.embed === '1';

    res
      .type('html')
      // It carries a customer's name and phone number, so no shared cache keeps it.
      .set('Cache-Control', 'private, no-store')
      .set('Content-Security-Policy', [
        "default-src 'none'",
        `script-src 'nonce-${cspNonce}'`,
        "style-src 'unsafe-inline'",
        // The shop's signature is hosted on Cloudinary, like every other
        // picture the app uploads. Nothing else off-site is allowed.
        "img-src 'self' data: https://res.cloudinary.com",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '))
      .send(renderInvoiceHtml(
        invoice.toObject(), shop || {}, { ...(config ? config.toObject() : {}), cspNonce },
        BRAND, { embed }));
  } catch (err) {
    console.error('[invoices] print failed', err);
    res.status(500).type('html').send('<h1>Could not render this invoice</h1>');
  }
});

/**
 * The customer ledger — udhaar as a shopkeeper thinks of it.
 *
 * A bill knows it is owed ₹294. Nobody asks that. The question is "how much
 * does Ramesh owe", and until this existed the app could not answer it, so
 * udhaar past a dozen debts went back into a notebook.
 *
 * Customers are grouped by phone number, which is the only thing a walk-in
 * reliably gives and is already indexed. A customer with no number falls back
 * to their name, lowercased — imperfect, but it keeps "Ramesh Kumar" on one
 * line instead of one line per bill, and the alternative is leaving them out.
 *
 * Outstanding is deliberately not windowed by date: a debt from six weeks ago
 * is still owed today.
 */
// ─── GET /v1/invoices/customers ───────────────────────────────────
router.get('/customers', authenticate, async (req, res) => {
  const shopId = resolveShopId(req, req.query.shopId);
  try {
    const match = { status: { $ne: 'cancelled' } };
    if (shopId) match.shopId = new mongoose.Types.ObjectId(shopId);
    if (req.query.owing === 'true') match.balanceDue = { $gt: 0 };

    const rows = await Invoice.aggregate([
      { $match: match },
      {
        $group: {
          _id: {
            $cond: [
              { $gt: [{ $strLenCP: { $ifNull: ['$customer.phone', ''] } }, 0] },
              '$customer.phone',
              { $toLower: { $ifNull: ['$customer.name', 'cash customer'] } },
            ],
          },
          name: { $last: '$customer.name' },
          phone: { $last: '$customer.phone' },
          gstin: { $last: '$customer.gstin' },
          bills: { $sum: 1 },
          billed: { $sum: '$grandTotal' },
          outstanding: { $sum: '$balanceDue' },
          lastBill: { $max: '$date' },
          firstBill: { $min: '$date' },
        },
      },
      { $sort: { outstanding: -1, billed: -1 } },
      { $limit: 500 },
    ]);

    const customers = rows.map((r) => ({
      key: r._id,
      name: r.name || 'Cash Customer',
      phone: r.phone || '',
      gstin: r.gstin || '',
      bills: r.bills,
      billed: round2(r.billed),
      outstanding: round2(r.outstanding),
      lastBill: r.lastBill,
      firstBill: r.firstBill,
    }));

    res.json({
      customers,
      totalOutstanding: round2(customers.reduce((sum, c) => sum + c.outstanding, 0)),
      owingCount: customers.filter((c) => c.outstanding > 0).length,
    });
  } catch (err) {
    console.error('[invoices] customers failed', err);
    res.status(500).json({ error: 'Could not build the customer list' });
  }
});

// ─── GET /v1/invoices/customers/:key — one customer's bills ─────────────
// `key` is the phone number where there is one, else the lowercased name, which
// is what the list hands back.
router.get('/customers/:key', authenticate, async (req, res) => {
  const shopId = resolveShopId(req, req.query.shopId);
  const key = String(req.params.key || '').trim();
  if (!key) return res.status(400).json({ error: 'Which customer?' });

  try {
    const find = {
      $or: [
        { 'customer.phone': key },
        { 'customer.phone': { $in: ['', null] }, 'customer.name': new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      ],
    };
    if (shopId) find.shopId = shopId;

    const invoices = await Invoice.find(find).sort({ date: -1, createdAt: -1 }).limit(200);
    const live = invoices.filter((i) => i.status !== 'cancelled');

    res.json({
      key,
      name: live[0]?.customer?.name || invoices[0]?.customer?.name || 'Cash Customer',
      phone: live[0]?.customer?.phone || '',
      bills: live.length,
      billed: round2(live.reduce((s, i) => s + i.grandTotal, 0)),
      outstanding: round2(live.reduce((s, i) => s + (i.balanceDue || 0), 0)),
      invoices: invoices.map((i) => withPrintUrl(req, i)),
    });
  } catch (err) {
    console.error('[invoices] customer detail failed', err);
    res.status(500).json({ error: 'Could not load that customer' });
  }
});

// ─── GET /v1/invoices/:id ────────────────────────────────────────────────────
router.get('/:id', authenticate, async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    res.json(withPrintUrl(req, invoice));
  } catch (err) {
    console.error('[invoices] GET /:id failed', err.message);
    res.status(500).json({ error: 'Could not fetch the invoice' });
  }
});

// ─── POST /v1/invoices/:id/settle — a credit customer pays up ────────────
router.post('/:id/settle', authenticate, [
  body('amount').isFloat({ gt: 0 }),
  body('mode').isIn(['cash', 'upi', 'card']),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    if (invoice.status === 'cancelled') {
      return res.status(400).json({ error: 'That invoice was cancelled' });
    }
    if (invoice.balanceDue <= 0) {
      return res.status(400).json({ error: 'Nothing is outstanding on that invoice' });
    }

    const { mode } = req.body;
    // Never credit more than is owed — the overpayment is change, not a balance.
    const amount = Math.min(round2(req.body.amount), invoice.balanceDue);
    invoice.payment[mode] = round2((invoice.payment[mode] || 0) + amount);

    // The bill was always on udhaar, so settling it keeps whatever is still
    // unpaid as a balance rather than reporting it short.
    const settled = settlePayment(invoice.payment, invoice.grandTotal, { onUdhaar: true });
    invoice.payment = settled.payment;
    invoice.amountPaid = settled.amountPaid;
    invoice.balanceDue = settled.balanceDue;
    invoice.status = settled.status;
    await invoice.save();

    res.json(withPrintUrl(req, invoice));
  } catch (err) {
    console.error('[invoices] settle failed', err);
    res.status(500).json({ error: 'Could not record the payment' });
  }
});

// ─── POST /v1/invoices/:id/cancel ────────────────────────────────────────────
// An invoice is never deleted: GST wants the series gapless, so it keeps its
// number and is marked cancelled, and the stock it moved goes back on the rack.
router.post('/:id/cancel', authenticate, [
  body('reason').isString().trim().isLength({ min: 3, max: 200 })
    .withMessage('Say why this bill is being cancelled'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    if (invoice.status === 'cancelled') {
      return res.status(400).json({ error: 'That invoice is already cancelled' });
    }

    invoice.status = 'cancelled';
    invoice.cancelledAt = new Date();
    invoice.cancelReason = req.body.reason;
    await invoice.save();

    try {
      await drawDownStock(invoice, { reverse: true });
    } catch (err) {
      console.error('[invoices] stock restore failed', invoice.invoiceNo, err.message);
    }


    res.json(withPrintUrl(req, invoice));
  } catch (err) {
    console.error('[invoices] cancel failed', err);
    res.status(500).json({ error: 'Could not cancel the invoice' });
  }
});

module.exports = router;
