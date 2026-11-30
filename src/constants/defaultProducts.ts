import { Product, ProductCategory, ProductUnit } from '../types';

/**
 * The catalogue a new shop starts with.
 *
 * Kept beside the backend's own copy in `backend/src/utils/defaultProducts.js`;
 * the two lists must agree, because the server serves these to a shop that has
 * never edited its catalogue and the app falls back to them offline.
 *
 * Rates are the shop's counter rates and include GST — the usual retail case.
 * `costPrice` is what the shop pays; it drives margin and is never printed.
 */

/**
 * Pack sizes a product is sold in. `stockFactor` is how much of the product's
 * stock unit one of these consumes, so loose sales and whole boxes reconcile
 * against a single count on the rack.
 */
export const packVariants = (loosePrice: number, boxPrice: number, perBox: number) => [
  { key: 'loose', name: 'Loose', price: loosePrice, stockFactor: 1 / perBox },
  { key: 'box', name: `Box of ${perBox}`, price: boxPrice, stockFactor: 1 },
];

export const DEFAULT_PRODUCTS: Product[] = ([
  { key: 'hinge4', sku: 'SRH-HW-101', name: '4" Steel Door Hinge', hsn: '8302', unit: 'pair', category: 'fasteners', price: 120, costPrice: 85, gstRate: 18, sortOrder: 0 },
  { key: 'padlock50', sku: 'SRH-HW-102', name: 'Padlock 50mm', hsn: '8301', unit: 'piece', category: 'fasteners', price: 210, costPrice: 150, gstRate: 18, sortOrder: 1 },
  { key: 'screwWood2', sku: 'SRH-FS-201', name: 'Wood Screw 2"', hsn: '7318', unit: 'box', category: 'fasteners', price: 180, costPrice: 130, gstRate: 18, sortOrder: 2, variants: packVariants(3, 180, 100) },
  { key: 'nailsIron3', sku: 'SRH-FS-202', name: 'Iron Nails 3"', hsn: '7317', unit: 'kg', category: 'fasteners', price: 95, costPrice: 70, gstRate: 18, sortOrder: 3 },
  { key: 'pvcPipe1', sku: 'SRH-PL-301', name: 'PVC Pipe 1" (ISI)', hsn: '3917', unit: 'metre', category: 'plumbing', price: 85, costPrice: 62, gstRate: 18, sortOrder: 4, variants: [
    { key: 'metre', name: 'Per metre', price: 85, stockFactor: 1 },
    { key: 'length3m', name: 'Full length 3m', price: 240, stockFactor: 3 },
  ] },
  { key: 'pvcElbow1', sku: 'SRH-PL-302', name: 'PVC Elbow 1"', hsn: '3917', unit: 'piece', category: 'plumbing', price: 25, costPrice: 16, gstRate: 18, sortOrder: 5 },
  { key: 'teflonTape', sku: 'SRH-PL-303', name: 'Teflon Tape', hsn: '3919', unit: 'roll', category: 'plumbing', price: 15, costPrice: 9, gstRate: 18, sortOrder: 6 },
  { key: 'bibCock', sku: 'SRH-SN-401', name: 'Brass Bib Cock', hsn: '8481', unit: 'piece', category: 'sanitary', price: 420, costPrice: 310, gstRate: 18, sortOrder: 7 },
  { key: 'wire15', sku: 'SRH-EL-501', name: 'Copper Wire 1.5 sq mm (90m)', hsn: '8544', unit: 'bundle', category: 'electrical', price: 1150, costPrice: 940, gstRate: 18, sortOrder: 8 },
  { key: 'switch6a', sku: 'SRH-EL-502', name: 'Modular Switch 6A', hsn: '8536', unit: 'piece', category: 'electrical', price: 65, costPrice: 42, gstRate: 18, sortOrder: 9 },
  { key: 'ledBulb9', sku: 'SRH-EL-503', name: 'LED Bulb 9W', hsn: '9405', unit: 'piece', category: 'electrical', price: 110, costPrice: 72, gstRate: 12, sortOrder: 10 },
  { key: 'hammer500', sku: 'SRH-TL-601', name: 'Claw Hammer 500g', hsn: '8205', unit: 'piece', category: 'tools', price: 340, costPrice: 240, gstRate: 18, sortOrder: 11 },
  { key: 'tape5m', sku: 'SRH-TL-602', name: 'Measuring Tape 5m', hsn: '9017', unit: 'piece', category: 'tools', price: 150, costPrice: 98, gstRate: 18, sortOrder: 12 },
  { key: 'hacksawBlade', sku: 'SRH-TL-603', name: 'Hacksaw Blade', hsn: '8202', unit: 'piece', category: 'tools', price: 35, costPrice: 22, gstRate: 18, sortOrder: 13 },
  { key: 'emulsion1l', sku: 'SRH-PT-701', name: 'Interior Emulsion 1L', hsn: '3209', unit: 'litre', category: 'paint', price: 320, costPrice: 245, gstRate: 18, sortOrder: 14 },
  { key: 'primer1l', sku: 'SRH-PT-702', name: 'Wall Primer 1L', hsn: '3209', unit: 'litre', category: 'paint', price: 260, costPrice: 195, gstRate: 18, sortOrder: 15 },
  { key: 'mseal100', sku: 'SRH-AD-801', name: 'M-Seal Epoxy 100g', hsn: '3506', unit: 'piece', category: 'adhesives', price: 85, costPrice: 58, gstRate: 18, sortOrder: 16 },
  { key: 'adhesive500', sku: 'SRH-AD-802', name: 'Wood Adhesive 500g', hsn: '3506', unit: 'packet', category: 'adhesives', price: 140, costPrice: 102, gstRate: 18, sortOrder: 17 },
  { key: 'cementBag', sku: 'SRH-BD-901', name: 'Cement (50kg bag)', hsn: '2523', unit: 'bag', category: 'building', price: 420, costPrice: 380, gstRate: 28, sortOrder: 18 },
  { key: 'safetyGloves', sku: 'SRH-SF-951', name: 'Safety Gloves', hsn: '6116', unit: 'pair', category: 'safety', price: 90, costPrice: 55, gstRate: 18, sortOrder: 19 },
] as Omit<Product, 'active' | 'isDefault'>[]).map((p) => ({ ...p, active: true, isDefault: true }));

export const PRODUCT_UNITS: ProductUnit[] = [
  'piece', 'pair', 'set', 'box', 'packet', 'bag', 'metre', 'foot', 'kg', 'litre', 'bundle', 'roll',
];

/** The GST slabs that appear on hardware. */
export const GST_RATES = [0, 5, 12, 18, 28];

export const PRODUCT_CATEGORIES: { key: ProductCategory; label: string; icon: string }[] = [
  { key: 'tools', label: 'Tools', icon: '🔨' },
  { key: 'fasteners', label: 'Fasteners', icon: '🔩' },
  { key: 'plumbing', label: 'Plumbing', icon: '🚿' },
  { key: 'electrical', label: 'Electrical', icon: '💡' },
  { key: 'paint', label: 'Paint', icon: '🎨' },
  { key: 'sanitary', label: 'Sanitary', icon: '🚰' },
  { key: 'adhesives', label: 'Adhesives', icon: '🧴' },
  { key: 'safety', label: 'Safety', icon: '🦺' },
  { key: 'building', label: 'Building', icon: '🧱' },
  { key: 'other', label: 'Other', icon: '📦' },
];

export function productCategoryLabel(key: string): string {
  return PRODUCT_CATEGORIES.find((c) => c.key === key)?.label
    ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export function productCategoryIcon(key: string): string {
  return PRODUCT_CATEGORIES.find((c) => c.key === key)?.icon ?? '📦';
}
