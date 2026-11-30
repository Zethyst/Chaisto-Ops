const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema({
  // An employee, not a login — the shop signs in with one shared account.
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  employeeName: { type: String, required: true },
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  status: {
    type: String,
    enum: ['present', 'absent', 'halfday', 'leave'],
    required: true,
  },
  leaveType: {
    type: String,
    enum: ['sick', 'casual', 'unpaid', null],
    default: null,
  },
  notes: { type: String, trim: true, maxlength: 200 },
}, { timestamps: true });

attendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ shopId: 1, date: 1 });

module.exports = mongoose.model('Attendance', attendanceSchema);
