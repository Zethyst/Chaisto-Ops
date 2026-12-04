jest.mock('../../../services/shopConfigService', () => ({ shopConfigService: {} }));

import { REHYDRATE } from 'redux-persist';
import reducer, { addToCart, ensureFreshCart } from '../catalogSlice';
import { todayISO } from '../../../utils/date';

const rehydrate = (catalog: any) =>
  reducer(undefined, { type: REHYDRATE, payload: { catalog } } as any);

/**
 * The cart a phone holds after updating: written by a build that had no
 * bill-discount field, and before that no line discounts either. The counter
 * screen reads `cart.billDiscount.type` while it renders, so a cart restored
 * as-is took the screen down the moment it opened.
 */
const cartBeforeBillDiscount = () => ({
  lines: { hinge4: 2 },
  rateOverrides: {},
  discounts: {},
  customerName: 'Ramesh',
  customerPhone: '9876500000',
  customerGstin: '',
  notes: '',
  date: todayISO(),
});

describe('restoring a cart saved by an older build', () => {
  it('gives a cart with no bill discount the default one', () => {
    const { cart } = rehydrate({ cart: cartBeforeBillDiscount() });
    expect(cart.billDiscount).toEqual({ type: 'amount', value: 0 });
  });

  it('keeps what the staff member had already rung up', () => {
    const { cart } = rehydrate({ cart: cartBeforeBillDiscount() });
    expect(cart.lines).toEqual({ hinge4: 2 });
    expect(cart.customerName).toBe('Ramesh');
    expect(cart.customerPhone).toBe('9876500000');
  });

  it('fills in maps a much older cart never had', () => {
    const { cart } = rehydrate({ cart: { lines: { hinge4: 1 }, date: todayISO() } });
    expect(cart.rateOverrides).toEqual({});
    expect(cart.discounts).toEqual({});
  });

  it('starts a fresh cart when nothing was persisted', () => {
    const { cart } = rehydrate({ products: [] });
    expect(cart.lines).toEqual({});
    expect(cart.billDiscount).toEqual({ type: 'amount', value: 0 });
    expect(cart.date).toBe(todayISO());
  });

  it('keeps a restored bill discount, clamped', () => {
    const { cart } = rehydrate({
      cart: { ...cartBeforeBillDiscount(), billDiscount: { type: 'percent', value: -5 } },
    });
    expect(cart.billDiscount).toEqual({ type: 'percent', value: 0 });
  });

  it('drops junk a corrupted store handed back', () => {
    const { cart } = rehydrate({
      cart: { lines: { hinge4: 'two' }, billDiscount: 'none', notes: 42 },
    });
    expect(cart.lines).toEqual({});
    expect(cart.billDiscount).toEqual({ type: 'amount', value: 0 });
    expect(cart.notes).toBe('');
  });

  it('leaves a stale cart for ensureFreshCart to clear, not the restore', () => {
    const stale = rehydrate({ cart: { ...cartBeforeBillDiscount(), date: '2020-01-01' } });
    expect(stale.cart.date).toBe('2020-01-01');
    expect(stale.cart.lines).toEqual({ hinge4: 2 });

    const cleared = reducer(stale, ensureFreshCart());
    expect(cleared.cart.lines).toEqual({});
    expect(cleared.cart.date).toBe(todayISO());
  });

  it('restores a cart the counter can then add to', () => {
    const restored = rehydrate({ cart: cartBeforeBillDiscount() });
    const next = reducer(restored, addToCart({ key: 'hinge4' }));
    expect(next.cart.lines.hinge4).toBe(3);
  });
});
