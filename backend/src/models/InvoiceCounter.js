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

/**
 * Moves the series up to a number a phone has already issued.
 *
 * One person works this counter, so a phone billing with no connection can
 * take the next number itself and be right. What must not happen is the server
 * handing that number out again when it comes back, so a synced bill drags the
 * counter up behind it. Never downwards: `$max` leaves a counter that has gone
 * further alone.
 */
invoiceCounterSchema.statics.catchUpTo = async function (shopId, fy, seq) {
  const n = Number(seq);
  if (!Number.isFinite(n) || n <= 0) return;
  await this.updateOne(
    { shopId, fy },
    { $max: { seq: Math.floor(n) } },
    { upsert: true, setDefaultsOnInsert: true },
  );
};

module.exports = mongoose.model('InvoiceCounter', invoiceCounterSchema);
