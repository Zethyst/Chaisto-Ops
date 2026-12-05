const express = require('express');
const { body, validationResult } = require('express-validator');
const ShopConfig = require('../models/ShopConfig');
const { InventoryItem } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

/**
 * The catalogue and the stock on the racks, as one list.
 *
 * They were two: a product in `ShopConfig.products` carried its price, and an
 * `InventoryItem` carried its count, tied together by nothing but a matching
 * SKU. Two screens, two lists to keep straight, and a product could exist with
 * no rack or a rack with no product and neither screen would say so.
 *
 * They stay two collections, because they change at completely different
 * rates: a price list is edited a few times a month, while a stock count moves
 * on every sale. Writing both into one document would mean every sale rewrites
 * the price list the counter has cached. So the seam stays, and this is what
 * makes it invisible — every product is given its rack, every orphan rack is
 * cleared, and the two are handed to the app as one list of products that
 * happen to know their own stock.
 */
async function syncRacks(shopId, products = []) {
  const withSku = products.filter((p) => p.sku);
  const skus = withSku.map((p) => p.sku);

  const racks = await InventoryItem.find({ shopId }).select('sku');
  const haveSku = new Set(racks.map((r) => r.sku));

  const missing = withSku.filter((p) => !haveSku.has(p.sku));
  if (missing.length) {
    await InventoryItem.insertMany(missing.map((p) => ({
      shopId,
      name: p.name,
      sku: p.sku,
      unit: p.unit || 'piece',
      // Nothing is on the rack until somebody says so: a count invented here
      // would be a number the shopkeeper never counted.
      currentStock: 0,
      minThreshold: 5,
    })));
  }

  // A product deleted from the catalogue takes its rack with it. The
  // transactions it moved stay, because they are history.
  const orphans = racks.filter((r) => r.sku && !skus.includes(r.sku));
  if (orphans.length) {
    await InventoryItem.deleteMany({ _id: { $in: orphans.map((o) => o._id) } });
  }

  return { added: missing.length, removed: orphans.length };
}

/** The catalogue with each product's stock folded in, by SKU. */
async function withStock(shopId, config) {
  const plain = config.toObject ? config.toObject() : { ...config };
  const racks = await InventoryItem.find({ shopId }).select('sku currentStock minThreshold avgCost');
  // `_id` rides along so the catalogue can call the stock routes directly
  const bySku = new Map(racks.map((r) => [r.sku, r]));

  plain.products = (plain.products || []).map((p) => {
    const rack = bySku.get(p.sku);
    return {
      ...p,
      currentStock: rack?.currentStock ?? 0,
      minThreshold: rack?.minThreshold ?? 0,
      // What the rack cost, which the catalogue's own costPrice only guesses at
      avgCost: rack?.avgCost ?? 0,
      /** False for a product with no SKU, which cannot be tracked. */
      stockTracked: !!rack,
      stockId: rack?._id ? String(rack._id) : undefined,
    };
  });
  return plain;
}

const { DEFAULT_PRODUCTS } = ShopConfig;
const { PRODUCT_UNITS, PRODUCT_CATEGORIES } = require('../utils/defaultProducts');

// GET /v1/shop-config/:shopId
router.get('/:shopId', authenticate, async (req, res) => {
  try {
    let config = await ShopConfig.findOne({ shopId: req.params.shopId });
    if (!config) {
      // Not saved yet — hand back the defaults so a brand-new shop can trade
      // from the first minute rather than waiting on an admin to set it up.
      config = {
        shopId: req.params.shopId,
        pricesIncludeTax: true,
        invoicePrefix: 'SRH',
        stateCode: '09',
        products: DEFAULT_PRODUCTS,
      };
    } else if (config.products?.length && !config.catalogueCurated) {
      // A shop still on the samples gets products added to the app since.
      // Only genuinely new keys are added, and only until the shop curates a
      // catalogue of its own — after that a missing key means "removed on
      // purpose", and putting it back would undo a deliberate decision.
      const known = new Set(config.products.map((p) => p.key));
      const additions = DEFAULT_PRODUCTS.filter((d) => !known.has(d.key));
      if (additions.length > 0) {
        const lastSort = config.products.reduce((max, p) => Math.max(max, p.sortOrder ?? 0), 0);
        config.products.push(...additions.map((p, i) => ({ ...p, sortOrder: lastSort + 1 + i })));
        config.markModified('products');
        await config.save();
      }
    }
    // A brand-new shop has no document yet, so there is nothing to sync racks
    // against until it saves one.
    if (config._id) await syncRacks(req.params.shopId, config.products);
    res.json(config._id ? await withStock(req.params.shopId, config) : config);
  } catch (err) {
    console.error('[shopConfig] GET /:shopId failed', err.message);
    res.status(500).json({ error: 'Could not fetch shop config' });
  }
});

// PATCH /v1/shop-config/:shopId — upsert config (admin/mod)
router.patch('/:shopId', authenticate, [
  body('pricesIncludeTax').optional().isBoolean(),
  body('gstin').optional().isString().trim().isLength({ max: 20 }),
  body('invoicePrefix').optional().isString().trim().isLength({ min: 1, max: 10 }),
  body('invoiceFooter').optional().isString().trim().isLength({ max: 300 }),
  body('stateCode').optional().isString().trim().isLength({ min: 2, max: 2 }),
  body('products').optional().isArray({ max: 500 }),
  body('products.*.key').optional().isString(),
  body('products.*.sku').optional().isString().trim().isLength({ min: 1, max: 40 }),
  body('products.*.name').optional().isString().trim().isLength({ min: 1, max: 80 }),
  body('products.*.hsn').optional().isString().trim().isLength({ max: 10 }),
  body('products.*.unit').optional().isIn(PRODUCT_UNITS),
  body('products.*.category').optional().isIn(PRODUCT_CATEGORIES),
  body('products.*.price').optional().isFloat({ min: 0, max: 1000000 }),
  body('products.*.costPrice').optional().isFloat({ min: 0, max: 1000000 }),
  body('products.*.contractorPrice').optional().isFloat({ min: 0, max: 1000000 }),
  body('products.*.gstRate').optional().isFloat({ min: 0, max: 100 }),
  body('products.*.active').optional().isBoolean(),
  body('products.*.imageUrl').optional().isString().trim().isLength({ max: 500 }),
  body('products.*.varianted').optional().isBoolean(),
  body('products.*.variants').optional().isArray({ max: 8 }),
  body('products.*.variants.*.key').optional().isString().trim().isLength({ min: 1, max: 20 }),
  body('products.*.variants.*.name').optional().isString().trim().isLength({ min: 1, max: 40 }),
  body('products.*.variants.*.price').optional().isFloat({ min: 0, max: 1000000 }),
  body('products.*.variants.*.stockFactor').optional().isFloat({ min: 0, max: 10000 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    // Saving a catalogue is what makes it the shop's own, so the samples are
    // never merged in again after this.
    const update = { ...req.body };
    if (Array.isArray(req.body.products)) update.catalogueCurated = true;

    const config = await ShopConfig.findOneAndUpdate(
      { shopId: req.params.shopId },
      update,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Adding a product gives it a rack; deleting one takes its rack away. This
    // is the only place the catalogue changes, so it is the only place the two
    // can drift apart.
    await syncRacks(req.params.shopId, config.products);

    res.json(await withStock(req.params.shopId, config));
  } catch (err) {
    res.status(500).json({ error: 'Could not update shop config' });
  }
});

module.exports = router;
// exported for tests: the join is what makes the two collections one list
module.exports.withStock = withStock;
module.exports.syncRacks = syncRacks;
