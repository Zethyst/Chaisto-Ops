const mongoose = require('mongoose');

/**
 * One running number per shop per financial year.
 *
 * Invoice numbers have to be gapless and never reused — two staff members
 * billing at the same counter on the same second must not both get 0042. A
 * `findOneAndUpdate` with `$inc` and `upsert` is a single atomic document
 * operation in MongoDB, so the database hands out each number exactly once;
 * counting existing invoices instead would race.
 */
const invoiceCounterSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  /** Indian financial year, as `2026-27`. */
  fy: { type: String, required: true },
  seq: { type: Number, default: 0 },
}, { timestamps: true });

invoiceCounterSchema.index({ shopId: 1, fy: 1 }, { unique: true });

/** Claims the next number in this shop's series for the year. */
invoiceCounterSchema.statics.next = async function (shopId, fy) {
  const doc = await this.findOneAndUpdate(
    { shopId, fy },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return doc.seq;
};

module.exports = mongoose.model('InvoiceCounter', invoiceCounterSchema);
