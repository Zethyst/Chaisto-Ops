// catalogSlice pulls in an API service that reaches for native modules
// at import time, so stub them out — none of the reducers under test touch them.
jest.mock('../../../services/shopConfigService', () => ({ shopConfigService: {} }));

import reducer, { removeProduct, updateProduct, addProduct, fetchCatalog } from '../catalogSlice';
import { DEFAULT_PRODUCTS } from '../../../constants/defaultProducts';

/**
 * Deleting a product.
 *
 * A sample used to be switched off instead of deleted, because the defaults
 * backfill read a missing key as "never seen" and put it straight back — so a
 * delete looked like it had worked until the next fetch. Curation ended that,
 * and deleting now means deleting, whatever the product started life as.
 */
describe('removeProduct', () => {
  const state = () => reducer(undefined, { type: '@@INIT' });

  it('deletes a sample product outright', () => {
    const before = state();
    expect(before.products.find(p => p.key === 'hinge4')).toBeDefined();

    const after = reducer(before, removeProduct('hinge4'));
    expect(after.products.find(p => p.key === 'hinge4')).toBeUndefined();
    expect(after.products).toHaveLength(DEFAULT_PRODUCTS.length - 1);
  });

  it('does not merely take it off sale', () => {
    // the old behaviour, which left it on the admin's list for ever
    const after = reducer(state(), removeProduct('hinge4'));
    expect(after.products.some(p => p.key === 'hinge4' && p.active === false)).toBe(false);
  });

  it('deletes a product the shop added itself', () => {
    const added = reducer(state(), addProduct({
      name: 'Test Bolt M10', price: 50, unit: 'piece', category: 'fasteners', gstRate: 18,
    } as any));
    const key = added.products[added.products.length - 1].key;

    const after = reducer(added, removeProduct(key));
    expect(after.products.find(p => p.key === key)).toBeUndefined();
  });

  it('leaves every other product untouched', () => {
    const after = reducer(state(), removeProduct('hinge4'));
    expect(after.products.map(p => p.key))
      .toEqual(DEFAULT_PRODUCTS.filter(p => p.key !== 'hinge4').map(p => p.key));
  });

  it('ignores a key that is not in the catalogue', () => {
    const after = reducer(state(), removeProduct('noSuchProduct'));
    expect(after.products).toHaveLength(DEFAULT_PRODUCTS.length);
  });

  it('keeps the deletion when the saved catalogue comes back curated', () => {
    // what the server returns after the save: the delete has to survive it
    const deleted = reducer(state(), removeProduct('hinge4'));
    const after = reducer(deleted, {
      type: fetchCatalog.fulfilled.type,
      payload: { products: deleted.products, catalogueCurated: true },
    });
    expect(after.products.find(p => p.key === 'hinge4')).toBeUndefined();
  });

  it('is undone by an uncurated server, which is why curation exists', () => {
    // the pre-curation failure, pinned down so it cannot come back unnoticed
    const deleted = reducer(state(), removeProduct('hinge4'));
    const after = reducer(deleted, {
      type: fetchCatalog.fulfilled.type,
      payload: { products: deleted.products, catalogueCurated: false },
    });
    expect(after.products.find(p => p.key === 'hinge4')).toBeDefined();
  });

  it('still lets a product be taken off sale without deleting it', () => {
    const after = reducer(state(), updateProduct({ key: 'hinge4', active: false }));
    const hinge = after.products.find(p => p.key === 'hinge4');
    expect(hinge).toBeDefined();
    expect(hinge!.active).toBe(false);
  });
});
