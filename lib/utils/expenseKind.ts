/**
 * The ONE spending type and what makes a row «fissa» (D-CF42).
 *
 * Until 2026-12-22 a spending category was either «fissa» or «variabile», stored as `fixed` and
 * `variable`. There is one spending type now, stored as `variable`; the documents written before
 * keep their `fixed` (no bulk rewrite, so an older deploy still reads them), and every reader of
 * `expenses`, `expenseCategories` and `expense-totals` passes the stored type through here.
 *
 * «Fissa» is a fact of the ROW, never of its category: it repeats, or it is an instalment.
 */

import type { Expense, ExpenseType } from '@/types/expenses';

/** The value stored before D-CF42 for a «Spesa fissa». Never written any more. */
export const LEGACY_FIXED_TYPE = 'fixed';

/** A stored type as the app knows it. An absent type stays absent (a legacy row, «Senza tipo»). */
export function normalizeExpenseType(stored: unknown): ExpenseType {
  return (stored === LEGACY_FIXED_TYPE ? 'variable' : stored) as ExpenseType;
}

/**
 * A Firestore document (a row or a category) with its type normalised. A document without the
 * field comes back without it: `'type' in row` must not change.
 */
export function withNormalizedType<T extends object>(data: T): T {
  return (data as { type?: unknown }).type === LEGACY_FIXED_TYPE ? { ...data, type: 'variable' } : data;
}

/** «Fissa»: a spending row of a recurring series or of an instalment plan. A debt is «Debiti». */
export function isFixedExpense(row: Pick<Expense, 'type' | 'isRecurring' | 'isInstallment'>): boolean {
  return row.type === 'variable' && (!!row.isRecurring || !!row.isInstallment);
}
