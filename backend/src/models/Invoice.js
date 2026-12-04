const crypto = require('crypto');
const mongoose = require('mongoose');
const { PRODUCT_UNITS } = require('../utils/defaultProducts');

/**
 * A line is a snapshot, not a reference.
 *
 * Name, rate, HSN and GST slab are copied onto the invoice when it is raised
 * and never read back off the catalogue afterwards. A bill is a record of what
 * was charged on the day — re-pricing last month's invoices because the admin
 * put the rate up this morning would make the GST return wrong.
 */
const invoiceLineSchema = new mongoose.Schema({
  sku: { type: String, required: true },
  productKey: { type: String },
  name: { type: String, required: true },
  hsn: { type: String, default: '' },
  unit: { type: String, enum: PRODUCT_UNITS, default: 'piece' },
  qty: { type: Number, required: true, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  discountPct: { type: Number, default: 0, min: 0, max: 100 },
  gstRate: { type: Number, default: 18, min: 0, max: 100 },
  // Server-computed — never trusted from the client
  taxableValue: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 },
  /**
   * What one unit cost the shop, taken off the rack's moving average when the
   * bill was raised. Stamped in rather than looked up later for the same
   * reason as the rate: a supplier's price rise must not rewrite the margin on
   * a sale that has already happened.
   */
  costAtSale: { type: Number, default: 0, min: 0 },
}, { _id: false });

const customerSchema = new mongoose.Schema({
  name: { type: String, default: 'Cash Customer', trim: true },
  phone: { type: String, default: '', trim: true },
  address: { type: String, default: '', trim: true },
  gstin: { type: String, default: '', trim: true, uppercase: true },
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  invoiceNo: { type: String, required: true },
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  shopName: { type: String },
  date: { type: String, required: true }, // YYYY-MM-DD

  customer: { type: customerSchema, default: () => ({}) },
  items: {
    type: [invoiceLineSchema],
    validate: [(v) => v.length > 0, 'An invoice needs at least one item'],
  },

  pricesIncludeTax: { type: Boolean, default: true },
  interState: { type: Boolean, default: false },

  subtotal: { type: Number, default: 0 },
  /**
   * A discount given on the whole bill, as the staff member entered it. The
   * money itself is already spread across the lines (see `spreadBillDiscount`)
   * so the GST is right — this is kept only so the bill can say what was done.
   */
  billDiscount: {
    type: { type: String, enum: ['amount', 'percent'] },
    value: { type: Number, default: 0, min: 0 },
  },
  billDiscountTotal: { type: Number, default: 0 },
  discountTotal: { type: Number, default: 0 },
  taxableTotal: { type: Number, default: 0 },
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
    /** What the customer took away on udhaar. Mirrors `balanceDue` exactly. */
    credit: { type: Number, default: 0, min: 0 },
  },
  amountPaid: { type: Number, default: 0 },
  /**
   * Still owed on this bill. Only a sale the counter deliberately put on
   * udhaar can carry one — a split that merely falls short is refused — so a
   * balance here always means somebody chose to extend credit.
   */
  balanceDue: { type: Number, default: 0 },

  status: {
    type: String,
    enum: ['paid', 'partial', 'credit', 'cancelled'],
    default: 'paid',
  },
  notes: { type: String, default: '' },

  /**
   * Set by the phone for a bill raised with no connection.
   *
   * The queue retries until the server answers, and a reply lost on the way
   * back looks exactly like a request that never arrived — so without this a
   * flaky connection bills the customer twice. Unique and sparse: bills raised
   * online carry nothing here.
   */
  clientRef: { type: String, default: undefined },
  /** True when the bill was written on the phone first and synced afterwards. */
  raisedOffline: { type: Boolean, default: false },

  /**
   * Lets the customer open their own copy without an account. It is a random
   * 24-byte secret rather than the invoice id, because ids are guessable in
   * sequence and a bill carries a name, a phone number and an address.
   */
  shareToken: {
    type: String,
    default: () => crypto.randomBytes(24).toString('hex'),
    index: true,
  },

  // An invoice is never deleted — GST law wants the series gapless. It is
  // cancelled, and keeps its number.
  cancelledAt: { type: Date },
  cancelReason: { type: String },

}, { timestamps: true });

invoiceSchema.index({ shopId: 1, date: -1 });
invoiceSchema.index({ invoiceNo: 1 }, { unique: true });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ 'customer.phone': 1 });
invoiceSchema.index({ clientRef: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Invoice', invoiceSchema);
