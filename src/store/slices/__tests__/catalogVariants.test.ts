// catalogSlice pulls in an API service that reaches for native modules
// at import time, so stub them out — none of the reducers under test touch them.
jest.mock('../../../services/shopConfigService', () => ({ shopConfigService: {} }));

import { REHYDRATE } from 'redux-persist';
import reducer, {
  getSellableUnits, splitUnitKey, unitKey, normalizeProducts, fetchCatalog,
  unitsForProduct, stockUnitsForProduct, revenueForProduct, pricePerStockUnit, marginPct,
  addToCart, removeFromCart, setCartQty, setProductVarianted, updateProductVariant,
  setCustomerGstin, clearCart,
  contractorUnits,
} from '../catalogSlice';
import { DEFAULT_PRODUCTS } from '../../../constants/defaultProducts';
import { Product } from '../../../types';

const pipe = DEFAULT_PRODUCTS.find(p => p.key === 'pvcPipe1')!;   // sold per metre or by the length
const bulb = DEFAULT_PRODUCTS.find(p => p.key === 'ledBulb9')!;   // single rate

describe('sellable units', () => {
  it('gives a single-rate product one line keyed by the product key', () => {
    const units = getSellableUnits(bulb);
    expect(units).toHaveLength(1);
    expect(units[0].unitKey).toBe('ledBulb9');
    expect(units[0].stockFactor).toBe(1);
  });

  it('gives a product sold in pack sizes one line per size', () => {
    const units = getSellableUnits(pipe);
    expect(units.map(u => u.unitKey)).toEqual(['pvcPipe1::metre', 'pvcPipe1::length3m']);
    expect(units.map(u => u.stockFactor)).toEqual([1, 3]);
  });

  it('carries the GST slab and HSN onto every line, so a bill can be raised from one', () => {
    const [line] = getSellableUnits(bulb);
    expect(line.gstRate).toBe(12);
    expect(line.hsn).toBe('9405');
    expect(line.sku).toBe('SRH-EL-503');
  });

  it('round-trips unit keys', () => {
    expect(splitUnitKey(unitKey('pvcPipe1', 'metre')))
      .toEqual({ productKey: 'pvcPipe1', variantKey: 'metre' });
    expect(splitUnitKey('ledBulb9')).toEqual({ productKey: 'ledBulb9' });
  });
});

describe('cart aggregation across pack sizes', () => {
  const lines = { 'pvcPipe1::metre': 4, 'pvcPipe1::length3m': 2, ledBulb9: 6 };

  it('counts what was sold, not what it consumes in stock', () => {
    expect(unitsForProduct(pipe, lines)).toBe(6); // 4 cut lengths + 2 full lengths
  });

  it('converts pack sizes back to stock units for reconciliation', () => {
    expect(stockUnitsForProduct(pipe, lines)).toBe(10); // 4 × 1m + 2 × 3m
  });

  it('prices each pack size separately', () => {
    expect(revenueForProduct(pipe, lines)).toBe(4 * 85 + 2 * 240);
    expect(revenueForProduct(bulb, lines)).toBe(660);
  });
});

describe('pricing helpers', () => {
  it('values one stock unit at the rate that sells exactly one of them', () => {
    // Pipe stock is counted in metres, so the per-metre rate is what a metre
    // on the rack is worth — not the ₹80/m the discounted 3m length works out
    // to, which would quietly under-value every count.
    expect(pricePerStockUnit(pipe)).toBe(85);
    expect(pricePerStockUnit(bulb)).toBe(110);
  });

  it('works out margin against what the shop pays', () => {
    expect(marginPct(bulb)).toBeCloseTo(((110 - 72) / 110) * 100, 5);
  });

  it('has no margin to report for a product with no cost price', () => {
    expect(marginPct({ ...bulb, costPrice: undefined })).toBeNull();
  });
});

describe('cart reducers', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });

  it('counts each pack size independently', () => {
    let s = reducer(state(), addToCart({ key: 'pvcPipe1::metre', by: 2 }));
    s = reducer(s, addToCart({ key: 'pvcPipe1::length3m' }));
    expect(s.cart.lines).toEqual({ 'pvcPipe1::metre': 2, 'pvcPipe1::length3m': 1 });
  });

  it('drops a line entirely once its quantity reaches zero', () => {
    // A line left at zero would print on the bill as an empty row.
    let s = reducer(state(), addToCart({ key: 'ledBulb9' }));
    s = reducer(s, removeFromCart({ key: 'ledBulb9' }));
    expect(s.cart.lines).toEqual({});
  });

  it('never lets a quantity go negative', () => {
    const s = reducer(state(), removeFromCart({ key: 'ledBulb9', by: 5 }));
    expect(s.cart.lines.ledBulb9).toBeUndefined();
  });

  it('clears a line set to zero through the quantity box', () => {
    let s = reducer(state(), addToCart({ key: 'ledBulb9', by: 3 }));
    s = reducer(s, setCartQty({ key: 'ledBulb9', qty: 0 }));
    expect(s.cart.lines.ledBulb9).toBeUndefined();
  });

  it('upper-cases a GSTIN, since the place of supply is read off it', () => {
    const s = reducer(state(), setCustomerGstin('09abcde1234f1z5'));
    expect(s.cart.customerGstin).toBe('09ABCDE1234F1Z5');
  });

  it('wipes the customer along with the goods when the cart is cleared', () => {
    let s = reducer(state(), setCustomerGstin('09ABCDE1234F1Z5'));
    s = reducer(s, addToCart({ key: 'ledBulb9' }));
    s = reducer(s, clearCart());
    expect(s.cart.lines).toEqual({});
    expect(s.cart.customerGstin).toBe('');
  });
});

describe('catalogue reducers', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });

  it('edits a single pack size without touching the others', () => {
    const s = reducer(state(), updateProductVariant({
      productKey: 'pvcPipe1', variantKey: 'metre', price: 95,
    }));
    const product = s.products.find(p => p.key === 'pvcPipe1')!;
    expect(product.variants!.find(v => v.key === 'metre')!.price).toBe(95);
    expect(product.variants!.find(v => v.key === 'length3m')!.price).toBe(240);
  });

  it('adds pack sizes to a single-rate product and collapses them back', () => {
    // The bulb is ₹110 for one bulb, so switching to packs must keep ₹110 as
    // the single rate. Reading the old rate as a pack rate would have priced
    // one bulb at ₹11.
    let s = reducer(state(), setProductVarianted({ key: 'ledBulb9', varianted: true }));
    let product = s.products.find(p => p.key === 'ledBulb9')!;
    expect(product.variants).toHaveLength(2);
    expect(product.variants![0]).toMatchObject({ key: 'single', price: 110, stockFactor: 1 });
    expect(product.variants![1]).toMatchObject({ key: 'pack', price: 1100, stockFactor: 10 });

    s = reducer(s, updateProductVariant({ productKey: 'ledBulb9', variantKey: 'pack', price: 1000 }));
    s = reducer(s, setProductVarianted({ key: 'ledBulb9', varianted: false }));
    product = s.products.find(p => p.key === 'ledBulb9')!;
    expect(product.variants).toBeUndefined();
    expect(product.price).toBe(110); // back to the rate for one
  });

  it('treats a pack with no size typed in as one unit', () => {
    let s = reducer(state(), setProductVarianted({ key: 'ledBulb9', varianted: true }));
    s = reducer(s, updateProductVariant({
      productKey: 'ledBulb9', variantKey: 'pack', stockFactor: 0,
    }));
    const product = s.products.find(p => p.key === 'ledBulb9')!;
    expect(stockUnitsForProduct(product, { 'ledBulb9::pack': 2 })).toBe(2);
  });

  it('names the single after the unit it is sold in', () => {
    const s = reducer(state(), setProductVarianted({ key: 'cementBag', varianted: true }));
    const product = s.products.find(p => p.key === 'cementBag')!;
    expect(product.variants![0].name).toBe('1 bag');
  });

  it('takes the pack size from the units an admin types, not the name', () => {
    let s = reducer(state(), setProductVarianted({ key: 'ledBulb9', varianted: true }));
    s = reducer(s, updateProductVariant({
      productKey: 'ledBulb9', variantKey: 'pack', name: 'Carton of 50', stockFactor: 50, price: 4800,
    }));
    const product = s.products.find(p => p.key === 'ledBulb9')!;
    const pack = product.variants!.find(v => v.key === 'pack')!;
    expect(pack.stockFactor).toBe(50);
    // One carton must take 50 bulbs off the rack, not 10.
    expect(stockUnitsForProduct(product, { 'ledBulb9::pack': 1 })).toBe(50);
  });
});

describe('catalogues saved before a field existed', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });

  // Exactly the shape a shop config saved before GST rates and units sends back
  const legacyProducts = [
    { key: 'hinge4', name: '4" Steel Door Hinge', price: 120, active: true, sortOrder: 0, isDefault: true },
    { key: 'teflonTape', name: 'Teflon Tape', price: 15, active: true, sortOrder: 6, isDefault: true },
  ] as unknown as Product[];

  it('defaults a missing GST slab to 18% rather than billing at zero tax', () => {
    // The bill goes on a GST return, so a missing slab cannot mean "no tax".
    const normalized = normalizeProducts(legacyProducts);
    expect(normalized.every(p => p.gstRate === 18)).toBe(true);
  });

  it('defaults a missing unit and category so a line can still be printed', () => {
    const [hinge] = normalizeProducts(legacyProducts);
    expect(hinge.unit).toBe('piece');
    expect(hinge.category).toBe('other');
  });

  it('gives a product with no SKU one derived from its key', () => {
    expect(normalizeProducts(legacyProducts)[0].sku).toBe('HINGE4');
  });

  it('keeps a GST slab that is deliberately zero', () => {
    const exempt = [{ ...legacyProducts[0], gstRate: 0 }] as Product[];
    expect(normalizeProducts(exempt)[0].gstRate).toBe(0);
  });

  it('backfills a legacy catalogue arriving from the server', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: legacyProducts },
    });
    expect(s.products.find(p => p.key === 'hinge4')!.gstRate).toBe(18);
    // and the products added to the app since are merged in
    expect(s.products.map(p => p.key)).toContain('cementBag');
  });

  it('backfills a legacy catalogue restored from persisted state', () => {
    const s = reducer(state(), {
      type: REHYDRATE,
      key: 'srh-root',
      payload: {
        catalog: {
          products: legacyProducts,
          pricesIncludeTax: false,
          cart: { lines: { ledBulb9: 2 }, rateOverrides: {}, discounts: {}, customerName: '', customerPhone: '', customerGstin: '', notes: '', date: '2026-11-30' },
        },
      },
    });

    expect(s.products.find(p => p.key === 'teflonTape')!.gstRate).toBe(18);
    // ...without dropping the rest of the persisted slice
    expect(s.pricesIncludeTax).toBe(false);
    expect(s.cart.lines.ledBulb9).toBe(2);
  });

  it('records the choice when an admin turns pack pricing off', () => {
    const s = reducer(state(), setProductVarianted({ key: 'pvcPipe1', varianted: false }));
    expect(s.products.find(p => p.key === 'pvcPipe1')!.varianted).toBe(false);
    // and that choice survives the next config fetch
    const refetched = reducer(s, {
      type: fetchCatalog.fulfilled.type,
      payload: { products: s.products },
    });
    expect(refetched.products.find(p => p.key === 'pvcPipe1')!.variants).toBeUndefined();
  });
});

/**
 * Trade rates.
 *
 * A shop prices a walk-in and a mason differently, and the counter's only tool
 * for that was typing over the rate on every line. A product sold in pack sizes
 * has one contractor rate rather than one per pack, so the discount applies as
 * a ratio — a box of a hundred has to stay consistent with a single screw.
 */
describe('contractor rates', () => {
  const withTrade = (over: Partial<Product>): Product => ({
    ...bulb, contractorPrice: 90, ...over,
  } as Product);

  it('uses the contractor rate for a single-rate product', () => {
    const units = contractorUnits(withTrade({ price: 110 }));
    expect(units[0].price).toBe(90);
  });

  it('leaves the counter rate alone when no trade rate is set', () => {
    const units = contractorUnits({ ...bulb, contractorPrice: 0 } as Product);
    expect(units[0].price).toBe(bulb.price);
  });

  it('leaves it alone when the field was never filled in', () => {
    const units = contractorUnits(bulb);
    expect(units[0].price).toBe(bulb.price);
  });

  it('carries the same discount across pack sizes', () => {
    // 85 a metre becomes 68, so the 3m length follows at the same ratio
    const piped = { ...pipe, price: 85, contractorPrice: 68 } as Product;
    const counter = getSellableUnits(piped);
    const trade = contractorUnits(piped);

    const ratio = 68 / 85;
    trade.forEach((u, i) => {
      expect(u.price).toBeCloseTo(counter[i].price * ratio, 2);
    });
  });

  it('keeps every other field, so the line still bills correctly', () => {
    const [unit] = contractorUnits(withTrade({ price: 110 }));
    expect(unit.sku).toBe(bulb.sku);
    expect(unit.gstRate).toBe(bulb.gstRate);
    expect(unit.unitKey).toBe(bulb.key);
  });
});
