const express = require('express');
const { Shop } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

/**
 * A shop as every endpoint here reports it.
 *
 * It was written out by hand in three places and the three disagreed: the list
 * left out `phone` and `gstin` (and did not even select them from the
 * database), and so did the replies to creating and updating a shop. The fields
 * saved correctly the whole time — the API simply never said so, so the edit
 * screen reread blank and the save looked like it had failed.
 *
 * One shape, one place. The fields a client needs cannot go missing from one
 * endpoint and not another.
 */
function shopResponse(shop) {
  return {
    id: shop._id,
    name: shop.name,
    address: shop.location?.address,
    latitude: shop.location?.latitude,
    longitude: shop.location?.longitude,
    phone: shop.phone || '',
    gstin: shop.gstin || '',
    signatureUrl: shop.signatureUrl || '',
  };
}

/** What `find()` has to ask for, so `shopResponse` has it to report. */
const SHOP_FIELDS = 'name location phone gstin signatureUrl';

// GET /v1/shops — list active shops
router.get('/', authenticate, async (req, res) => {
  try {
    const shops = await Shop.find({ isActive: true }).select(SHOP_FIELDS);
    res.json(shops.map(shopResponse));
  } catch (err) {
    console.error('[shops] GET / failed', err.message);
    res.status(500).json({ error: 'Could not fetch shops' });
  }
});

// POST /v1/shops — create a shop
router.post('/', authenticate, async (req, res) => {
  try {
    const { name, latitude, longitude, address, phone, gstin, signatureUrl } = req.body;
    if (!name || latitude == null || longitude == null) {
      return res.status(400).json({ error: 'name, latitude, and longitude are required' });
    }
    const shop = await Shop.create({
      name,
      location: { latitude: Number(latitude), longitude: Number(longitude), address },
      phone,
      gstin,
      signatureUrl,
    });
    res.status(201).json(shopResponse(shop));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /v1/shops/:id — update shop location/name
router.patch('/:id', authenticate, async (req, res) => {
  try {
    const { name, latitude, longitude, address, phone, gstin, signatureUrl, isActive } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (isActive != null) updates.isActive = isActive;
    if (phone != null) updates.phone = phone;
    if (gstin != null) updates.gstin = gstin;
    // '' is how the screen clears a signature, so null is the only no-op.
    if (signatureUrl != null) updates.signatureUrl = signatureUrl;
    if (latitude != null || longitude != null || address != null) {
      const shop = await Shop.findById(req.params.id);
      if (!shop) return res.status(404).json({ error: 'Shop not found' });
      updates['location.latitude'] = latitude ?? shop.location?.latitude;
      updates['location.longitude'] = longitude ?? shop.location?.longitude;
      updates['location.address'] = address ?? shop.location?.address;
    }
    const shop = await Shop.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true });
    if (!shop) return res.status(404).json({ error: 'Shop not found' });
    res.json(shopResponse(shop));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
// exported for its own test: the bug was a field missing from this shape
module.exports.shopResponse = shopResponse;
module.exports.SHOP_FIELDS = SHOP_FIELDS;
