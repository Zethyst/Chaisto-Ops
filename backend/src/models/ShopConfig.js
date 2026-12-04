const mongoose = require('mongoose');
const {
  DEFAULT_PRODUCTS, PRODUCT_UNITS, PRODUCT_CATEGORIES,
} = require('../utils/defaultProducts');

// A pack size a product is sold in (loose / box of 100, per metre / full
// length). stockFactor is how much of the product's stock unit one of these
// consumes, so loose sales still reconcile against a single count on the rack.
const productVariantSchema = new mongoose.Schema({
  key: { type: String, required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  stockFactor: { type: Number, default: 1, min: 0 },
  sku: { type: String },
}, { _id: false });

const productSchema = new mongoose.Schema({
  key: { type: String, required: true },
  sku: { type: String, required: true },
  name: { type: String, required: true },
  hsn: { type: String, default: '' },
  unit: { type: String, enum: PRODUCT_UNITS, default: 'piece' },
  category: { type: String, enum: PRODUCT_CATEGORIES, default: 'other' },
  price: { type: Number, required: true, min: 0 },
  costPrice: { type: Number, min: 0 },
  /**
   * The rate a contractor pays, where it differs from the counter rate.
   *
   * Hardware shops run two prices: one for the walk-in who wants four screws
   * and one for the mason buying for a site. The counter had per-line rate
   * overrides, which meant typing the trade rate from memory on every line.
   * Zero or unset means there is no separate rate and the counter rate stands.
   */
  contractorPrice: { type: Number, min: 0, default: 0 },
  gstRate: { type: Number, default: 18, min: 0, max: 100 },
  active: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
  isDefault: { type: Boolean, default: false },
  notes: { type: String, default: '' },
  // Cloudinary URL of a photo of the product, for recognition on the counter
  imageUrl: { type: String, default: '' },
  // When non-empty the product sells per pack size and `price` is the base rate
  variants: { type: [productVariantSchema], default: undefined },
  // Explicitly false when an admin chose a single rate for a product that would
  // otherwise default to pack sizes — keeps the backfill from undoing it
  varianted: { type: Boolean, default: undefined },
}, { _id: false });

const shopConfigSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },

  // Invoicing
  /** Counter rates already include GST — the usual retail case. */
  pricesIncludeTax: { type: Boolean, default: true },
  gstin: { type: String, default: '' },
  invoicePrefix: { type: String, default: 'SRH' },
  invoiceFooter: { type: String, default: 'Goods once sold will not be taken back. Subject to Prayagraj jurisdiction.' },
  /** Two-digit GST state code the shop supplies from — 09 is Uttar Pradesh. */
  stateCode: { type: String, default: '09' },

  // Catalogue
  products: { type: [productSchema], default: DEFAULT_PRODUCTS },
  /**
   * Set the first time a shop saves a catalogue of its own.
   *
   * The sample products are a starting point, not a floor. Once a shop has
   * curated its list — added its real stock, cleared what it does not sell —
   * nothing may push the samples back into it, or a shop that deliberately
   * removed "Cement (50kg bag)" finds it on the counter again tomorrow.
   */
  catalogueCurated: { type: Boolean, default: false },

}, { timestamps: true });

module.exports = mongoose.model('ShopConfig', shopConfigSchema);
module.exports.DEFAULT_PRODUCTS = DEFAULT_PRODUCTS;
