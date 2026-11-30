const express = require('express');
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const { authenticate } = require('../middleware/auth');
const { today, daysAgo, yesterday } = require('../utils/date');

const router = express.Router();

// GET /v1/attendance — list attendance records
router.get('/', authenticate, async (req, res) => {
  const { shopId, employeeId, month } = req.query;
  const filter = {};
  if (shopId) filter.shopId = shopId;
  if (employeeId) filter.employeeId = employeeId;
  if (month) filter.date = { $gte: `${month}-01`, $lte: `${month}-31` };

  try {
    const records = await Attendance.find(filter).sort({ date: -1 }).limit(300);
    res.json(records);
  } catch (err) {
    console.error('[attendance] GET / failed', err.message);
    res.status(500).json({ error: 'Could not fetch attendance' });
  }
});

// GET /v1/attendance/summary — the month, per employee
router.get('/summary', authenticate, async (req, res) => {
  const { shopId, month } = req.query;
  if (!month) return res.status(400).json({ error: 'month (YYYY-MM) required' });

  const filter = { date: { $gte: `${month}-01`, $lte: `${month}-31` } };
  // Mongoose 8 refuses ObjectId without `new`
  if (shopId) filter.shopId = new mongoose.Types.ObjectId(String(shopId));

  try {
    const summary = await Attendance.aggregate([
      { $match: filter },
      {
        $group: {
          _id: '$employeeId',
          employeeName: { $first: '$employeeName' },
          present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
          absent: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
          halfday: { $sum: { $cond: [{ $eq: ['$status', 'halfday'] }, 1, 0] } },
          leave: { $sum: { $cond: [{ $eq: ['$status', 'leave'] }, 1, 0] } },
          total: { $sum: 1 },
        },
      },
      { $sort: { employeeName: 1 } },
    ]);
    res.json(summary);
  } catch (err) {
    console.error('[attendance] summary failed', err);
    res.status(500).json({ error: 'Could not fetch attendance summary' });
  }
});

// POST /v1/attendance — mark attendance
router.post('/', authenticate, [
  body('employeeId').notEmpty().withMessage('Pick an employee'),
  body('date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date must be YYYY-MM-DD'),
  body('status').isIn(['present', 'absent', 'halfday', 'leave']).withMessage('Pick a valid status'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  // Past days are expected — attendance is often entered late — but a day that
  // hasn't happened yet cannot be attended
  if (req.body.date > today()) {
    return res.status(400).json({ error: 'Cannot mark attendance for a future date' });
  }

  try {
    // The name is stamped on the record from the register rather than taken
    // from the request, so a renamed employee cannot leave the two disagreeing.
    const employee = await Employee.findById(req.body.employeeId);
    if (!employee) return res.status(404).json({ error: 'Employee not found' });

    const record = await Attendance.findOneAndUpdate(
      { employeeId: employee._id, date: req.body.date },
      {
        employeeId: employee._id,
        employeeName: employee.name,
        shopId: employee.shopId || req.user.shopId,
        date: req.body.date,
        status: req.body.status,
        leaveType: req.body.leaveType ?? null,
        notes: req.body.notes,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    res.status(201).json(record);
  } catch (err) {
    console.error('[attendance] mark failed', err);
    res.status(500).json({ error: 'Could not mark attendance' });
  }
});

// PATCH /v1/attendance/:id — correct a record
router.patch('/:id', authenticate, async (req, res) => {
  const { status, leaveType, notes } = req.body;
  try {
    const record = await Attendance.findByIdAndUpdate(
      req.params.id,
      { ...(status && { status }), leaveType: leaveType ?? null, ...(notes !== undefined && { notes }) },
      { new: true },
    );
    if (!record) return res.status(404).json({ error: 'Record not found' });
    res.json(record);
  } catch (err) {
    console.error('[attendance] PATCH /:id failed', err.message);
    res.status(500).json({ error: 'Could not update attendance' });
  }
});

module.exports = router;
