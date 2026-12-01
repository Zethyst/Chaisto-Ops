import {
  EXPENSE_CATEGORIES, expenseCategoryKey, expenseCategoryFallback, expenseCategoryIcon,
} from '../expenseCategories';

// Mirrors backend/src/utils/expenseCategories.js — the model enum rejects
// anything else, so a key here the server does not know would fail to save
const SERVER_CATEGORIES = [
  'transport', 'packaging', 'supplies', 'maintenance', 'equipment',
  'electricity', 'labour', 'hospitality', 'other',
];

describe('EXPENSE_CATEGORIES', () => {
  it('matches the categories the server accepts', () => {
    expect(EXPENSE_CATEGORIES.map((c) => c.key).sort()).toEqual([...SERVER_CATEGORIES].sort());
  });

  it('gives every category a label and an icon', () => {
    EXPENSE_CATEGORIES.forEach((c) => {
      expect(c.labelKey.length).toBeGreaterThan(0);
      expect(c.icon.length).toBeGreaterThan(0);
    });
  });

  it('has no duplicate keys', () => {
    const keys = EXPENSE_CATEGORIES.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('expenseCategoryKey', () => {
  it('gives the wording used on the log form', () => {
    expect(expenseCategoryKey('transport')).toBe('catTransport');
    expect(expenseCategoryKey('labour')).toBe('catLabour');
  });

  it('still reads as a word for a category it does not know', () => {
    // An expense logged under a category added later must not show as blank
    expect(expenseCategoryKey('firewood')).toBeNull();
    expect(expenseCategoryFallback('firewood')).toBe('Firewood');
  });
});

describe('expenseCategoryIcon', () => {
  it('falls back to a generic icon rather than nothing', () => {
    expect(expenseCategoryIcon('firewood')).toBe('📋');
    expect(expenseCategoryIcon('electricity')).toBe('⚡');
  });
});
