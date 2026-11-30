const mongoose = require('mongoose');

/**
 * Someone who works at the shop.
 *
 * Deliberately not a `User`: the shop signs in with one shared account, so
 * working here and having a login are different things. An employee record
 * exists so attendance can be marked and pay worked out — it carries no
 * credentials and grants no access.
 */
const employeeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, default: '', trim: true, maxlength: 20 },
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop' },
  shopName: String,
  /** ₹ per month, before any attendance deduction. */
  monthlySalary: { type: Number, default: 0, min: 0 },
  role: { type: String, default: '', trim: true, maxlength: 40 }, // free text: "Counter", "Delivery"
  joinedOn: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  notes: { type: String, default: '', trim: true, maxlength: 300 },
  // Someone who has left keeps their record, so past attendance and pay stay
  // readable; they just stop appearing on the register.
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

employeeSchema.index({ shopId: 1, isActive: 1 });

module.exports = mongoose.model('Employee', employeeSchema);
