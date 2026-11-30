/**
 * When a sale should raise a low-stock alert.
 *
 * The test is deliberately "did this sale cross the line", not "is the rack
 * low". A hardware shop sells the same fast-moving SKU many times a day, and
 * `after <= threshold` would alert on every one of them once the item is
 * already low — the shopkeeper would learn to ignore the whole section, which
 * is how the last round of notification spam started.
 *
 * Crossing fires once, on the sale that takes the item under, and again only
 * after the rack has been restocked back above the line.
 */
function crossedLowStock({ before, after, minThreshold }) {
  const limit = Number(minThreshold) || 0;
  // An item that was already at or under the line does not alert again, and an
  // untracked SKU sitting at 0 with no threshold set never alerts at all.
  return Number(before) > limit && Number(after) <= limit;
}

module.exports = { crossedLowStock };
