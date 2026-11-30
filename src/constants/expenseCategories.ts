import { Expense } from '../types';

/**
 * The categories an expense can be filed under, with the icon and wording used
 * wherever one is shown — the log form, the month's chips and the P&L
 * breakdown. Kept beside the backend's own list in
 * `backend/src/utils/expenseCategories.js`; the two must agree.
 *
 * Stock bought in is not here: it goes on the day-close report as a purchase,
 * because it is cost of goods rather than an overhead, and the P&L needs the
 * two apart to show a margin.
 */
export const EXPENSE_CATEGORIES: { key: Expense['category']; label: string; icon: string }[] = [
  { key: 'transport', label: 'Transport / Freight', icon: '🚚' },
  { key: 'packaging', label: 'Packaging', icon: '📦' },
  { key: 'labour', label: 'Loading / Labour', icon: '💪' },
  { key: 'electricity', label: 'Electricity', icon: '⚡' },
  { key: 'maintenance', label: 'Maintenance', icon: '🔧' },
  { key: 'equipment', label: 'Equipment', icon: '⚙️' },
  { key: 'supplies', label: 'Shop Supplies', icon: '🧻' },
  { key: 'refreshments', label: 'Tea / Refreshments', icon: '☕' },
  { key: 'other', label: 'Other', icon: '📋' },
];

/** The label for a stored category, falling back to the key itself. */
export function expenseCategoryLabel(key: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.label
    ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export function expenseCategoryIcon(key: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.icon ?? '📋';
}
