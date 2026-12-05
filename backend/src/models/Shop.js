const mongoose = require('mongoose');

// ─── Shop ────────────────────────────────────────────────────────────────────
const shopSchema = new mongoose.Schema({
  name: { type: String, required: true },
  location: {
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    address: String,
  },
  staffIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  moderatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isActive: { type: Boolean, default: true },
  // Printed in the invoice header; the shop's config can override the GSTIN.
  phone: { type: String, default: '' },
  gstin: { type: String, default: '', uppercase: true, trim: true },
  /**
   * A scan of the shop's signature or rubber stamp, printed above the
   * "Authorised Signatory" rule on an invoice. Hosted, not stored here — the
   * same Cloudinary folder the product photos go to.
   */
  signatureUrl: { type: String, default: '' },
}, { timestamps: true });

const Shop = mongoose.model('Shop', shopSchema);

// ─── Inventory Item ──────────────────────────────────────────────────────────
const inventoryItemSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  name: { type: String, required: true },
  // Ties the rack to a catalogue product, so an invoice line can draw its
  // stock down by SKU without the two lists having to share ids.
  sku: { type: String, default: '', trim: true, index: true },
  unit: { type: String, required: true }, // piece, box, metre, kg, litre, bag
  currentStock: { type: Number, default: 0, min: 0 },
  minThreshold: { type: Number, default: 0 },
  /**
   * Weighted average cost of what is on the rack, net of claimable GST.
   *
   * Maintained as stock arrives, and stamped onto an invoice line when
   * something sells, so cost of goods is what the shop actually paid rather
   * than a figure an admin typed into the catalogue once and forgot.
   */
  avgCost: { type: Number, default: 0, min: 0 },
  lastUpdated: { type: Date, default: Date.now },
}, { timestamps: true });

const InventoryItem = mongoose.model('InventoryItem', inventoryItemSchema);

// ─── Inventory Transaction ───────────────────────────────────────────────────
const inventoryTransactionSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
  // 'sale' is written automatically when an invoice is raised; 'usage' stays
  // for stock written off by hand.
  type: { type: String, enum: ['supply', 'usage', 'sale', 'return', 'adjustment'], required: true },
  quantity: { type: Number, required: true },
  notes: String,
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' }, // linked to a sale
}, { timestamps: true });

inventoryTransactionSchema.index({ shopId: 1, createdAt: -1 });

const InventoryTransaction = mongoose.model('InventoryTransaction', inventoryTransactionSchema);

module.exports = { Shop, InventoryItem, InventoryTransaction };
