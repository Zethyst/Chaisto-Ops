/**
 * Reading price suggestions back out of a model reply.
 *
 * The reply is JSON, but it is JSON produced under a token budget: ask about a
 * twenty-line catalogue and the array gets cut off mid-object, with no closing
 * bracket. The original code matched /\[[\s\S]*\]/ and gave up when that
 * failed, so a truncated reply threw away the fifteen good suggestions sitting
 * in front of the cut.
 *
 * These helpers take whatever arrived, keep the objects that are complete, and
 * hold the shop's own rules over the model's arithmetic.
 */

/** Complete {...} objects from a JSON array, whether or not it was closed. */
function parseSuggestions(raw) {
  if (!raw || typeof raw !== 'string') return [];

  const start = raw.indexOf('[');
  if (start === -1) return [];

  const out = [];
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];

    // Braces inside a string are text, not structure.
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }

    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        try {
          out.push(JSON.parse(raw.slice(objStart, i + 1)));
        } catch {
          // A malformed object is skipped; the rest of the reply still counts.
        }
        objStart = -1;
      }
    }
  }
  return out;
}

/**
 * The shop's rules, applied to whatever the model returned.
 *
 * Never below cost, because a suggestion that loses money on every sale is
 * worse than no suggestion, and rounded to ₹5 because that is how the counter
 * prices things. Both were asked for in the prompt; neither is worth trusting
 * a language model to have done.
 */
function sanitiseSuggestions(suggestions, products) {
  const bySku = new Map((products || []).map((p) => [p.sku, p]));

  return (suggestions || []).flatMap((s) => {
    const product = bySku.get(s?.sku);
    if (!product) return [];                     // a SKU we never asked about

    const suggested = Number(s.suggestedPrice);
    if (!Number.isFinite(suggested) || suggested <= 0) return [];

    const cost = Number(product.costPrice) || 0;
    const rounded = Math.max(cost, Math.round(suggested / 5) * 5);

    return [{
      sku: product.sku,
      itemName: product.name,
      currentPrice: Number(product.price) || 0,
      suggestedPrice: rounded,
      reason: typeof s.reason === 'string' ? s.reason.slice(0, 160) : '',
    }];
  });
}

module.exports = { parseSuggestions, sanitiseSuggestions };
