const mongoose = require('mongoose');
const { PRODUCT_UNITS } = require('../utils/defaultProducts');

/**
 * Stock bought in — the other half of the ledger.
 *
 * Nothing recorded this before. Stock arrived through an inventory `supply`
 * entry that carried a quantity and nothing else, and the expense categories
 * deliberately left purchases out on the grounds that they belong on a
 * day-close report as cost of goods. That report did not exist, so the money
 * a shop spends on its stock was recorded nowhere at all, and the P&L called
 * revenue minus overheads "profit".
 *
 * A purchase is a snapshot of a supplier's bill, in the same way an invoice is
 * a snapshot of ours: the cost of each line is copied in and never read back
 * off the catalogue, because what a thing cost in October is not what it costs
 * today, and last month's margin must not move when a supplier puts a price up.
 */
const purchaseLineSchema = new mongoose.Schema({
  /** Ties the line to a catalogue product and a rack, where one exists. */
  sku: { type: String, default: '', trim: true },
  productKey: { type: String },
  name: { type: String, required: true },
  hsn: { type: String, default: '' },
  unit: { type: String, enum: PRODUCT_UNITS, default: 'piece' },
  qty: { type: Number, required: true, min: 0 },
  /** What one unit cost, before GST. */
  rate: { type: Number, required: true, min: 0 },
  gstRate: { type: Number, default: 18, min: 0, max: 100 },
  // Server-computed — never trusted from the client
  taxableValue: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 },
}, { _id: false });

const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, default: '', trim: true },
  gstin: { type: String, default: '', trim: true, uppercase: true },
}, { _id: false });

const purchaseSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  /** The supplier's own bill number, as printed. Ours would mean nothing here. */
  billNo: { type: String, default: '', trim: true },
  date: { type: String, required: true }, // YYYY-MM-DD

  supplier: { type: supplierSchema, required: true },
  items: {
    type: [purchaseLineSchema],
    validate: [(v) => v.length > 0, 'A purchase needs at least one item'],
  },

  /**
   * Whether the supplier's rates already include GST. Wholesale bills usually
   * quote ex-GST and add it at the foot, which is the opposite of our counter.
   */
  costsIncludeTax: { type: Boolean, default: false },
  interState: { type: Boolean, default: false },

  subtotal: { type: Number, default: 0 },
  /** Input GST. This is what the shop can claim back, and nothing recorded it. */
  gstTotal: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  grandTotal: { type: Number, default: 0 },

  paymentMode: { type: String, enum: ['cash', 'upi', 'card', 'credit', 'split'], default: 'cash' },
  payment: {
    cash: { type: Number, default: 0, min: 0 },
    upi: { type: Number, default: 0, min: 0 },
    card: { type: Number, default: 0, min: 0 },
    /** Taken on credit from the supplier — udhaar in the other direction. */
    credit: { type: Number, default: 0, min: 0 },
  },
  amountPaid: { type: Number, default: 0 },
  /** Owed to the supplier. The mirror of a customer's balance. */
  balanceDue: { type: Number, default: 0 },

  status: {
    type: String,
    enum: ['paid', 'partial', 'credit', 'cancelled'],
    default: 'paid',
  },
  notes: { type: String, default: '' },
  cancelledReason: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

purchaseSchema.index({ shopId: 1, date: -1 });
purchaseSchema.index({ status: 1 });
purchaseSchema.index({ 'supplier.phone': 1 });

module.exports = mongoose.model('Purchase', purchaseSchema);
