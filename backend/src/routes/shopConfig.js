const express = require('express');
const { body, validationResult } = require('express-validator');
const ShopConfig = require('../models/ShopConfig');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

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
    res.json(config);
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
  body('products.*.variants.*.stockFactor').optional().isFloat({ min: 0, max: 1000 }),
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


    res.json(config);
  } catch (err) {
    res.status(500).json({ error: 'Could not update shop config' });
  }
});

module.exports = router;
