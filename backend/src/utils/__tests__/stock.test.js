const { crossedLowStock } = require('../stock');

describe('crossedLowStock', () => {
  test('alerts on the sale that takes the rack under the line', () => {
    expect(crossedLowStock({ before: 6, after: 4, minThreshold: 5 })).toBe(true);
  });

  test('alerts when a sale lands exactly on the line', () => {
    expect(crossedLowStock({ before: 8, after: 5, minThreshold: 5 })).toBe(true);
  });

  test('stays quiet while the rack is already low', () => {
    // The point of crossing rather than "is it low": a fast-moving SKU would
    // otherwise alert on every sale of the day once it dipped under.
    expect(crossedLowStock({ before: 4, after: 3, minThreshold: 5 })).toBe(false);
    expect(crossedLowStock({ before: 3, after: 2, minThreshold: 5 })).toBe(false);
    expect(crossedLowStock({ before: 1, after: 0, minThreshold: 5 })).toBe(false);
  });

  test('alerts again once the rack has been restocked above the line', () => {
    expect(crossedLowStock({ before: 20, after: 4, minThreshold: 5 })).toBe(true);
  });

  test('stays quiet well above the line', () => {
    expect(crossedLowStock({ before: 90, after: 80, minThreshold: 5 })).toBe(false);
  });

  test('with no threshold set, running out is still worth knowing', () => {
    expect(crossedLowStock({ before: 3, after: 0, minThreshold: 0 })).toBe(true);
  });

  test('a SKU that was never stocked does not alert', () => {
    // Stock is clamped at 0, so an untracked item sells from 0 to 0 forever.
    expect(crossedLowStock({ before: 0, after: 0, minThreshold: 0 })).toBe(false);
  });

  test('a missing threshold is treated as zero rather than NaN', () => {
    expect(crossedLowStock({ before: 2, after: 0, minThreshold: undefined })).toBe(true);
    expect(crossedLowStock({ before: 9, after: 7, minThreshold: null })).toBe(false);
  });
});
