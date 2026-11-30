// The categories an expense can be filed under, in one place: the model enum
// and every route validator read from here, so adding one cannot leave a
// validator rejecting what the schema accepts.
const EXPENSE_CATEGORIES = [
  // Getting stock to the shop and goods to the customer — the biggest line
  // after the stock itself, and split out so the P&L shows it
  'transport',
  'packaging',
  'supplies',
  'maintenance',
  'equipment',
  'electricity',
  'labour',
  'refreshments',
  'other',
];

module.exports = { EXPENSE_CATEGORIES };
