const express = require('express');
const mongoose = require('mongoose');
const { body, query, validationResult } = require('express-validator');
const Purchase = require('../models/Purchase');
const ShopConfig = require('../models/ShopConfig');
const { InventoryItem, InventoryTransaction } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');
const {
  computePurchaseTotals, movingAverageCost, settlePayment, isInterState, round2,
} = require('../utils/purchaseTotals');

const router = express.Router();

const today = () => new Date().toISOString().slice(0, 10);
const resolveShopId = (req, given) => given || req.user.shopId?.toString();

/**
 * Puts bought stock on the rack and moves the cost average with it.
 *
 * Matched by SKU and silent where there is no match, exactly as a sale is: a
 * shop that tracks stock on half its lines must still be able to record a bill
 * for all of them. The cost written is the taxable value per unit, not what
 * was handed over — GST on a purchase is claimed back, so counting it as cost
 * would understate every margin in the shop by the tax rate.
 */
async function stockIn(purchase, { reverse = false } = {}) {
  const skus = purchase.items.map((i) => i.sku).filter(Boolean);
  if (!skus.length) return;

  const racks = await InventoryItem.find({ shopId: purchase.shopId, sku: { $in: skus } });
  if (!racks.length) return;
  const bySku = new Map(racks.map((r) => [r.sku, r]));

  for (const line of purchase.items) {
    const rack = bySku.get(line.sku);
    if (!rack) continue;

    const qty = Number(line.qty) || 0;
    const unitCost = qty > 0 ? round2(Number(line.taxableValue) / qty) : 0;

    if (reverse) {
      // Cancelling a purchase takes the goods back off the rack. The average it
      // moved is left alone: it is a blend, and un-blending it would need the
      // history of every lot that went into it.
      rack.currentStock = Math.max(0, round2(rack.currentStock - qty));
    } else {
      rack.avgCost = movingAverageCost({
        stockOnHand: rack.currentStock,
        avgCost: rack.avgCost,
        qtyIn: qty,
        unitCostIn: unitCost,
      });
      rack.currentStock = round2(rack.currentStock + qty);
    }
    rack.lastUpdated = new Date();
    await rack.save();

    await InventoryTransaction.create({
      shopId: purchase.shopId,
      itemId: rack._id,
      type: reverse ? 'adjustment' : 'supply',
      quantity: reverse ? -qty : qty,
      notes: `${reverse ? 'Cancelled purchase' : 'Bought in'} from ${purchase.supplier?.name || 'supplier'}`
        + `${purchase.billNo ? ` (bill ${purchase.billNo})` : ''}`,
    });
  }
}

// ─── POST /v1/purchases — record a supplier's bill ───────────────────────────
router.post('/', authenticate, [
  body('items').isArray({ min: 1, max: 200 }).withMessage('Add at least one item'),
  body('items.*.name').isString().trim().isLength({ min: 1, max: 120 }),
  body('items.*.sku').optional().isString().trim().isLength({ max: 40 }),
  body('items.*.qty').isFloat({ gt: 0, max: 1000000 }),
  body('items.*.rate').isFloat({ min: 0, max: 1000000 }),
  body('items.*.gstRate').optional().isFloat({ min: 0, max: 100 }),
  body('items.*.hsn').optional().isString().trim().isLength({ max: 10 }),
  body('supplier.name').isString().trim().isLength({ min: 1, max: 80 }),
  body('supplier.phone').optional().isString().trim().isLength({ max: 20 }),
  body('supplier.gstin').optional().isString().trim().isLength({ max: 20 }),
  body('billNo').optional().isString().trim().isLength({ max: 40 }),
  body('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  body('costsIncludeTax').optional().isBoolean(),
  body('paymentMode').optional().isIn(['cash', 'upi', 'card', 'credit', 'split']),
  body('onCredit').optional().isBoolean(),
  body('notes').optional().isString().trim().isLength({ max: 300 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const shopId = resolveShopId(req, req.body.shopId);
  if (!shopId) return res.status(400).json({ error: 'No shop to record against' });

  const date = req.body.date || today();
  if (date > today()) return res.status(400).json({ error: 'Cannot record a future purchase' });

  try {
    const config = await ShopConfig.findOne({ shopId });
    const costsIncludeTax = req.body.costsIncludeTax === true;
    const interState = isInterState(req.body.supplier?.gstin, config?.stateCode);

    // Totals are never taken from the client — the phone computes the same
    // figures only so the bill can be checked before saving.
    const totals = computePurchaseTotals(req.body.items, { costsIncludeTax, interState });

    // Owing a supplier is normal and is the usual way stock is bought, so it
    // needs no tick: anything left unpaid is simply owed. The counter is the
    // other way round, where an uncovered bill is far more often a typo.
    const onCredit = req.body.onCredit !== false;
    const settled = settlePayment(req.body.payment, totals.grandTotal, { onUdhaar: onCredit });

    if (settled.shortfall > 0) {
      return res.status(400).json({
        error: `₹${settled.shortfall.toFixed(2)} of this bill is unaccounted for.`,
      });
    }

    const purchase = await Purchase.create({
      shopId,
      billNo: req.body.billNo || '',
      date,
      supplier: req.body.supplier,
      items: totals.items,
      costsIncludeTax,
      interState,
      subtotal: totals.subtotal,
      gstTotal: totals.gstTotal,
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
      createdBy: req.user._id,
    });

    await stockIn(purchase);
    res.status(201).json(purchase);
  } catch (err) {
    console.error('[purchases] create failed', err);
    res.status(500).json({ error: 'Could not record the purchase' });
  }
});

// ─── GET /v1/purchases — a month's or a day's bills ──────────────────────────
router.get('/', authenticate, [
  query('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  query('month').optional().matches(/^\d{4}-\d{2}$/),
  query('limit').optional().isInt({ min: 1, max: 500 }),
], async (req, res) => {
  const shopId = resolveShopId(req, req.query.shopId);
  try {
    const find = {};
    if (shopId) find.shopId = shopId;
    if (req.query.date) find.date = req.query.date;
    else if (req.query.month) find.date = { $regex: `^${req.query.month}` };
    if (req.query.owing === 'true') {
      find.balanceDue = { $gt: 0 };
      find.status = { $ne: 'cancelled' };
    }

    const rows = await Purchase.find(find)
      .sort({ date: -1, createdAt: -1 })
      .limit(Number(req.query.limit) || 100);
    res.json(rows);
  } catch (err) {
    console.error('[purchases] list failed', err.message);
    res.status(500).json({ error: 'Could not fetch purchases' });
  }
});

// ─── GET /v1/purchases/payables — what the shop owes, by supplier ────────────
router.get('/payables', authenticate, async (req, res) => {
  const shopId = resolveShopId(req, req.query.shopId);
  try {
    const match = { status: { $ne: 'cancelled' }, balanceDue: { $gt: 0 } };
    if (shopId) match.shopId = new mongoose.Types.ObjectId(shopId);

    const rows = await Purchase.aggregate([
      { $match: match },
      {
        $group: {
          // A supplier is identified by name: a wholesaler is rarely saved with
          // a phone number, and never with a GSTIN on a kacha bill.
          _id: { $toLower: '$supplier.name' },
          supplierName: { $first: '$supplier.name' },
          phone: { $first: '$supplier.phone' },
          owed: { $sum: '$balanceDue' },
          bills: { $sum: 1 },
          oldest: { $min: '$date' },
        },
      },
      { $sort: { owed: -1 } },
    ]);

    res.json({
      suppliers: rows.map((r) => ({ ...r, owed: round2(r.owed) })),
      totalOwed: round2(rows.reduce((s, r) => s + r.owed, 0)),
    });
  } catch (err) {
    console.error('[purchases] payables failed', err.message);
    res.status(500).json({ error: 'Could not work out what is owed' });
  }
});

// ─── GET /v1/purchases/:id ───────────────────────────────────────────────────
router.get('/:id', authenticate, async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    res.json(purchase);
  } catch (err) {
    console.error('[purchases] get failed', err.message);
    res.status(500).json({ error: 'Could not fetch that purchase' });
  }
});

// ─── POST /v1/purchases/:id/settle — paying a supplier ───────────────────────
router.post('/:id/settle', authenticate, [
  body('amount').isFloat({ gt: 0 }),
  body('mode').isIn(['cash', 'upi', 'card']),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (purchase.status === 'cancelled') {
      return res.status(400).json({ error: 'That purchase was cancelled' });
    }
    if (purchase.balanceDue <= 0) {
      return res.status(400).json({ error: 'Nothing is outstanding on that bill' });
    }

    const { mode } = req.body;
    const amount = Math.min(round2(req.body.amount), purchase.balanceDue);
    purchase.payment[mode] = round2((purchase.payment[mode] || 0) + amount);

    const settled = settlePayment(purchase.payment, purchase.grandTotal, { onUdhaar: true });
    purchase.payment = settled.payment;
    purchase.amountPaid = settled.amountPaid;
    purchase.balanceDue = settled.balanceDue;
    purchase.status = settled.status;
    await purchase.save();

    res.json(purchase);
  } catch (err) {
    console.error('[purchases] settle failed', err);
    res.status(500).json({ error: 'Could not record the payment' });
  }
});

// ─── POST /v1/purchases/:id/cancel ───────────────────────────────────────────
// A supplier's bill is ours to correct, so unlike our own invoices it could be
// deleted — but the stock it moved and the GST it claimed both have to unwind,
// and a record of that is worth more than a tidy list.
router.post('/:id/cancel', authenticate, [
  body('reason').isString().trim().isLength({ min: 3, max: 200 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (purchase.status === 'cancelled') {
      return res.status(400).json({ error: 'That purchase is already cancelled' });
    }

    await stockIn(purchase, { reverse: true });
    purchase.status = 'cancelled';
    purchase.cancelledReason = req.body.reason.trim();
    purchase.balanceDue = 0;
    await purchase.save();

    res.json(purchase);
  } catch (err) {
    console.error('[purchases] cancel failed', err);
    res.status(500).json({ error: 'Could not cancel that purchase' });
  }
});

module.exports = router;
