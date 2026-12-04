const { InventoryItem } = require('../../models/Shop');
const { withStock } = require('../shopConfig');

/**
 * The catalogue and the racks, served as one list.
 *
 * They were two screens joined by nothing but a matching SKU, so a product
 * could have no rack and a rack no product, and neither list would say so.
 * This is the join that hides the seam; what it must never do is invent a
 * stock figure for a product that has no rack behind it.
 */
describe('withStock', () => {
  const racks = [
    { sku: 'SRH-HW-101', currentStock: 39, minThreshold: 5, avgCost: 80, _id: 'rack1' },
    { sku: 'SRH-HW-102', currentStock: 0, minThreshold: 3, avgCost: 150, _id: 'rack2' },
  ];

  beforeEach(() => {
    jest.spyOn(InventoryItem, 'find').mockReturnValue({
      select: () => Promise.resolve(racks),
    });
  });

  afterEach(() => jest.restoreAllMocks());

  const config = {
    products: [
      { key: 'hinge4', sku: 'SRH-HW-101', name: 'Hinge', price: 120 },
      { key: 'padlock50', sku: 'SRH-HW-102', name: 'Padlock', price: 210 },
      { key: 'oddment', sku: '', name: 'Loose oddment', price: 10 },
    ],
  };

  it('puts each rack onto its product', async () => {
    const out = await withStock('shop1', config);
    expect(out.products[0].currentStock).toBe(39);
    expect(out.products[0].minThreshold).toBe(5);
    expect(out.products[0].avgCost).toBe(80);
  });

  it('keeps zero stock as zero rather than losing it', async () => {
    const out = await withStock('shop1', config);
    expect(out.products[1].currentStock).toBe(0);
    expect(out.products[1].stockTracked).toBe(true);
  });

  it('marks a product with no SKU as untracked instead of inventing a count', async () => {
    const out = await withStock('shop1', config);
    const oddment = out.products[2];
    expect(oddment.stockTracked).toBe(false);
    expect(oddment.currentStock).toBe(0);
    expect(oddment.stockId).toBeUndefined();
  });

  it('hands over the rack id, so stock can be changed from the product', async () => {
    const out = await withStock('shop1', config);
    expect(out.products[0].stockId).toBe('rack1');
  });

  it('leaves the price fields exactly as they were', async () => {
    const out = await withStock('shop1', config);
    expect(out.products[0].price).toBe(120);
    expect(out.products[0].name).toBe('Hinge');
  });

  it('works on a mongoose document as readily as a plain object', async () => {
    const doc = { toObject: () => JSON.parse(JSON.stringify(config)) };
    const out = await withStock('shop1', doc);
    expect(out.products[0].currentStock).toBe(39);
  });

  it('returns an empty list for a shop with no products', async () => {
    const out = await withStock('shop1', { products: [] });
    expect(out.products).toEqual([]);
  });
});
