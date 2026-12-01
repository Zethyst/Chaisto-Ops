import { Expense } from '../types';
import type { TranslationKey } from '../i18n/translations';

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
export const EXPENSE_CATEGORIES: { key: Expense['category']; labelKey: TranslationKey; icon: string }[] = [
  { key: 'transport', labelKey: 'catTransport', icon: '🚚' },
  { key: 'packaging', labelKey: 'catPackaging', icon: '📦' },
  { key: 'labour', labelKey: 'catLabour', icon: '💪' },
  { key: 'electricity', labelKey: 'catElectricity', icon: '⚡' },
  { key: 'maintenance', labelKey: 'catMaintenance', icon: '🔧' },
  { key: 'equipment', labelKey: 'catEquipment', icon: '⚙️' },
  { key: 'supplies', labelKey: 'catSupplies', icon: '🧻' },
  { key: 'hospitality', labelKey: 'catHospitality', icon: '🤝' },
  { key: 'other', labelKey: 'catOther', icon: '📋' },
];

/** The translation key for a stored category, or null for one we do not know. */
export function expenseCategoryKey(key: string): TranslationKey | null {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.labelKey ?? null;
}

/** Readable fallback for a category the app has no key for. */
export function expenseCategoryFallback(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function expenseCategoryIcon(key: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.key === key)?.icon ?? '📋';
}
