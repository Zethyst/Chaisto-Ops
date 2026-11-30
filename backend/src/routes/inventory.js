const express = require('express');
const { body, validationResult } = require('express-validator');
const { InventoryItem, InventoryTransaction } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');
const notificationService = require('../services/notificationService');

const router = express.Router();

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
