require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Employee = require('../models/Employee');
const { Shop, InventoryItem } = require('../models/Shop');
const ShopConfig = require('../models/ShopConfig');
const { DEFAULT_PRODUCTS } = require('./defaultProducts');

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB');

  // ─── Create default shop ────────────────────────────────────────────────
  let shop = await Shop.findOne({ name: 'Shree Ram Hardware' });
  if (!shop) {
    shop = await Shop.create({
      name: 'Shree Ram Hardware',
      location: {
        latitude: 25.4673,
        longitude: 81.8457,
        address: '14 Old, Katra, Prayagraj - 211002',
      },
    });
    console.log('✅ Shop created:', shop.name);
  } else {
    console.log('ℹ️  Shop already exists:', shop.name);
  }

  // ─── Catalogue ───────────────────────────────────────────────────────────
  // A shop with no config is served the defaults by GET /shop-config, but
  // writing them once means the admin has something to edit rather than an
  // empty screen, and the invoice settings exist from the first bill.
  let config = await ShopConfig.findOne({ shopId: shop._id });
  if (!config) {
    config = await ShopConfig.create({ shopId: shop._id, products: DEFAULT_PRODUCTS });
    console.log(`✅ Catalogue created: ${config.products.length} products`);
  } else {
    console.log(`ℹ️  Catalogue already exists: ${config.products.length} products`);
  }

  // ─── Stock on the racks ──────────────────────────────────────────────────
  // Inventory is matched to the catalogue by SKU, which is what lets an
  // invoice draw stock down. Seeded empty so the first supply entry sets the
  // real count rather than correcting a made-up one.
  const existingSkus = new Set(
    (await InventoryItem.find({ shopId: shop._id }).select('sku')).map((i) => i.sku),
  );
  const newRacks = DEFAULT_PRODUCTS
    .filter((p) => !existingSkus.has(p.sku))
    .map((p) => ({
      shopId: shop._id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      currentStock: 0,
      minThreshold: 5,
    }));
  if (newRacks.length > 0) {
    await InventoryItem.insertMany(newRacks);
    console.log(`✅ Inventory seeded: ${newRacks.length} lines at zero stock`);
  } else {
    console.log('ℹ️  Inventory already set up');
  }

  // ─── The shop's one sign-in account ──────────────────────────────────────
  // Everyone who opens the till uses this. People are tracked separately, as
  // employees, for attendance and pay.
  const shopPhone = process.env.ADMIN_PHONE || '8318876136';
  let account = await User.findOne({ phone: shopPhone });

  if (!account) {
    account = await User.create({
      name: process.env.ADMIN_NAME || 'Shree Ram Hardware',
      phone: shopPhone,
      password: process.env.ADMIN_DEFAULT_PASSWORD || 'ShreeRam@Admin2026',
      shopId: shop._id,
      shopName: shop.name,
      isActive: true,
    });
    console.log('\n🎉 Shop account created!');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`  Phone:    +91 ${shopPhone}`);
    console.log(`  Password: ${process.env.ADMIN_DEFAULT_PASSWORD || 'ShreeRam@Admin2026'}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('⚠️  CHANGE THIS PASSWORD IMMEDIATELY after first login!\n');
  } else if (!account.shopId) {
    // An account seeded before the shop existed has nothing to bill against.
    account.shopId = shop._id;
    account.shopName = shop.name;
    await account.save();
    console.log('ℹ️  Shop account linked to', shop.name);
  } else {
    console.log('ℹ️  Shop account already exists:', shopPhone);
  }

  await mongoose.disconnect();
  process.exit(0);
}

seed().catch(err => {
  console.error('Seed error:', err);
  process.exit(1);
});
