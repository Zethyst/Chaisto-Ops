const express = require('express');
const { Shop } = require('../models/Shop');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// GET /v1/shops — list active shops
router.get('/', authenticate, async (req, res) => {
  try {
    const shops = await Shop.find({ isActive: true }).select('name location');
    res.json(shops.map((s) => ({
      id: s._id,
      name: s.name,
      address: s.location?.address,
      latitude: s.location?.latitude,
      longitude: s.location?.longitude,
    })));
  } catch (err) {
    console.error('[shops] GET / failed', err.message);
    res.status(500).json({ error: 'Could not fetch shops' });
  }
});

// POST /v1/shops — create a shop
router.post('/', authenticate, async (req, res) => {
  try {
    const { name, latitude, longitude, address, phone, gstin } = req.body;
    if (!name || latitude == null || longitude == null) {
      return res.status(400).json({ error: 'name, latitude, and longitude are required' });
    }
    const shop = await Shop.create({
      name,
      location: { latitude: Number(latitude), longitude: Number(longitude), address },
      phone,
      gstin,
    });
    res.status(201).json({ id: shop._id, name: shop.name, latitude, longitude, address });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /v1/shops/:id — update shop location/name
router.patch('/:id', authenticate, async (req, res) => {
  try {
    const { name, latitude, longitude, address, phone, gstin, isActive } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (isActive != null) updates.isActive = isActive;
    if (phone != null) updates.phone = phone;
    if (gstin != null) updates.gstin = gstin;
    if (latitude != null || longitude != null || address != null) {
      const shop = await Shop.findById(req.params.id);
      if (!shop) return res.status(404).json({ error: 'Shop not found' });
      updates['location.latitude'] = latitude ?? shop.location?.latitude;
      updates['location.longitude'] = longitude ?? shop.location?.longitude;
      updates['location.address'] = address ?? shop.location?.address;
    }
    const shop = await Shop.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true });
    if (!shop) return res.status(404).json({ error: 'Shop not found' });
    res.json({ id: shop._id, name: shop.name, latitude: shop.location?.latitude, longitude: shop.location?.longitude, address: shop.location?.address });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
