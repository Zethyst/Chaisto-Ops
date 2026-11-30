const mongoose = require('mongoose');

// Hardware does not go off, it gets dropped, bent or sent back — and it is
// one of hundreds of lines, so the item is free text (a SKU or a name) rather
// than a fixed list the way a chai cart's six ingredients could be.
const wastageItemSchema = new mongoose.Schema({
  item: { type: String, required: true, trim: true, maxlength: 80 },
  quantity: { type: Number, required: true, min: 0 },
  unit: { type: String, required: true }, // piece, box, metre, kg, litre, bag
  reason: {
    type: String,
    enum: ['damaged', 'broken', 'rusted', 'expired', 'returned', 'theft', 'other'],
    required: true,
  },
}, { _id: false });

const wastageSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  loggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  loggedByName: { type: String, required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  items: { type: [wastageItemSchema], required: true },
  totalEstimatedLoss: { type: Number, default: 0 }, // in ₹, admin can fill
  notes: { type: String, trim: true, maxlength: 300 },
}, { timestamps: true });

wastageSchema.index({ shopId: 1, date: 1 });

module.exports = mongoose.model('Wastage', wastageSchema);
