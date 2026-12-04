const express = require('express');
const { body, validationResult } = require('express-validator');
const { InventoryItem, InventoryTransaction } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');
const notificationService = require('../services/notificationService');

const router = express.Router();

/**
 * What needs buying, with who to buy it from.
 *
 * `minThreshold` was stored on every rack and used only to colour a number
 * amber. The figure a shopkeeper wants is the list: what is short, how much to
 * order, and what it cost last time — which is a thing you can read out over
 * the phone to a supplier.
 */
// ─── GET /inventory/:shopId/reorder ───────────────────────────────
router.get('/:shopId/reorder', authenticate, async (req, res) => {
  try {
    const items = await InventoryItem.find({ shopId: req.params.shopId }).sort({ name: 1 });
    const short = items.filter((i) => i.currentStock <= (i.minThreshold || 0));

    // Who last supplied each of them, so the list can be acted on rather than
    // just read. One query for the lot: a reorder list is not worth N round
    // trips, and a shop with two hundred racks would feel them.
    const Purchase = require('../models/Purchase');
    const skus = short.map((i) => i.sku).filter(Boolean);
    const lastBought = skus.length
      ? await Purchase.aggregate([
        {
          $match: {
            shopId: short[0].shopId,
            status: { $ne: 'cancelled' },
            'items.sku': { $in: skus },
          },
        },
        { $sort: { date: -1 } },
        { $unwind: '$items' },
        { $match: { 'items.sku': { $in: skus } } },
        {
          $group: {
            _id: '$items.sku',
            supplierName: { $first: '$supplier.name' },
            supplierPhone: { $first: '$supplier.phone' },
            lastRate: { $first: '$items.rate' },
            lastDate: { $first: '$date' },
          },
        },
      ])
      : [];
    const bySku = new Map(lastBought.map((r) => [r._id, r]));

    res.json({
      items: short.map((i) => {
        const last = bySku.get(i.sku);
        // Order back up to twice the threshold: enough to clear the warning and
        // leave a buffer, which is what "how many shall I send" usually means.
        const suggestedQty = Math.max(1, Math.ceil(((i.minThreshold || 0) * 2) - i.currentStock));
        return {
          id: i._id,
          name: i.name,
          sku: i.sku,
          unit: i.unit,
          currentStock: i.currentStock,
          minThreshold: i.minThreshold,
          suggestedQty,
          avgCost: i.avgCost || 0,
          lastSupplier: last?.supplierName || '',
          lastSupplierPhone: last?.supplierPhone || '',
          lastRate: last?.lastRate || 0,
          lastBoughtOn: last?.lastDate || '',
          estimatedCost: Math.round(suggestedQty * (last?.lastRate || i.avgCost || 0)),
        };
      }),
      outOfStock: short.filter((i) => i.currentStock <= 0).length,
      totalEstimate: short.reduce((sum, i) => {
        const last = bySku.get(i.sku);
        const qty = Math.max(1, Math.ceil(((i.minThreshold || 0) * 2) - i.currentStock));
        return sum + Math.round(qty * (last?.lastRate || i.avgCost || 0));
      }, 0),
    });
  } catch (err) {
    console.error('[inventory] reorder failed', err);
    res.status(500).json({ error: 'Could not build the reorder list' });
  }
});

// ─── GET /inventory/:shopId ──────────────────────────────────────────────────
router.get('/:shopId', authenticate, async (req, res) => {
  try {
    const items = await InventoryItem.find({ shopId: req.params.shopId }).sort({ name: 1 });
    res.json(items);
  } catch (err) {
    console.error('[inventory] GET /:shopId failed', err.message);
    res.status(500).json({ error: 'Could not fetch inventory' });
  }
});

// ─── POST /inventory (Admin/Moderator only) ───────────────────────────────────
router.post('/', authenticate, [
  body('shopId').notEmpty(),
  body('name').notEmpty().trim(),
  body('unit').notEmpty(),
  body('minThreshold').isNumeric(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const item = await InventoryItem.create({ ...req.body });
    res.status(201).json(item);
  } catch (err) {
    console.error('[inventory] POST / failed', err.message);
    res.status(500).json({ error: 'Could not create inventory item' });
  }
});

// ─── POST /inventory/:id/supply (Record stock delivery) ──────────────────────
router.post('/:id/supply', authenticate, [
  body('quantity').isNumeric().withMessage('Quantity required'),
], async (req, res) => {
  const { quantity, notes } = req.body;
  try {
    const item = await InventoryItem.findByIdAndUpdate(
      req.params.id,
      { $inc: { currentStock: quantity }, lastUpdated: new Date() },
      { new: true }
    );
    if (!item) return res.status(404).json({ error: 'Item not found' });

    await InventoryTransaction.create({
      shopId: item.shopId,
      itemId: item._id,
      type: 'supply',
      quantity,
      notes,
    });

    res.json(item);
  } catch (err) {
    console.error('[inventory] POST /:id/supply failed', err.message);
    res.status(500).json({ error: 'Could not record supply' });
  }
});

// ─── POST /inventory/:id/usage (Record daily usage) ──────────────────────────
router.post('/:id/usage', authenticate, [
  body('quantity').isNumeric(),
], async (req, res) => {
  const { quantity, notes } = req.body;
  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });

    const newStock = item.currentStock - quantity;
    if (newStock < 0) return res.status(400).json({ error: 'Usage exceeds current stock' });

    item.currentStock = newStock;
    item.lastUpdated = new Date();
    await item.save();

    await InventoryTransaction.create({
      shopId: item.shopId,
      itemId: item._id,
      type: 'usage',
      quantity: -quantity,
      notes,
    });

    // Check low stock threshold
    if (newStock <= item.minThreshold) {
      await notificationService.notifyLowStock(item.name, newStock, item.unit);
    }

    res.json(item);
  } catch (err) {
    console.error('[inventory] POST /:id/usage failed', err.message);
    res.status(500).json({ error: 'Could not record usage' });
  }
});

// ─── PATCH /inventory/:id — the reorder level, and a counted correction ─────
// Set from the product itself now that the catalogue and the racks are one
// list. A corrected count is a deliberate adjustment and is logged as one:
// stock that changes with no record is how a shop stops trusting the figure.
router.patch('/:id', authenticate, [
  body('minThreshold').optional().isFloat({ min: 0, max: 100000 }),
  body('currentStock').optional().isFloat({ min: 0, max: 1000000 }),
  body('notes').optional().isString().trim().isLength({ max: 200 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not on any rack' });

    if (req.body.minThreshold != null) item.minThreshold = Number(req.body.minThreshold);

    if (req.body.currentStock != null) {
      const counted = Number(req.body.currentStock);
      const delta = Math.round((counted - item.currentStock) * 100) / 100;
      if (delta !== 0) {
        item.currentStock = counted;
        await InventoryTransaction.create({
          shopId: item.shopId,
          itemId: item._id,
          type: 'adjustment',
          quantity: delta,
          notes: req.body.notes || 'Counted and corrected',
        });
      }
    }

    item.lastUpdated = new Date();
    await item.save();
    res.json(item);
  } catch (err) {
    console.error('[inventory] patch failed', err.message);
    res.status(500).json({ error: 'Could not update that item' });
  }
});

// ─── GET /inventory/:shopId/transactions ─────────────────────────────────────
router.get('/:shopId/transactions', authenticate, async (req, res) => {
  try {
    const txns = await InventoryTransaction.find({ shopId: req.params.shopId })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('itemId', 'name unit')
      .populate('createdBy', 'name');
    res.json(txns);
  } catch (err) {
    console.error('[inventory] GET /:shopId/transactions failed', err.message);
    res.status(500).json({ error: 'Could not fetch transactions' });
  }
});

module.exports = router;
