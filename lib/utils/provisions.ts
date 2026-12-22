/**
 * Accantonamenti (doc/guide/accantonamenti.md, D-CF43): a future expense counted today.
 *
 * An ACCRUAL is a spending row (`provision: 'accrual'`) that counts in its month — totals, ceiling, budget —
 * and moves no account. When the expense arrives, a row that USES it (`provision: 'use'`) stores in `amount`
 * only the part nothing covered, and in `cashAmount` the money that left the account. So every reader of
 * SPENDING keeps reading `amount`, and the readers of MONEY (accounts, Rendimenti, Storico, Divisione) read
 * `cashAmountOf` / `toCashRows`. Over the whole life of an accrual the two add up to the same figure:
 * Σ amount = Σ cash − what is still set aside.
 *
 * What is left of an accrual is never stored: it is computed from the rows, so deleting a use reopens it.
 *
 * Pure and SDK-free; every sum is in cents.
 */

import type { Expense, ProvisionUse } from '@/types/expenses';
import { roundToCents } from '@/lib/utils/cents';
import { getItalyDateIso, getItalyMonthYear } from '@/lib/utils/dateHelpers';

type ProvisionFields = Pick<Expense, 'amount' | 'provision' | 'cashAmount'>;

/** The money a row really moves, signed like `amount`: 0 for an accrual, the whole price for a covered expense. */
export function cashAmountOf(row: ProvisionFields): number {
  if (row.provision === 'accrual') return 0;
  return row.cashAmount ?? row.amount;
}

/**
 * The rows as money that moved: accruals out, covered expenses at their whole price. For whoever compares
 * the flows with the net worth or with an account. Without provisions it returns the same array.
 */
export function toCashRows<T extends ProvisionFields>(rows: T[]): T[] {
  if (!rows.some((row) => row.provision === 'accrual' || row.cashAmount !== undefined)) return rows;
  return rows
    // An aggregated row (lib/utils/expenseTotals.ts) of accruals alone carries `cashAmount: 0`: it is out too.
    .filter((row) => row.provision !== 'accrual' && row.cashAmount !== 0)
    .map((row) => (row.cashAmount === undefined ? row : { ...row, amount: row.cashAmount }));
}

/** What the accruals covered of a row, positive (0 for any other row). */
export function coveredAmountOf(row: Pick<Expense, 'provisionUses'>): number {
  return roundToCents((row.provisionUses ?? []).reduce((sum, use) => sum + use.amount, 0));
}

export interface ProvisionSummary {
  /** The accrual row. */
  row: Expense;
  /** What was set aside, positive. */
  accrued: number;
  used: number;
  /** `accrued − used`, never below 0. */
  left: number;
  /** The rows that use it, oldest first. */
  uses: { row: Expense; amount: number }[];
  /** The month it was expected in has passed and something is still set aside. */
  overdue: boolean;
}

const monthKey = (date: Date): string => {
  const { year, month } = getItalyMonthYear(date);
  return `${year}-${String(month).padStart(2, '0')}`;
};

/**
 * Every accrual with what is left of it: the ones expected first come first (by month, then the ones without
 * a month), the oldest before.
 *
 * @param rows - The account's provision rows, accruals and uses (`useProvisions`); any other row is ignored
 */
export function summarizeProvisions(rows: readonly Expense[], now: Date): ProvisionSummary[] {
  const uses = new Map<string, { row: Expense; amount: number }[]>();
  for (const row of rows) {
    for (const use of row.provisionUses ?? []) {
      const list = uses.get(use.expenseId) ?? [];
      list.push({ row, amount: use.amount });
      uses.set(use.expenseId, list);
    }
  }
  const thisMonth = monthKey(now);
  return rows
    .filter((row) => row.provision === 'accrual')
    .map((row) => {
      const own = (uses.get(row.id) ?? []).sort((a, b) => a.row.date.getTime() - b.row.date.getTime());
      const accrued = roundToCents(Math.abs(row.amount));
      const used = roundToCents(own.reduce((sum, use) => sum + use.amount, 0));
      const left = Math.max(0, roundToCents(accrued - used));
      return { row, accrued, used, left, uses: own, overdue: left > 0 && !!row.provisionDue && row.provisionDue < thisMonth };
    })
    .sort((a, b) => {
      const dueA = a.row.provisionDue ?? '9999-99';
      const dueB = b.row.provisionDue ?? '9999-99';
      return dueA < dueB ? -1 : dueA > dueB ? 1 : a.row.date.getTime() - b.row.date.getTime();
    });
}

/** What is still set aside in all, positive. */
export function totalSetAside(summaries: readonly ProvisionSummary[]): number {
  return roundToCents(summaries.reduce((sum, item) => sum + item.left, 0));
}

export interface AvailableProvision {
  id: string;
  row: Expense;
  /** What this expense can take: what is left, plus what it already took when it is being edited. */
  available: number;
}

/**
 * The accruals an expense of `categoryId` dated `date` can use: same category, set aside in that month or
 * before. `editing` is the saved row being edited: what it already took is available to it again.
 */
export function availableFor(
  summaries: readonly ProvisionSummary[],
  categoryId: string | undefined,
  date: Date | undefined,
  editing?: Pick<Expense, 'id'> | null,
): AvailableProvision[] {
  if (!categoryId || !date) return [];
  const until = monthKey(date);
  return summaries
    .filter((item) => item.row.categoryId === categoryId && monthKey(item.row.date) <= until)
    .map((item) => {
      const own = item.uses.filter((use) => use.row.id === editing?.id).reduce((sum, use) => sum + use.amount, 0);
      return { id: item.row.id, row: item.row, available: roundToCents(item.left + own) };
    })
    .filter((item) => item.available > 0);
}

export interface AppliedProvisions {
  /** What counts in the month, positive. */
  counted: number;
  covered: number;
  uses: ProvisionUse[];
  /** What the chosen accruals still hold after this expense, one entry per accrual used and not emptied. */
  leftovers: { id: string; row: Expense; amount: number }[];
}

/** An expense of `total` euro over the accruals chosen for it, in their order: each covers what the ones before left. */
export function applyProvisions(total: number, chosen: readonly AvailableProvision[]): AppliedProvisions {
  let toCover = roundToCents(Math.max(0, total));
  const uses: ProvisionUse[] = [];
  const leftovers: AppliedProvisions['leftovers'] = [];
  for (const item of chosen) {
    const amount = Math.min(item.available, toCover);
    toCover = roundToCents(toCover - amount);
    // An accrual the ones before made useless is not touched: it is not a leftover of this expense.
    if (amount === 0) continue;
    uses.push({ expenseId: item.id, amount });
    const left = roundToCents(item.available - amount);
    if (left > 0) leftovers.push({ id: item.id, row: item.row, amount: left });
  }
  return { counted: toCover, covered: roundToCents(Math.max(0, total) - toCover), uses, leftovers };
}

/** Why a write on a provision row is refused; the caller says it (`describeProvisionRefusal`). */
export type ProvisionRefusal =
  | { kind: 'gone' }
  | { kind: 'too-much'; available: number }
  | { kind: 'below-used'; used: number }
  | { kind: 'in-use'; use: Expense }
  | { kind: 'type' };

/** Whether `uses` still fit in the accruals as they are stored now; null = they do. */
export function checkUses(summaries: readonly ProvisionSummary[], uses: readonly ProvisionUse[], editingId?: string): ProvisionRefusal | null {
  for (const use of uses) {
    const item = summaries.find((summary) => summary.row.id === use.expenseId);
    if (!item) return { kind: 'gone' };
    const own = item.uses.filter((entry) => entry.row.id === editingId).reduce((sum, entry) => sum + entry.amount, 0);
    const available = roundToCents(item.left + own);
    if (roundToCents(use.amount) > available) return { kind: 'too-much', available };
  }
  return null;
}

/** Whether an accrual can become `next` (null = deleted); null = it can. */
export function checkAccrualChange(item: ProvisionSummary, next: { amount: number; categoryId: string } | null): ProvisionRefusal | null {
  if (item.uses.length === 0) return null;
  const { row: use } = item.uses[item.uses.length - 1];
  if (!next || next.categoryId !== item.row.categoryId) return { kind: 'in-use', use };
  return roundToCents(Math.abs(next.amount)) < item.used ? { kind: 'below-used', used: item.used } : null;
}

/** An accrual once its leftover is given back to savings: only what was used stays; 0 = the row goes. */
export function amountAfterRelease(item: ProvisionSummary): number {
  return item.used;
}

/**
 * Money that moved minus what counted, over the rows already happened: +400 in the month 400 € are set aside,
 * −400 in the one they are paid. What tells the month's savings from the change of the accounts.
 */
export function setAsideFlow(rows: readonly Expense[], now: Date): number {
  const todayIso = getItalyDateIso(now);
  const happened = rows.filter((row) => row.provision && getItalyDateIso(row.date) <= todayIso);
  return roundToCents(happened.reduce((sum, row) => sum + cashAmountOf(row) - row.amount, 0));
}
