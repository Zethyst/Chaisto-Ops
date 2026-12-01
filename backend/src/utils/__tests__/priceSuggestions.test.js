const { parseSuggestions, sanitiseSuggestions } = require('../priceSuggestions');

describe('parseSuggestions', () => {
  test('reads a well-formed array', () => {
    const raw = '[{"sku":"A","suggestedPrice":10},{"sku":"B","suggestedPrice":20}]';
    expect(parseSuggestions(raw).map((s) => s.sku)).toEqual(['A', 'B']);
  });

  test('keeps the complete objects out of a truncated reply', () => {
    // This is the actual failure: max_tokens cut the reply mid-object, so the
    // old /\[[\s\S]*\]/ match found no closing bracket and discarded the lot.
    const raw = '[{"sku":"A","suggestedPrice":10},{"sku":"B","suggestedPrice":20},{"sku":"C","sugg';
    expect(parseSuggestions(raw).map((s) => s.sku)).toEqual(['A', 'B']);
  });

  test('is not fooled by braces inside a reason', () => {
    const raw = '[{"sku":"A","reason":"use {this} rate","suggestedPrice":10}]';
    expect(parseSuggestions(raw)[0].reason).toBe('use {this} rate');
  });

  test('handles an escaped quote inside a reason', () => {
    const raw = '[{"sku":"A","reason":"the \\"good\\" one","suggestedPrice":10}]';
    expect(parseSuggestions(raw)[0].reason).toBe('the "good" one');
  });

  test('survives markdown fencing around the array', () => {
    const raw = '```json\n[{"sku":"A","suggestedPrice":10}]\n```';
    expect(parseSuggestions(raw).map((s) => s.sku)).toEqual(['A']);
  });

  test('returns nothing for a reply with no array at all', () => {
    expect(parseSuggestions('Sorry, I cannot help with that.')).toEqual([]);
    expect(parseSuggestions('')).toEqual([]);
    expect(parseSuggestions(null)).toEqual([]);
  });
});

describe('sanitiseSuggestions', () => {
  const products = [
    { sku: 'A', name: 'Hinge', price: 120, costPrice: 85 },
    { sku: 'B', name: 'Padlock', price: 210, costPrice: 150 },
  ];

  test('never suggests a price below cost', () => {
    // A loss on every sale is worse than no suggestion, and the prompt asking
    // for it is not a guarantee.
    const out = sanitiseSuggestions([{ sku: 'A', suggestedPrice: 40 }], products);
    expect(out[0].suggestedPrice).toBe(85);
  });

  test('rounds to the nearest ₹5, as the counter prices things', () => {
    expect(sanitiseSuggestions([{ sku: 'B', suggestedPrice: 203 }], products)[0].suggestedPrice).toBe(205);
    expect(sanitiseSuggestions([{ sku: 'B', suggestedPrice: 202 }], products)[0].suggestedPrice).toBe(200);
  });

  test('drops a SKU that was never asked about', () => {
    expect(sanitiseSuggestions([{ sku: 'ZZ', suggestedPrice: 50 }], products)).toEqual([]);
  });

  test('drops a price that is not a usable number', () => {
    expect(sanitiseSuggestions([{ sku: 'A', suggestedPrice: 'cheap' }], products)).toEqual([]);
    expect(sanitiseSuggestions([{ sku: 'A', suggestedPrice: 0 }], products)).toEqual([]);
  });

  test('takes the name and current price from the catalogue, not the model', () => {
    const out = sanitiseSuggestions(
      [{ sku: 'A', itemName: 'Wrong Name', currentPrice: 999, suggestedPrice: 130 }], products);
    expect(out[0]).toMatchObject({ itemName: 'Hinge', currentPrice: 120, suggestedPrice: 130 });
  });
});
