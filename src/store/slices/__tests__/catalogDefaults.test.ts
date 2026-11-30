jest.mock('../../../services/shopConfigService', () => ({ shopConfigService: {} }));

import { withNewDefaults } from '../catalogSlice';
import { DEFAULT_PRODUCTS } from '../../../constants/defaultProducts';
import { Product } from '../../../types';

const product = (key: string, over: Partial<Product> = {}): Product => ({
  key,
  sku: key.toUpperCase(),
  name: key,
  unit: 'piece',
  category: 'other',
  price: 10,
  gstRate: 18,
  active: true,
  sortOrder: 0,
  isDefault: true,
  ...over,
} as Product);

/** What a shop that saved its catalogue before the paint lines existed looks like. */
const savedBeforePaint = (): Product[] => [
  product('hinge4', { price: 135, sortOrder: 0 }),
  product('padlock50', { sortOrder: 1 }),
  product('screwWood2', { sortOrder: 2 }),
  product('pvcPipe1', { sortOrder: 3 }),
  product('pvcElbow1', { sortOrder: 4 }),
];

describe('withNewDefaults', () => {
  it('adds products the shop has never seen', () => {
    const keys = withNewDefaults(savedBeforePaint()).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining([
      'emulsion1l', 'primer1l', 'cementBag', 'safetyGloves',
    ]));
  });

  it("leaves the shop's own rates alone", () => {
    // The admin put the hinge up to ₹135; shipping a new default must not
    // quietly put it back to the catalogue price.
    const merged = withNewDefaults(savedBeforePaint());
    expect(merged.find((p) => p.key === 'hinge4')?.price).toBe(135);
  });

  it('adds the new products after the existing ones', () => {
    const merged = withNewDefaults(savedBeforePaint());
    expect(merged.find((p) => p.key === 'emulsion1l')!.sortOrder).toBeGreaterThan(4);
  });

  it('does not bring back a default the admin switched off', () => {
    // Defaults are deactivated rather than deleted, so a stored inactive
    // product must stay inactive and must not be added a second time.
    const stored = savedBeforePaint().map((p) =>
      p.key === 'padlock50' ? { ...p, active: false } : p);

    const merged = withNewDefaults(stored);

    expect(merged.filter((p) => p.key === 'padlock50')).toHaveLength(1);
    expect(merged.find((p) => p.key === 'padlock50')?.active).toBe(false);
  });

  it('changes nothing once the shop has every default', () => {
    const current = DEFAULT_PRODUCTS.map((p) => ({ ...p }));
    expect(withNewDefaults(current)).toBe(current);
  });

  it("keeps a shop's own custom product", () => {
    const stored = [
      ...savedBeforePaint(),
      product('custom_sandpaper', { isDefault: false, sortOrder: 9 }),
    ];
    expect(withNewDefaults(stored).map((p) => p.key)).toContain('custom_sandpaper');
  });
});
