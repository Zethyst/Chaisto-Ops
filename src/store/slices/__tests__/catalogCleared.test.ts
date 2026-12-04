// catalogSlice pulls in an API service that reaches for native modules
// at import time, so stub them out — none of the reducers under test touch them.
jest.mock('../../../services/shopConfigService', () => ({ shopConfigService: {} }));

import { REHYDRATE } from 'redux-persist';
import reducer, { fetchCatalog, saveCatalog } from '../catalogSlice';
import { DEFAULT_PRODUCTS } from '../../../constants/defaultProducts';

/**
 * A shop that wipes the sample catalogue to enter its own stock.
 *
 * Every layer used to read "no products" as "nothing was sent", so the twenty
 * samples came straight back: the fetch ignored an empty list, and a restore
 * from storage fell back to the built-in defaults. An emptied catalogue has to
 * survive both, or it cannot be emptied at all.
 */
describe('a catalogue the shop has emptied', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });
  const cart = {
    lines: {}, rateOverrides: {}, discounts: {},
    billDiscount: { type: 'amount' as const, value: 0 },
    customerName: '', customerPhone: '', customerGstin: '', notes: '', date: '2026-12-05',
  };

  it('starts a brand-new install on the samples, so a new shop can trade at once', () => {
    expect(state().products).toHaveLength(DEFAULT_PRODUCTS.length);
  });

  it('empties the catalogue when the server sends an empty list', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [] },
    });
    expect(s.products).toEqual([]);
  });

  it('does not top the samples back up into an empty list', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [] },
    });
    expect(s.products.map(p => p.key)).not.toContain('hinge4');
  });

  it('keeps the invoice settings that arrived alongside an empty catalogue', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [], gstin: '09ABCDE1234F1Z5', invoicePrefix: 'ACME' },
    });
    expect(s.products).toEqual([]);
    expect(s.gstin).toBe('09ABCDE1234F1Z5');
    expect(s.invoicePrefix).toBe('ACME');
    expect(s.isLoaded).toBe(true);
  });

  it('stays empty after saving an empty catalogue', () => {
    const s = reducer(state(), {
      type: saveCatalog.fulfilled.type,
      payload: { products: [] },
    });
    expect(s.products).toEqual([]);
    expect(s.isSaving).toBe(false);
  });

  it('stays empty across a restart', () => {
    const s = reducer(state(), {
      type: REHYDRATE,
      key: 'srh-root',
      payload: { catalog: { products: [], cart } },
    });
    expect(s.products).toEqual([]);
  });

  it('leaves the catalogue alone when the server sends no list at all', () => {
    const emptied = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [] },
    });
    // an older server, or a response that lost the field: not an instruction
    // to change anything
    const s = reducer(emptied, {
      type: fetchCatalog.fulfilled.type,
      payload: { gstin: '09ABCDE1234F1Z5' },
    });
    expect(s.products).toEqual([]);
    const refilled = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: {},
    });
    expect(refilled.products).toHaveLength(DEFAULT_PRODUCTS.length);
  });

  it('leaves the catalogue alone when nothing was persisted', () => {
    const s = reducer(state(), {
      type: REHYDRATE,
      key: 'srh-root',
      payload: { catalog: { cart } },
    });
    expect(s.products).toHaveLength(DEFAULT_PRODUCTS.length);
  });

  it('still merges products added to the app into a non-empty catalogue', () => {
    const twoOnly = DEFAULT_PRODUCTS.slice(0, 2);
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: twoOnly },
    });
    expect(s.products.length).toBe(DEFAULT_PRODUCTS.length);
  });
});

/**
 * A shop that has curated its catalogue.
 *
 * The samples are a starting point, not a floor. Once a shop stores a list of
 * its own, a key that is missing from it was removed on purpose — so merging
 * the app's defaults back in would undo that decision, and adding a single real
 * product would drag all twenty samples in behind it.
 */
describe('a curated catalogue', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });
  const ownProduct = {
    key: 'testBolt', sku: 'SRH-TEST-001', name: 'Test Bolt M10',
    unit: 'piece', category: 'fasteners', price: 50, gstRate: 18,
    active: true, sortOrder: 0, isDefault: false,
  };

  it('keeps a one-product catalogue at one product', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [ownProduct], catalogueCurated: true },
    });
    expect(s.products).toHaveLength(1);
    expect(s.products[0].key).toBe('testBolt');
  });

  it('still tops up the samples for a shop that has not curated one', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [ownProduct], catalogueCurated: false },
    });
    expect(s.products).toHaveLength(DEFAULT_PRODUCTS.length + 1);
  });

  it('treats a server that says nothing about curation as not curated', () => {
    // an older backend: the old behaviour is the safe one to fall back to
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [ownProduct] },
    });
    expect(s.products.length).toBeGreaterThan(1);
  });

  it('does not resurrect the samples when saving a curated catalogue', () => {
    const s = reducer(state(), {
      type: saveCatalog.fulfilled.type,
      payload: { products: [ownProduct], catalogueCurated: true },
    });
    expect(s.products).toHaveLength(1);
  });

  it('leaves a curated catalogue empty when the shop has cleared it', () => {
    const s = reducer(state(), {
      type: fetchCatalog.fulfilled.type,
      payload: { products: [], catalogueCurated: true },
    });
    expect(s.products).toEqual([]);
  });
});
