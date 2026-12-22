/**
 * One spending type (D-CF42, doc/cashflow-revisione/README.md § 8): what is read from a document written
 * before it, and which row is «Fissa».
 */
import { describe, expect, it } from 'vitest';
import { isFixedExpense, normalizeExpenseType, withNormalizedType } from '@/lib/utils/expenseKind';
import { summarizePeriodCashflow } from '@/lib/utils/tracciamentoSummary';
import { buildMonthTotals, aggregatedRowsOf } from '@/lib/utils/expenseTotals';
import { canStartSeries } from '@/lib/utils/recurrenceDates';
import type { Expense } from '@/types/expenses';

const stored = (id: string, type: string, amount: number, categoryId: string) => ({
  id,
  userId: 'u1',
  type,
  amount,
  categoryId,
  categoryName: categoryId,
  currency: 'EUR',
  date: new Date(2026, 2, 10, 12),
});

describe('normalizeExpenseType', () => {
  it('reads the legacy «fissa» as spending and leaves every other type', () => {
    expect(['fixed', 'variable', 'debt', 'income', 'transfer'].map(normalizeExpenseType)).toEqual(['variable', 'variable', 'debt', 'income', 'transfer']);
  });

  it('keeps every other field of the document', () => {
    expect(withNormalizedType(stored('a', 'fixed', -800, 'casa'))).toEqual(stored('a', 'variable', -800, 'casa'));
  });
});

describe('the figures do not move', () => {
  const documents = [
    stored('a', 'fixed', -800, 'casa'),
    stored('b', 'variable', -120, 'utenze'),
    stored('c', 'debt', -300, 'mutuo'),
    stored('d', 'income', 2500, 'stipendio'),
    stored('e', 'transfer', 400, 'giro'),
  ];

  it('a month with legacy rows has the same income and spending', () => {
    const read = documents.map((d) => withNormalizedType(d) as Expense);
    // 800 + 120 + 300 = 1220 of spending, 2500 of income: the transfer is neither.
    expect(summarizePeriodCashflow(read)).toMatchObject({ income: 2500, expenses: 1220 });
  });

  it('a month of totals stored with «fixed» cells gives one row per category, same sums, spending type', () => {
    const totals = buildMonthTotals(documents as unknown as Expense[]);
    const legacy = { ...totals, builtAt: 0 as never, cells: totals.cells.map((c) => (c.categoryId === 'casa' ? { ...c, type: 'fixed' as never } : c)) };
    const rows = aggregatedRowsOf('u1', { year: 2026, month: 3 }, legacy);
    expect(Object.fromEntries(rows.map((r) => [r.categoryId, [r.type, r.amount]]))).toEqual({
      casa: ['variable', -800],
      utenze: ['variable', -120],
      mutuo: ['debt', -300],
      stipendio: ['income', 2500],
      giro: ['transfer', 400],
    });
  });
});

describe('isFixedExpense', () => {
  it('is a spending row that recurs or is an instalment, whatever its category', () => {
    expect(isFixedExpense({ type: 'variable', isRecurring: true })).toBe(true);
    expect(isFixedExpense({ type: 'variable', isInstallment: true })).toBe(true);
    expect(isFixedExpense({ type: 'variable' })).toBe(false);
    // A debt is a debt: its own type already says it comes back.
    expect(isFixedExpense({ type: 'debt', isRecurring: true })).toBe(false);
  });
});

describe('canStartSeries', () => {
  it('a row of no series can become the first of one', () => {
    expect(canStartSeries({})).toBe(true);
  });

  it('a row of a series, an instalment or a fee cannot', () => {
    for (const row of [{ isRecurring: true }, { recurringParentId: 'r' }, { isInstallment: true }, { installmentParentId: 'i' }, { feeOfTransferId: 'x' }, { feeOfTradeId: 't' }]) {
      expect(canStartSeries(row)).toBe(false);
    }
  });
});
