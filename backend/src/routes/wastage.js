const express = require('express');
const { body, validationResult } = require('express-validator');
const Wastage = require('../models/Wastage');
const { authenticate } = require('../middleware/auth');
const { today, daysAgo, yesterday } = require('../utils/date');

const router = express.Router();

// GET /v1/wastage
router.get('/', authenticate, async (req, res) => {
  const { shopId, month } = req.query;
  const filter = {};

  if (req.user.role === 'staff') {
    filter.shopId = req.user.shopId;
  } else if (shopId) {
    filter.shopId = shopId;
  }

  if (month) {
    filter.date = { $gte: `${month}-01`, $lte: `${month}-31` };
  }

  try {
    const wastage = await Wastage.find(filter).sort({ date: -1 }).limit(100);
    res.json(wastage);
  } catch (err) {
    console.error('[wastage] GET / failed', err.message);
    res.status(500).json({ error: 'Could not fetch wastage logs' });
  }
});

// POST /v1/wastage
router.post('/', authenticate, [
  body('shopId').notEmpty().withMessage('Pick a shop to log this wastage against'),
  body('date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date must be YYYY-MM-DD'),
  body('items').isArray({ min: 1 }).withMessage('Log at least one wasted item'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  // Past days are expected — logs are often entered late — but a day that has
  // not happened yet cannot have anything recorded against it
  if (req.body.date > today()) {
    return res.status(400).json({ error: 'Cannot log for a future date' });
  }


  try {
    const wastage = await Wastage.create({
      ...req.body,
      loggedBy: req.user._id,
      loggedByName: req.user.name,
    });
    res.status(201).json(wastage);
  } catch (err) {
    res.status(500).json({ error: 'Could not create wastage log' });
  }
});

// PATCH /v1/wastage/:id/loss — admin sets estimated loss
router.patch('/:id/loss', authenticate, async (req, res) => {
  try {
    const wastage = await Wastage.findByIdAndUpdate(
      req.params.id,
      { totalEstimatedLoss: req.body.totalEstimatedLoss },
      { new: true }
    );
    if (!wastage) return res.status(404).json({ error: 'Wastage log not found' });
    res.json(wastage);
  } catch (err) {
    console.error('[wastage] PATCH /:id/loss failed', err.message);
    res.status(500).json({ error: 'Could not update wastage' });
  }
});

module.exports = router;
