const express = require('express');
const { body, validationResult } = require('express-validator');
const Employee = require('../models/Employee');
const { Shop } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ─── GET /v1/employees ───────────────────────────────────────────────────────
router.get('/', authenticate, async (req, res) => {
  const filter = {};
  if (req.query.shopId) filter.shopId = req.query.shopId;
  // Someone who has left is kept on record but off the register by default.
  if (req.query.includeInactive !== 'true') filter.isActive = true;

  try {
    const employees = await Employee.find(filter).sort({ isActive: -1, name: 1 });
    res.json(employees);
  } catch (err) {
    console.error('[employees] GET / failed', err.message);
    res.status(500).json({ error: 'Could not fetch the employee list' });
  }
});

// ─── POST /v1/employees ──────────────────────────────────────────────────────
router.post('/', authenticate, [
  body('name').trim().isLength({ min: 1, max: 80 }).withMessage('Name required'),
  body('phone').optional().isString().trim().isLength({ max: 20 }),
  body('monthlySalary').optional().isFloat({ min: 0, max: 10000000 }),
  body('role').optional().isString().trim().isLength({ max: 40 }),
  body('joinedOn').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const shopId = req.body.shopId || req.user.shopId;
    const shop = shopId ? await Shop.findById(shopId).select('name') : null;

    const employee = await Employee.create({
      ...req.body,
      shopId: shopId || undefined,
      shopName: shop?.name,
    });
    res.status(201).json(employee);
  } catch (err) {
    console.error('[employees] create failed', err);
    res.status(500).json({ error: 'Could not add this employee' });
  }
});

// ─── PATCH /v1/employees/:id ─────────────────────────────────────────────────
router.patch('/:id', authenticate, [
  body('name').optional().trim().isLength({ min: 1, max: 80 }),
  body('phone').optional().isString().trim().isLength({ max: 20 }),
  body('monthlySalary').optional().isFloat({ min: 0, max: 10000000 }),
  body('role').optional().isString().trim().isLength({ max: 40 }),
  body('isActive').optional().isBoolean(),
  body('notes').optional().isString().trim().isLength({ max: 300 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const employee = await Employee.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!employee) return res.status(404).json({ error: 'Employee not found' });
    res.json(employee);
  } catch (err) {
    console.error('[employees] PATCH /:id failed', err.message);
    res.status(500).json({ error: 'Could not update this employee' });
  }
});

module.exports = router;
