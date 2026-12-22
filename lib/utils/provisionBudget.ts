/**
 * What the accantonamenti changed of a month's budgets (D-CF43, doc/guide/accantonamenti.md): where a covered
 * expense kept a budget or the ceiling from being exceeded, and where an overrun is only money set aside. The
 * budgets themselves read what counts, as for any row: nothing here raises or silences an alert.
 */

import type { BudgetItem } from '@/types/budget';
import type { Expense } from '@/types/expenses';
import { countsTowardBudget } from '@/lib/utils/budgetUtils';
import { roundToCents } from '@/lib/utils/cents';
import { cashAmountOf } from '@/lib/utils/provisions';

export interface AvoidedOverrun {
  /** `avoided`: past the limit without the accrual; `accrued`: past it, and part of it is only set aside. */
  kind: 'avoided' | 'accrued';
  /** The budget's category or sub-category; null = the monthly ceiling. */
  label: string | null;
  /** `avoided`: by how much it would have been exceeded; `accrued`: how much of the spending is set aside. */
  amount: number;
}

const sum = (rows: readonly Expense[], of: (row: Expense) => number) =>
  roundToCents(rows.reduce((total, row) => total + Math.max(0, -of(row)), 0));

/**
 * @param rows - The month's rows
 * @param items - The budget configuration's items
 * @param ceiling - The monthly ceiling; null or 0 = none
 */
export function findAvoidedOverruns(rows: readonly Expense[], items: readonly BudgetItem[], ceiling: number | null | undefined): AvoidedOverrun[] {
  if (!rows.some((row) => row.provision)) return [];
  const spending = rows.filter((row) => row.type !== 'income' && row.type !== 'transfer' && countsTowardBudget(row));

  const measure = (own: Expense[], limit: number, label: string | null): AvoidedOverrun | null => {
    const counted = sum(own, (row) => row.amount);
    if (counted > limit) {
      const accrued = sum(own.filter((row) => row.provision === 'accrual'), (row) => row.amount);
      return accrued > 0 ? { kind: 'accrued', label, amount: accrued } : null;
    }
    const over = roundToCents(sum(own, cashAmountOf) - limit);
    return over > 0 ? { kind: 'avoided', label, amount: over } : null;
  };

  const found = ceiling && ceiling > 0 ? [measure(spending, ceiling, null)] : [];
  for (const item of items) {
    if (item.kind !== 'expense' || item.period !== 'monthly') continue;
    if (item.scope === 'category' && item.categoryId) {
      found.push(measure(spending.filter((row) => row.categoryId === item.categoryId), item.amount, item.categoryName ?? 'Categoria'));
    } else if (item.scope === 'subcategory' && item.categoryId && item.subCategoryId) {
      const own = spending.filter((row) => row.categoryId === item.categoryId && row.subCategoryId === item.subCategoryId);
      found.push(measure(own, item.amount, item.subCategoryName ?? 'Sottocategoria'));
    }
  }
  return found.filter((item): item is AvoidedOverrun => item !== null);
}
