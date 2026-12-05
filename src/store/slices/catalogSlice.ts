import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { REHYDRATE } from 'redux-persist';
import { BillDiscount, Product, ProductUnit, ProductVariant } from '../../types';
import { DEFAULT_PRODUCTS, packVariants } from '../../constants/defaultProducts';
import { shopConfigService } from '../../services/shopConfigService';
import { todayISO } from '../../utils/date';

export { DEFAULT_PRODUCTS, packVariants };

/**
 * Pack sizes a product starts with when an admin switches it to pack pricing:
 * one on its own, and a pack of ten.
 *
 * The single keeps the rate the product already had, because that rate is per
 * the product's own unit — a ₹25 elbow is ₹25 for one elbow. The pack is ten
 * times that until the admin types the real pack rate, which is the whole point
 * of the feature: a pack usually works out cheaper per piece.
 */
export const defaultVariantsForPrice = (
  unitPrice: number,
  unit: ProductUnit = 'piece',
  perPack = 10,
): ProductVariant[] => [
  { key: 'single', name: `1 ${unitNoun(unit)}`, price: unitPrice, stockFactor: 1 },
  { key: 'pack', name: `Pack of ${perPack}`, price: Math.round(unitPrice * perPack), stockFactor: perPack },
];

/** What one of a product is called, for prices and counters that name a unit. */
export const unitNoun = (unit: ProductUnit | undefined): string => unit || 'piece';

// Cart lines are keyed per sellable unit. A product with pack sizes gets one
// line per size (`pvcPipe1::length3m`); a single-rate product keeps its plain
// key, so carts saved before variants existed still resolve.
export const UNIT_KEY_SEPARATOR = '::';

export const unitKey = (productKey: string, variantKey?: string) =>
  variantKey ? `${productKey}${UNIT_KEY_SEPARATOR}${variantKey}` : productKey;

export const splitUnitKey = (key: string): { productKey: string; variantKey?: string } => {
  const idx = key.indexOf(UNIT_KEY_SEPARATOR);
  if (idx === -1) return { productKey: key };
  return { productKey: key.slice(0, idx), variantKey: key.slice(idx + UNIT_KEY_SEPARATOR.length) };
};

export interface SellableUnit {
  unitKey: string;
  productKey: string;
  variantKey?: string;
  /** Pack-size name ("Box of 100") or undefined for single-rate products */
  variantName?: string;
  sku: string;
  name: string;
  unit: ProductUnit;
  hsn?: string;
  gstRate: number;
  price: number;
  stockFactor: number;
}

/** Every line a product can contribute to the cart — one per pack size, else one. */
export const getSellableUnits = (product: Product): SellableUnit[] => {
  const base = {
    productKey: product.key,
    sku: product.sku,
    name: product.name,
    unit: product.unit,
    hsn: product.hsn,
    gstRate: product.gstRate ?? 18,
  };
  if (product.variants?.length) {
    return product.variants.map((v) => ({
      ...base,
      unitKey: unitKey(product.key, v.key),
      variantKey: v.key,
      variantName: v.name,
      sku: v.sku || product.sku,
      price: v.price,
      // A pack that consumes nothing would sell without ever moving the stock
      // figure, which is what an admin who clears the units field leaves
      // behind. One of it counts as one until they type a real size.
      stockFactor: v.stockFactor > 0 ? v.stockFactor : 1,
    }));
  }
  return [{ ...base, unitKey: product.key, price: product.price, stockFactor: 1 }];
};

/**
 * The same units at trade rates.
 *
 * A hardware shop runs two prices: one for the walk-in who wants four screws,
 * and one for the mason buying for a site. The counter could already override a
 * rate line by line, which meant typing the trade rate from memory on every
 * line of every contractor's bill.
 *
 * A product sold in pack sizes has one contractor rate rather than one per
 * pack, so the trade discount is taken as a ratio off the base rate and applied
 * across the sizes. That keeps a box of a hundred consistent with a single
 * screw, which is what a contractor would check first.
 */
export const contractorUnits = (product: Product): SellableUnit[] => {
  const units = getSellableUnits(product);
  const trade = product.contractorPrice ?? 0;
  if (trade <= 0 || product.price <= 0) return units;

  const ratio = trade / product.price;
  return units.map((u) => ({
    ...u,
    price: u.variantKey
      ? Math.round(u.price * ratio * 100) / 100
      : trade,
  }));
};

/**
 * Price of one stock unit of a product. For a product sold in pack sizes this
 * is the whole-pack rate, which is what stock counts are valued at.
 */
export const pricePerStockUnit = (product: Product): number => {
  if (!product.variants?.length) return product.price;
  const whole = product.variants.find((v) => v.stockFactor === 1)
    ?? [...product.variants].sort((a, b) => Math.abs(a.stockFactor - 1) - Math.abs(b.stockFactor - 1))[0];
  return whole.stockFactor > 0 ? whole.price / whole.stockFactor : whole.price;
};

/** Margin on a product, as a percentage of its selling rate. */
export const marginPct = (product: Product): number | null => {
  const cost = product.costPrice;
  const price = pricePerStockUnit(product);
  if (!cost || !price) return null;
  return ((price - cost) / price) * 100;
};

/** Total units of a product across all its pack sizes in the cart. */
export const unitsForProduct = (product: Product, lines: Record<string, number>) =>
  getSellableUnits(product).reduce((sum, u) => sum + (lines[u.unitKey] || 0), 0);

/** Those units converted back to the product's stock unit. */
export const stockUnitsForProduct = (product: Product, lines: Record<string, number>) =>
  getSellableUnits(product).reduce((sum, u) => sum + (lines[u.unitKey] || 0) * u.stockFactor, 0);

/** Rupee value of a product in the cart, across all its pack sizes. */
export const revenueForProduct = (product: Product, lines: Record<string, number>) =>
  getSellableUnits(product).reduce((sum, u) => sum + (lines[u.unitKey] || 0) * u.price, 0);

/**
 * The bill being built at the counter.
 *
 * It is held in the store, not in the screen, so a staff member can leave the
 * counter screen to look a rate up and come back to a cart that is still
 * there. It is persisted for the same reason the draft report is: a phone that
 * dies mid-sale must not lose the customer's order.
 */
export interface CartState {
  /** sellable unit key → quantity */
  lines: Record<string, number>;
  /** sellable unit key → rate override, when the customer is given a special rate */
  rateOverrides: Record<string, number>;
  /** sellable unit key → line discount, as a percentage */
  discounts: Record<string, number>;
  /**
   * A discount on the whole bill, on top of any line discounts. Held as
   * entered — ₹ or % — and spread across the lines only when the bill is
   * totalled, because GST is worked out line by line.
   */
  billDiscount: BillDiscount;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  notes: string;
  /** YYYY-MM-DD; used to clear a cart left open overnight */
  date: string;
}

interface CatalogState {
  products: Product[];
  pricesIncludeTax: boolean;
  invoicePrefix: string;
  gstin: string;
  stateCode: string;
  invoiceFooter: string;
  isLoaded: boolean;
  isSaving: boolean;
  cart: CartState;
}

/**
 * Brings a shop's saved catalogue up to date with products added since it was
 * saved. A shop that has ever edited its catalogue has a stored list, and that
 * list wins over the defaults — so without this, a product added to the app
 * never reaches a shop already trading.
 *
 * Only genuinely new keys are added. A default the admin switched off is still
 * in the stored list (defaults can be deactivated but never deleted), so a
 * missing key always means "never seen", never "removed on purpose", and their
 * own rates and names are left untouched.
 */
export function withNewDefaults(stored: Product[]): Product[] {
  const known = new Set(stored.map((p) => p.key));
  const additions = DEFAULT_PRODUCTS.filter((d) => !known.has(d.key));
  if (!additions.length) return stored;

  const lastSort = stored.reduce((max, p) => Math.max(max, p.sortOrder ?? 0), 0);
  return [
    ...stored,
    ...additions.map((product, i) => ({ ...product, sortOrder: lastSort + 1 + i })),
  ];
}

/**
 * Adopts a catalogue handed over by the server.
 *
 * An empty list is an answer, not a missing one. A shop that clears the sample
 * catalogue to enter its own stock must not be given the samples back on the
 * next fetch, so `[]` is taken at its word. Only a list that is absent
 * altogether — an error, or a server too old to send one — leaves whatever is
 * already on screen alone.
 *
 * `curated` says the shop has saved a catalogue of its own. Products added to
 * the app are merged into a shop still running on the samples, and never into
 * one that has curated its list: there, a missing key means the shopkeeper
 * removed it, and adding one real product would otherwise drag all twenty
 * samples back in behind it.
 */
function adoptCatalogue(incoming: unknown, current: Product[], curated: boolean): Product[] {
  if (!Array.isArray(incoming)) return current;
  if (incoming.length === 0) return [];
  const products = normalizeProducts(incoming as Product[]);
  return curated ? products : withNewDefaults(products);
}

/**
 * Fills in anything a stored catalogue predates. A product saved before GST
 * rates or units existed would otherwise bill at 0% tax on an invoice that has
 * to be filed with the government.
 */
export const normalizeProducts = (products: Product[]): Product[] =>
  products.map((product) => ({
    ...product,
    gstRate: typeof product.gstRate === 'number' ? product.gstRate : 18,
    unit: product.unit || 'piece',
    category: product.category || 'other',
    sku: product.sku || product.key.toUpperCase(),
  }));

const todayStr = () => todayISO();

const freshCart = (): CartState => ({
  lines: {},
  rateOverrides: {},
  discounts: {},
  billDiscount: { type: 'amount', value: 0 },
  customerName: '',
  customerPhone: '',
  customerGstin: '',
  notes: '',
  date: todayStr(),
});

/**
 * A cart restored from storage, brought up to the current shape.
 *
 * The cart is persisted, so a phone that updates mid-week comes back holding
 * a cart written by the *previous* build — one missing every field added
 * since. Reading such a cart straight back crashed the counter screen the
 * moment the bill-discount field appeared, so a restored cart is folded onto
 * a fresh one here and every field is checked for the type it should have.
 * Its date is kept: whether a cart is stale is `ensureFreshCart`'s decision.
 */
const normalizeCart = (persisted: any): CartState => {
  const base = freshCart();
  if (!persisted || typeof persisted !== 'object') return base;

  const numberMap = (v: any): Record<string, number> => {
    if (!v || typeof v !== 'object') return {};
    const out: Record<string, number> = {};
    Object.entries(v).forEach(([key, raw]) => {
      const n = Number(raw);
      if (Number.isFinite(n)) out[key] = n;
    });
    return out;
  };
  const str = (v: any, fallback: string) => (typeof v === 'string' ? v : fallback);

  const discount = persisted.billDiscount;
  const value = Number(discount?.value);

  return {
    lines: numberMap(persisted.lines),
    rateOverrides: numberMap(persisted.rateOverrides),
    discounts: numberMap(persisted.discounts),
    billDiscount: {
      type: discount?.type === 'percent' ? 'percent' : 'amount',
      value: Number.isFinite(value) ? Math.max(0, value) : 0,
    },
    customerName: str(persisted.customerName, ''),
    customerPhone: str(persisted.customerPhone, ''),
    customerGstin: str(persisted.customerGstin, ''),
    notes: str(persisted.notes, ''),
    date: str(persisted.date, base.date),
  };
};

const initialState: CatalogState = {
  products: DEFAULT_PRODUCTS,
  pricesIncludeTax: true,
  invoicePrefix: 'SRH',
  gstin: '',
  stateCode: '09',
  invoiceFooter: '',
  isLoaded: false,
  isSaving: false,
  cart: freshCart(),
};

export const fetchCatalog = createAsyncThunk(
  'catalog/fetch',
  async (shopId: string, { rejectWithValue }) => {
    try {
      return await shopConfigService.getConfig(shopId);
    } catch (err: any) {
      return rejectWithValue(err.message);
    }
  },
);

export const saveCatalog = createAsyncThunk(
  'catalog/save',
  async (
    { shopId, products, pricesIncludeTax, gstin, invoicePrefix, invoiceFooter }: {
      shopId: string;
      products: Product[];
      pricesIncludeTax?: boolean;
      gstin?: string;
      invoicePrefix?: string;
      invoiceFooter?: string;
    },
    { rejectWithValue },
  ) => {
    try {
      return await shopConfigService.updateConfig(shopId, {
        products,
        ...(pricesIncludeTax !== undefined ? { pricesIncludeTax } : {}),
        ...(gstin !== undefined ? { gstin } : {}),
        ...(invoicePrefix !== undefined ? { invoicePrefix } : {}),
        ...(invoiceFooter !== undefined ? { invoiceFooter } : {}),
      } as any);
    } catch (err: any) {
      return rejectWithValue(err.message);
    }
  },
);

const applyInvoiceSettings = (state: CatalogState, cfg: any) => {
  if (typeof cfg?.pricesIncludeTax === 'boolean') state.pricesIncludeTax = cfg.pricesIncludeTax;
  if (typeof cfg?.invoicePrefix === 'string') state.invoicePrefix = cfg.invoicePrefix;
  if (typeof cfg?.gstin === 'string') state.gstin = cfg.gstin;
  if (typeof cfg?.stateCode === 'string') state.stateCode = cfg.stateCode;
  if (typeof cfg?.invoiceFooter === 'string') state.invoiceFooter = cfg.invoiceFooter;
};

const catalogSlice = createSlice({
  name: 'catalog',
  initialState,
  reducers: {
    // ── the cart at the counter ────────────────────────────────────────────
    ensureFreshCart: (state) => {
      if (state.cart.date !== todayStr()) state.cart = freshCart();
    },
    addToCart: (state, action: PayloadAction<{ key: string; by?: number }>) => {
      const { key, by = 1 } = action.payload;
      state.cart.lines[key] = (state.cart.lines[key] || 0) + by;
    },
    removeFromCart: (state, action: PayloadAction<{ key: string; by?: number }>) => {
      const { key, by = 1 } = action.payload;
      const next = (state.cart.lines[key] || 0) - by;
      if (next <= 0) {
        delete state.cart.lines[key];
        delete state.cart.rateOverrides[key];
        delete state.cart.discounts[key];
      } else {
        state.cart.lines[key] = next;
      }
    },
    setCartQty: (state, action: PayloadAction<{ key: string; qty: number }>) => {
      const { key, qty } = action.payload;
      if (qty <= 0) {
        delete state.cart.lines[key];
        delete state.cart.rateOverrides[key];
        delete state.cart.discounts[key];
      } else {
        state.cart.lines[key] = qty;
      }
    },
    setLineRate: (state, action: PayloadAction<{ key: string; rate: number | null }>) => {
      const { key, rate } = action.payload;
      if (rate === null || !Number.isFinite(rate) || rate < 0) delete state.cart.rateOverrides[key];
      else state.cart.rateOverrides[key] = rate;
    },
    setBillDiscount: (state, action: PayloadAction<BillDiscount>) => {
      state.cart.billDiscount = {
        type: action.payload.type,
        value: Math.max(0, action.payload.value || 0),
      };
    },
    setLineDiscount: (state, action: PayloadAction<{ key: string; discountPct: number }>) => {
      const { key, discountPct } = action.payload;
      const clamped = Math.min(100, Math.max(0, discountPct));
      if (clamped === 0) delete state.cart.discounts[key];
      else state.cart.discounts[key] = clamped;
    },
    setCustomerName: (state, action: PayloadAction<string>) => {
      state.cart.customerName = action.payload;
    },
    setCustomerPhone: (state, action: PayloadAction<string>) => {
      state.cart.customerPhone = action.payload;
    },
    setCustomerGstin: (state, action: PayloadAction<string>) => {
      state.cart.customerGstin = action.payload.toUpperCase();
    },
    setCartNotes: (state, action: PayloadAction<string>) => {
      state.cart.notes = action.payload;
    },
    clearCart: (state) => {
      state.cart = freshCart();
    },

    // ── the catalogue ──────────────────────────────────────────────────────
    addProduct: (state, action: PayloadAction<Partial<Product> & { name: string; price: number }>) => {
      const key = `custom_${Date.now()}`;
      state.products.push({
        key,
        sku: action.payload.sku || `SRH-CU-${String(state.products.length + 1).padStart(3, '0')}`,
        name: action.payload.name,
        hsn: action.payload.hsn ?? '',
        unit: action.payload.unit ?? 'piece',
        category: action.payload.category ?? 'other',
        price: action.payload.price,
        costPrice: action.payload.costPrice,
        gstRate: action.payload.gstRate ?? 18,
        active: true,
        sortOrder: state.products.length,
        isDefault: false,
        notes: action.payload.notes ?? '',
        imageUrl: action.payload.imageUrl ?? '',
      });
    },
    updateProduct: (state, action: PayloadAction<{ key: string } & Partial<Product>>) => {
      const product = state.products.find((p) => p.key === action.payload.key);
      if (!product) return;
      const { key, ...changes } = action.payload;
      Object.entries(changes).forEach(([field, value]) => {
        if (value !== undefined) (product as any)[field] = value;
      });
    },
    updateProductVariant: (state, action: PayloadAction<{ productKey: string; variantKey: string; name?: string; price?: number; stockFactor?: number }>) => {
      const product = state.products.find((p) => p.key === action.payload.productKey);
      const variant = product?.variants?.find((v) => v.key === action.payload.variantKey);
      if (!variant) return;
      if (action.payload.name !== undefined) variant.name = action.payload.name;
      if (action.payload.price !== undefined) variant.price = action.payload.price;
      if (action.payload.stockFactor !== undefined) variant.stockFactor = action.payload.stockFactor;
    },
    // Switches a product between a single rate and pack-size pricing.
    setProductVarianted: (state, action: PayloadAction<{ key: string; varianted: boolean }>) => {
      const product = state.products.find((p) => p.key === action.payload.key);
      if (!product) return;
      product.varianted = action.payload.varianted;
      if (action.payload.varianted) {
        if (!product.variants?.length) {
          product.variants = defaultVariantsForPrice(product.price, product.unit);
        }
      } else {
        // Back to a single rate: keep what one stock unit costs, so the rate on
        // the card, the margin and the stock valuation are the same figures
        // they were a moment ago.
        if (product.variants?.length) {
          product.price = Math.round(pricePerStockUnit(product) * 100) / 100;
        }
        delete product.variants;
      }
    },
    removeProduct: (state, action: PayloadAction<string>) => {
      // Any product goes, sample or not. A default used to be switched off
      // instead, because the defaults backfill read a missing key as "never
      // seen" and would put it straight back — deleting one looked like it had
      // worked until the next fetch. `catalogueCurated` ended that, so the
      // restriction went with it. Taking a product off sale without deleting it
      // is the switch on its card, which is a separate thing to want.
      state.products = state.products.filter((p) => p.key !== action.payload);
    },
    setProducts: (state, action: PayloadAction<Product[]>) => {
      state.products = normalizeProducts(action.payload);
    },
  },
  extraReducers: (builder) => {
    builder
      // redux-persist restores this slice without passing it through any
      // reducer, so a catalogue persisted before GST rates existed would bill
      // at 0% until the next successful config fetch. Because autoMergeLevel1
      // skips any key a reducer touched, this has to restore the whole
      // substate itself, not just `products`.
      .addCase(REHYDRATE, (state, action: any) => {
        const persisted = action.payload?.catalog;
        if (!persisted) return state;
        return {
          ...state,
          ...persisted,
          isSaving: false, // never resume mid-save after a restart
          products: Array.isArray(persisted.products)
            ? normalizeProducts(persisted.products)
            : state.products,
          cart: normalizeCart(persisted.cart),
        };
      })
      .addCase(fetchCatalog.fulfilled, (state, action) => {
        const cfg = action.payload as any;
        state.products = adoptCatalogue(cfg?.products, state.products, cfg?.catalogueCurated === true);
        applyInvoiceSettings(state, cfg);
        state.isLoaded = true;
      })
      .addCase(saveCatalog.pending, (state) => { state.isSaving = true; })
      .addCase(saveCatalog.fulfilled, (state, action) => {
        state.isSaving = false;
        const cfg = action.payload as any;
        state.products = adoptCatalogue(cfg?.products, state.products, cfg?.catalogueCurated === true);
        applyInvoiceSettings(state, cfg);
      })
      .addCase(saveCatalog.rejected, (state) => { state.isSaving = false; });
  },
});

export const {
  ensureFreshCart, addToCart, removeFromCart, setCartQty,
  setLineRate, setLineDiscount, setBillDiscount,
  setCustomerName, setCustomerPhone, setCustomerGstin, setCartNotes, clearCart,
  addProduct, updateProduct, updateProductVariant, setProductVarianted,
  removeProduct, setProducts,
} = catalogSlice.actions;
export default catalogSlice.reducer;
