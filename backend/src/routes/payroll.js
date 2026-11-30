const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Days in the calendar month a `YYYY-MM` names. */
function daysInMonth(month) {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
}

/**
 * What a month's attendance does to a monthly salary.
 *
 * A salary is quoted per month, so a day is worth a calendar day's share of
 * it. An absence costs a day; a half day costs half. Sick and casual leave are
 * paid, which is the point of calling them leave rather than absence — only
 * leave explicitly marked unpaid is deducted.
 *
 * Days with no record at all are not deducted: a blank is "nobody marked it",
 * not "they did not turn up", and docking pay for a gap in the register would
 * punish the person who forgot to fill it in.
 */
function payFor(monthlySalary, records, month) {
  const dayRate = monthlySalary > 0 ? monthlySalary / daysInMonth(month) : 0;

  const counts = { present: 0, absent: 0, halfday: 0, leave: 0, unpaidLeave: 0 };
  for (const record of records) {
    if (record.status === 'leave') {
      counts.leave += 1;
      if (record.leaveType === 'unpaid') counts.unpaidLeave += 1;
    } else if (counts[record.status] !== undefined) {
      counts[record.status] += 1;
    }
  }

  const deductedDays = counts.absent + counts.unpaidLeave + counts.halfday * 0.5;
  const deduction = round2(deductedDays * dayRate);

  return {
    presentDays: counts.present,
    halfdayDays: counts.halfday,
    leaveDays: counts.leave,
    unpaidLeaveDays: counts.unpaidLeave,
    absentDays: counts.absent,
    daysRecorded: records.length,
    dayRate: round2(dayRate),
    deductedDays: round2(deductedDays),
    deduction,
    totalPay: round2(Math.max(0, monthlySalary - deduction)),
  };
}

// ─── GET /v1/payroll?month=YYYY-MM ───────────────────────────────────────────
router.get('/', authenticate, async (req, res) => {
  const { month, shopId } = req.query;
  if (!/^\d{4}-\d{2}$/.test(month || '')) {
    return res.status(400).json({ error: 'month (YYYY-MM) required' });
  }

  try {
    const employeeFilter = { isActive: true };
    if (shopId) employeeFilter.shopId = new mongoose.Types.ObjectId(String(shopId));
    const employees = await Employee.find(employeeFilter).sort({ name: 1 });

    const attendance = await Attendance.find({
      employeeId: { $in: employees.map((e) => e._id) },
      date: { $gte: `${month}-01`, $lte: `${month}-31` },
    });

    const byEmployee = new Map();
    for (const record of attendance) {
      const key = record.employeeId.toString();
      if (!byEmployee.has(key)) byEmployee.set(key, []);
      byEmployee.get(key).push(record);
    }

    const payroll = employees.map((employee) => {
      const baseSalary = employee.monthlySalary || 0;
      const records = byEmployee.get(employee._id.toString()) || [];
      return {
        employeeId: employee._id,
        employeeName: employee.name,
        role: employee.role,
        shopName: employee.shopName,
        baseSalary,
        month,
        ...payFor(baseSalary, records, month),
      };
    });

    res.json(payroll);
  } catch (err) {
    console.error('[payroll] failed', err);
    res.status(500).json({ error: 'Could not work out the payroll' });
  }
});

module.exports = router;
module.exports.payFor = payFor;
module.exports.daysInMonth = daysInMonth;
