/**
 * Unit tests for budgetUtils.ts — budget actuals, comparison, reconcile,
 * overall-budget validation, period actuals, spending forecast, insights and alerts.
 *
 * All functions are pure (no Firebase, no side effects).
 * getItalyYear/getItalyMonth use new Date() internally → vi.useFakeTimers() required
 * when testing functions that call them without an argument.
 *
 * Expense amount sign convention: expenses are stored as negative numbers,
 * income as positive. All returned spending totals are positive (Math.abs applied).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import {
  getActualForItem,
  getMonthlyActualsForItem,
  getMonthActualForItem,
  getPeriodActual,
  getPeriodExpensesForItem,
  getDefaultAmount,
  buildBudgetComparison,
  reconcileBudgetItems,
  validateBudgetAllocation,
  collectMonthItemSpending,
  collectMonthSpending,
  findCrossingDay,
  splitMonthActualForItem,
  splitMonthlyTotalExpenses,
  evaluateBudgetAlerts,
  countsTowardBudget,
  isRetiredTypeBudget,
  OVERALL_BUDGET_KEY,
} from '@/lib/utils/budgetUtils';
import type { Expense, ExpenseCategory } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';

// ---------------------------------------------------------------------------
// Helpers — build minimal fixtures
// ---------------------------------------------------------------------------

function makeExpense(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: crypto.randomUUID(),
    userId: 'u1',
    type: 'variable',
    categoryId: 'cat1',
    categoryName: 'Affitto',
    ...overrides,
    amount: overrides.amount,
    currency: 'EUR',
    date: overrides.date as Date,
    createdAt: overrides.date as Date,
    updatedAt: overrides.date as Date,
  } as Expense;
}

function makeCategory(overrides: Partial<ExpenseCategory> & { id: string; name: string }): ExpenseCategory {
  return {
    userId: 'u1',
    type: 'variable',
    subCategories: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as ExpenseCategory;
}

// Build a monthly expense budget item with sensible defaults.
function makeItem(overrides: Partial<BudgetItem> & { id: string }): BudgetItem {
  return {
    kind: 'expense',
    scope: 'category',
    period: 'monthly',
    amount: 0,
    order: 0,
    ...overrides,
  } as BudgetItem;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const WIDE_ITEM = makeItem({ id: 'b1', categoryId: 'cat1', categoryName: 'Affitto', amount: 1000 });
const CAT_ITEM = makeItem({ id: 'b2', categoryId: 'cat1', categoryName: 'Affitto', amount: 800 });
const SUB_ITEM = makeItem({ id: 'b3', scope: 'subcategory', categoryId: 'cat1', subCategoryId: 'sub1', amount: 200, order: 1 });

// Expenses spread across Jan 2025, Mar 2025, Jan 2024, Mar 2024
const EXPENSES: Expense[] = [
  makeExpense({ type: 'variable', categoryId: 'cat1', amount: -500, date: new Date(2025, 0, 10) }),
  makeExpense({ type: 'variable', categoryId: 'cat1', amount: -300, date: new Date(2025, 0, 20) }),
  makeExpense({ type: 'variable', categoryId: 'cat2', amount: -200, date: new Date(2025, 2, 5) }),
  makeExpense({ type: 'variable', categoryId: 'cat1', amount: -600, date: new Date(2024, 0, 15) }),
  makeExpense({ type: 'variable', categoryId: 'cat1', amount: -400, date: new Date(2024, 2, 1) }),
  makeExpense({ type: 'income', categoryId: 'cat3', amount: 3000, date: new Date(2025, 0, 1) }),
  makeExpense({ type: 'variable', categoryId: 'cat1', subCategoryId: 'sub1', amount: -150, date: new Date(2025, 0, 5) }),
];

// ---------------------------------------------------------------------------
describe('getActualForItem — the year', () => {
  it('sums absolute amounts for the category and the year', () => {
    // 2025 cat1: 500 + 300 + 150 (sub1 is a slice of cat1) = 950
    expect(getActualForItem(WIDE_ITEM, EXPENSES, 2025)).toBeCloseTo(950);
  });

  it('returns 0 when no expenses in year', () => {
    expect(getActualForItem(WIDE_ITEM, EXPENSES, 2020)).toBe(0);
  });

  it('never matches income expenses for an expense item', () => {
    const incomeOnly: Expense[] = [
      makeExpense({ type: 'income', categoryId: 'cat3', amount: 5000, date: new Date(2025, 0, 1) }),
    ];
    expect(getActualForItem(WIDE_ITEM, incomeOnly, 2025)).toBe(0);
  });
});

describe('getActualForItem — income type scope', () => {
  it('matches only positive income transactions', () => {
    const incomeItem = makeItem({ id: 'i1', kind: 'income', scope: 'type', expenseType: 'income', amount: 2500 });
    expect(getActualForItem(incomeItem, EXPENSES, 2025)).toBeCloseTo(3000);
  });
});

describe('getActualForItem — category scope', () => {
  it('sums expenses for matching categoryId regardless of type', () => {
    expect(getActualForItem(CAT_ITEM, EXPENSES, 2025)).toBeCloseTo(950);
  });

  it('excludes other categories', () => {
    const otherCat = makeItem({ id: 'x', categoryId: 'cat2' });
    expect(getActualForItem(otherCat, EXPENSES, 2025)).toBeCloseTo(200);
  });
});

describe('getActualForItem — subcategory scope', () => {
  it('sums only expenses matching both categoryId and subCategoryId', () => {
    expect(getActualForItem(SUB_ITEM, EXPENSES, 2025)).toBeCloseTo(150);
  });

  it('returns 0 when subCategoryId does not match', () => {
    expect(getActualForItem({ ...SUB_ITEM, subCategoryId: 'sub99' }, EXPENSES, 2025)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('getMonthlyActualsForItem', () => {
  it('returns array of 12 entries', () => {
    expect(getMonthlyActualsForItem(WIDE_ITEM, EXPENSES, 2025)).toHaveLength(12);
  });

  it('correctly assigns spending to month index (0-based)', () => {
    const result = getMonthlyActualsForItem(WIDE_ITEM, EXPENSES, 2025);
    expect(result[0]).toBeCloseTo(950); // January
    expect(result[2]).toBe(0); // March (the 200 is cat2)
    expect(result.filter((_, i) => i !== 0).every((v) => v === 0)).toBe(true);
  });
});

describe('getMonthActualForItem', () => {
  it('returns the total for a single month/year', () => {
    expect(getMonthActualForItem(CAT_ITEM, EXPENSES, 2025, 1)).toBeCloseTo(950);
    expect(getMonthActualForItem(CAT_ITEM, EXPENSES, 2025, 2)).toBe(0);
  });
});

// «Fuori dal budget» (owner, 2026-10-17): a purchase made for someone else, refunded later. ONE
// predicate, `countsTowardBudget`, takes the row out of every Budget figure — the ceiling, the
// item, the split, the dated rows the crossing day reads — and out of nothing else.
describe('a row marked excludeFromBudget', () => {
  const amazonForAFriend = makeExpense({ categoryId: 'cat1', amount: -120, date: new Date(2025, 0, 20), excludeFromBudget: true });
  const expenses = [...EXPENSES, amazonForAFriend];

  it('is Budget\'s business only when the flag is absent or false (transfers never are)', () => {
    expect(countsTowardBudget({ type: 'variable' })).toBe(true);
    expect(countsTowardBudget({ type: 'variable', excludeFromBudget: false })).toBe(true);
    expect(countsTowardBudget({ type: 'variable', excludeFromBudget: true })).toBe(false);
    expect(countsTowardBudget({ type: 'transfer' })).toBe(false);
  });

  it('weighs on no ceiling, item, split or dated row', () => {
    expect(getActualForItem(CAT_ITEM, expenses, 2025)).toBe(getActualForItem(CAT_ITEM, EXPENSES, 2025));
    expect(getMonthActualForItem(CAT_ITEM, expenses, 2025, 1)).toBeCloseTo(950);
    const now = new Date(2025, 0, 25, 12);
    expect(splitMonthlyTotalExpenses(expenses, 2025, 1, now)).toEqual(splitMonthlyTotalExpenses(EXPENSES, 2025, 1, now));
    expect(splitMonthActualForItem(CAT_ITEM, expenses, 2025, 1, now)).toEqual(splitMonthActualForItem(CAT_ITEM, EXPENSES, 2025, 1, now));
    expect(collectMonthSpending(expenses, 2025, 1).some((row) => row.amount === 120)).toBe(false);
    expect(collectMonthItemSpending(CAT_ITEM, expenses, 2025, 1).some((row) => row.amount === 120)).toBe(false);
    expect(getPeriodExpensesForItem(CAT_ITEM, expenses, now)).not.toContain(amazonForAFriend);
  });

});

describe('getPeriodActual', () => {
  it('uses the current month for a monthly budget', () => {
    const monthly = makeItem({ id: 'm', categoryId: 'cat1', period: 'monthly' });
    expect(getPeriodActual(monthly, EXPENSES, new Date(2025, 0, 15, 12))).toBeCloseTo(950); // Jan
    expect(getPeriodActual(monthly, EXPENSES, new Date(2025, 5, 15, 12))).toBe(0); // June
  });

  it('uses the whole year (YTD) for an annual budget', () => {
    const annual = makeItem({ id: 'a', categoryId: 'cat1', period: 'annual' });
    expect(getPeriodActual(annual, EXPENSES, new Date(2025, 5, 15, 12))).toBeCloseTo(950); // full 2025
  });
});

// ---------------------------------------------------------------------------
describe('getPeriodExpensesForItem', () => {
  it('returns the current-month matching expenses for a monthly budget, sorted by amount desc', () => {
    const monthly = makeItem({ id: 'm', categoryId: 'cat1', period: 'monthly' });
    const result = getPeriodExpensesForItem(monthly, EXPENSES, new Date(2025, 0, 15, 12)); // Jan
    expect(result.map((e) => Math.abs(e.amount))).toEqual([500, 300, 150]);
  });

  it('returns no expenses for a month with no matching spend', () => {
    const monthly = makeItem({ id: 'm', categoryId: 'cat1', period: 'monthly' });
    expect(getPeriodExpensesForItem(monthly, EXPENSES, new Date(2025, 5, 15, 12))).toEqual([]); // June
  });

  it('returns the whole year (YTD) matching expenses for an annual budget', () => {
    const annual = makeItem({ id: 'a', categoryId: 'cat1', period: 'annual' });
    const result = getPeriodExpensesForItem(annual, EXPENSES, new Date(2025, 5, 15, 12));
    expect(result.map((e) => Math.abs(e.amount))).toEqual([500, 300, 150]);
  });

  it('reconciles exactly with getPeriodActual for the same item and date', () => {
    const annual = makeItem({ id: 'a', categoryId: 'cat1', period: 'annual' });
    const now = new Date(2025, 5, 15, 12);
    const listed = getPeriodExpensesForItem(annual, EXPENSES, now).reduce(
      (sum, e) => sum + Math.abs(e.amount),
      0
    );
    expect(listed).toBeCloseTo(getPeriodActual(annual, EXPENSES, now));
  });

  it('excludes transfers', () => {
    const monthly = makeItem({ id: 'm', categoryId: 'cat1', period: 'monthly' });
    const withTransfer = [
      ...EXPENSES,
      makeExpense({ type: 'transfer', categoryId: 'cat1', amount: -999, date: new Date(2025, 0, 8) }),
    ];
    const result = getPeriodExpensesForItem(monthly, withTransfer, new Date(2025, 0, 15, 12));
    expect(result.some((e) => e.type === 'transfer')).toBe(false);
    expect(result.map((e) => Math.abs(e.amount))).toEqual([500, 300, 150]);
  });
});

// ---------------------------------------------------------------------------
describe('getDefaultAmount', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns previous year annual total / 12 for a monthly budget', () => {
    const partial = { kind: 'expense', scope: 'category', categoryId: 'cat1' } as const;
    expect(getDefaultAmount(partial, EXPENSES, 2024)).toBeCloseTo(950 / 12, 1);
  });

  it('returns the full previous-year total for an annual budget', () => {
    const partial = { kind: 'expense', scope: 'category', categoryId: 'cat1' } as const;
    expect(getDefaultAmount(partial, EXPENSES, 2024, 'annual')).toBeCloseTo(950, 1);
  });

  it('falls back to earlier year if previous year has no data', () => {
    const partial = { kind: 'expense', scope: 'category', categoryId: 'cat2' } as const;
    expect(getDefaultAmount(partial, EXPENSES, 2024)).toBeCloseTo(200 / 12, 1);
  });

  it('returns 0 when no historical data exists', () => {
    const partial = { kind: 'expense', scope: 'category', categoryId: 'cat_unknown' } as const;
    expect(getDefaultAmount(partial, EXPENSES, 2024)).toBe(0);
  });

  it('returns 0 when historyStartYear >= currentYear', () => {
    const partial = { kind: 'expense', scope: 'category', categoryId: 'cat1' } as const;
    expect(getDefaultAmount(partial, EXPENSES, 2026)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('buildBudgetComparison', () => {
  it('populates totals and arrays', () => {
    const result = buildBudgetComparison(WIDE_ITEM, EXPENSES, 2025, 2024);
    expect(result.currentYearTotal).toBeCloseTo(950);
    expect(result.previousYearTotal).toBeCloseTo(1000);
    expect(result.historicalAverage).toBeCloseTo(1000);
    expect(result.currentYearMonthly).toHaveLength(12);
  });

  it('computes budgetUsedRatio against the annual budget (monthly amount × 12)', () => {
    const result = buildBudgetComparison(WIDE_ITEM, EXPENSES, 2025, 2024);
    expect(result.budgetUsedRatio).toBeCloseTo(950 / 12000, 3);
  });

  it('uses the amount directly for an annual budget', () => {
    const annual = makeItem({ id: 'a', categoryId: 'cat1', amount: 12000, period: 'annual' });
    const result = buildBudgetComparison(annual, EXPENSES, 2025, 2024);
    expect(result.budgetUsedRatio).toBeCloseTo(950 / 12000, 3);
  });
});

// ---------------------------------------------------------------------------
describe('reconcileBudgetItems', () => {
  const categories: ExpenseCategory[] = [
    makeCategory({ id: 'cat1', name: 'Affitto', type: 'variable', subCategories: [{ id: 'sub1', name: 'Garage' }] }),
    makeCategory({ id: 'cat3', name: 'Stipendio', type: 'income' }),
  ];

  it('keeps a category item and refreshes its denormalized name', () => {
    const stale: BudgetItem = { ...CAT_ITEM, categoryName: 'Vecchio nome' };
    const result = reconcileBudgetItems(categories, [stale]);
    expect(result).toHaveLength(1);
    expect(result[0].categoryName).toBe('Affitto');
    expect(result[0].kind).toBe('expense');
  });

  it('derives income kind from an income category', () => {
    const incomeCat = makeItem({ id: 'i', categoryId: 'cat3', amount: 2000 });
    expect(reconcileBudgetItems(categories, [incomeCat])[0].kind).toBe('income');
  });

  it('drops items whose category was deleted', () => {
    const orphan = makeItem({ id: 'o', categoryId: 'gone', amount: 100 });
    expect(reconcileBudgetItems(categories, [orphan])).toHaveLength(0);
  });

  it('drops a subcategory item whose subcategory was deleted but keeps a valid one', () => {
    const orphanSub: BudgetItem = { ...SUB_ITEM, id: 'os', subCategoryId: 'gone' };
    const result = reconcileBudgetItems(categories, [{ ...SUB_ITEM }, orphanSub]);
    expect(result).toHaveLength(1);
    expect(result[0].subCategoryName).toBe('Garage');
  });

  it('never auto-creates items for categories without a budget', () => {
    expect(reconcileBudgetItems(categories, [])).toHaveLength(0);
  });

  it('always keeps type-scope items', () => {
    expect(reconcileBudgetItems(categories, [WIDE_ITEM])).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe('validateBudgetAllocation', () => {
  const groceries = makeItem({ id: 'g', categoryId: 'c1', amount: 700 });
  const dining = makeItem({ id: 'd', categoryId: 'c2', amount: 500, order: 1 });
  const transport = makeItem({ id: 't', categoryId: 'c3', amount: 300, order: 2 });
  const salary = makeItem({ id: 's', kind: 'income', categoryId: 'c4', amount: 2500 });
  const vacationsAnnual = makeItem({ id: 'v', categoryId: 'c5', amount: 2000, period: 'annual' });

  it('is valid when allocation is within the overall budget', () => {
    const result = validateBudgetAllocation([groceries, dining, transport], 2000);
    expect(result.valid).toBe(true);
    expect(result.allocated).toBe(1500);
    expect(result.available).toBe(500);
  });

  it('is invalid when category budgets exceed the overall budget', () => {
    const result = validateBudgetAllocation([groceries, dining, transport], 1000);
    expect(result.valid).toBe(false);
    expect(result.available).toBe(-500);
  });

  it('ignores income budgets in the allocation', () => {
    expect(validateBudgetAllocation([groceries, salary], 2000).allocated).toBe(700);
  });

  it('excludes subcategory budgets from the allocation sum', () => {
    expect(validateBudgetAllocation([groceries, SUB_ITEM], 1000).allocated).toBe(700);
  });

  it('excludes annual budgets from the monthly allocation sum', () => {
    expect(validateBudgetAllocation([groceries, vacationsAnnual], 1000).allocated).toBe(700);
  });

  it('is always valid when no overall budget is set', () => {
    expect(validateBudgetAllocation([groceries, dining], undefined).valid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('splitMonthlyTotalExpenses and splitMonthActualForItem', () => {
  // March 15th 2026 at noon: rows up to today are booked, a row on the 27th is scheduled.
  const now = new Date(2026, 2, 15, 12);
  const groceries = makeItem({ id: 'g', categoryId: 'c1', categoryName: 'Spesa', amount: 400 });
  const expenses: Expense[] = [
    makeExpense({ categoryId: 'c1', amount: -300, date: new Date(2026, 2, 10) }),
    makeExpense({ categoryId: 'c1', amount: -50, date: new Date(2026, 2, 27) }), // recurring, still ahead
    makeExpense({ categoryId: 'c2', amount: -90, date: new Date(2026, 2, 8) }),
    makeExpense({ type: 'income', categoryId: 'inc', amount: 2000, date: new Date(2026, 2, 3) }),
    makeExpense({ type: 'transfer', categoryId: 'c1', amount: -500, date: new Date(2026, 2, 9) }),
  ];

  it('splits the month total at today, income and transfers out', () => {
    expect(splitMonthlyTotalExpenses(expenses, 2026, 3, now)).toEqual({ spentToDate: 390, scheduled: 50 });
  });

  it('splits one item the same way', () => {
    expect(splitMonthActualForItem(groceries, expenses, 2026, 3, now)).toEqual({ spentToDate: 300, scheduled: 50 });
  });

  it('a midnight row dated today is booked, not scheduled', () => {
    const today = [makeExpense({ categoryId: 'c1', amount: -20, date: new Date(2026, 2, 15) })];
    expect(splitMonthActualForItem(groceries, today, 2026, 3, now).spentToDate).toBe(20);
  });
});

// ---------------------------------------------------------------------------
describe('findCrossingDay', () => {
  it('names the first day the running total exceeds the limit, rows summed by day', () => {
    const entries = [
      { day: 1, amount: 1150 },
      { day: 13, amount: 900 },
      { day: 13, amount: 1000 }, // the two of the 13th cross together
      { day: 20, amount: 50 },
    ];
    expect(findCrossingDay(entries, 3000)).toBe(13);
    expect(findCrossingDay(entries, 2050)).toBe(13); // 1150 + 1900 = 3050 > 2050 on the 13th
    expect(findCrossingDay(entries, 3100)).toBeNull();
    expect(findCrossingDay(entries, 0)).toBeNull();
  });

  it('crosses only when the total goes PAST the limit', () => {
    expect(findCrossingDay([{ day: 5, amount: 100 }], 100)).toBeNull();
    expect(findCrossingDay([{ day: 5, amount: 100.01 }], 100)).toBe(5);
  });

  it('collects the month spending rows by Italian calendar day, income and transfers out', () => {
    const expenses: Expense[] = [
      makeExpense({ categoryId: 'c1', amount: -300, date: new Date(2026, 2, 10) }),
      // Late evening by the ITALIAN clock: the day is read in Rome, so the fixture is named there
      // too, or a suite running in UTC sees the 11th (2026-10-08).
      makeExpense({ categoryId: 'c2', amount: -90, date: fromZonedTime('2026-03-10T23:30:00', 'Europe/Rome') }),
      makeExpense({ type: 'income', categoryId: 'inc', amount: 2000, date: new Date(2026, 2, 3) }),
      makeExpense({ type: 'transfer', categoryId: 'c1', amount: -500, date: new Date(2026, 2, 9) }),
      makeExpense({ categoryId: 'c1', amount: -10, date: new Date(2026, 3, 1) }),
    ];
    expect(collectMonthSpending(expenses, 2026, 3)).toEqual([
      { day: 10, amount: 300 },
      { day: 10, amount: 90 },
    ]);
    const groceries = makeItem({ id: 'g', categoryId: 'c1', amount: 400 });
    expect(collectMonthItemSpending(groceries, expenses, 2026, 3)).toEqual([{ day: 10, amount: 300 }]);
  });
});

// ---------------------------------------------------------------------------
describe('evaluateBudgetAlerts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 12)); // March 15 2026
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const groceries = makeItem({ id: 'g', categoryId: 'c1', categoryName: 'Spesa', amount: 400 });
  const dining = makeItem({ id: 'd', categoryId: 'c2', categoryName: 'Ristoranti', amount: 300, order: 1 });
  const rent = makeItem({ id: 'r', categoryId: 'c-home', categoryName: 'Casa', amount: 1300, order: 2 });

  // March 2026: groceries 600 (over), dining 90, rent 1150 paid on the 1st
  // (a fixed charge), 110 in a NON-budgeted category and 2000 income (excluded from the total).
  const marchExpenses: Expense[] = [
    makeExpense({ categoryId: 'c1', amount: -600, date: new Date(2026, 2, 10) }),
    makeExpense({ categoryId: 'c2', amount: -90, date: new Date(2026, 2, 8) }),
    makeExpense({ categoryId: 'c-home', type: 'variable', amount: -1150, date: new Date(2026, 2, 1) }),
    makeExpense({ categoryId: 'c3', amount: -110, date: new Date(2026, 2, 12) }),
    makeExpense({ type: 'income', categoryId: 'inc', amount: 2000, date: new Date(2026, 2, 3) }),
  ];

  it('fires an exceeded alert for an over-budget monthly category, with the day it went over', () => {
    const alerts = evaluateBudgetAlerts([groceries, dining], undefined, marchExpenses);
    const grocery = alerts.find((a) => a.label === 'Spesa');
    expect(grocery?.level).toBe('exceeded');
    expect(grocery?.threshold).toBe(100);
    expect(grocery?.crossedOn).toBe(10);
  });

  it('never fires on a pace: 60% spent by the 10th crosses nothing at 75, 90 and 100 (D-CF41)', () => {
    // 180 of 300 = 60%; the pace removed on 2026-12-22 read 180/10 × 31 = 558 and called it an overrun.
    const fast: Expense[] = [makeExpense({ categoryId: 'c2', type: 'variable', amount: -180, date: new Date(2026, 2, 9) })];
    expect(evaluateBudgetAlerts([dining], 300, fast, [75, 90, 100], new Date(2026, 2, 10, 12))).toEqual([]);
  });

  it('fires on the highest threshold crossed', () => {
    const alerts = evaluateBudgetAlerts([rent], undefined, marchExpenses, [50, 75, 90, 100]);
    expect(alerts.find((a) => a.label === 'Casa')?.threshold).toBe(75); // 1150/1300 = 88%
  });

  it('evaluates an annual budget against year-to-date spend', () => {
    // Annual Spesa budget 1000; YTD 2026 c1 = 600 (Mar) + 300 (Feb) = 900 → 90% warning
    const annualGroceries = makeItem({ id: 'ga', categoryId: 'c1', categoryName: 'Spesa', amount: 1000, period: 'annual' });
    const withFeb = [...marchExpenses, makeExpense({ categoryId: 'c1', amount: -300, date: new Date(2026, 1, 5) })];
    const alerts = evaluateBudgetAlerts([annualGroceries], undefined, withFeb);
    const alert = alerts.find((a) => a.label === 'Spesa');
    expect(alert?.level).toBe('warning');
    expect(alert?.threshold).toBe(90);
    expect(alert?.spent).toBeCloseTo(900);
  });

  it('measures the overall budget against ALL month spending, not just budgeted categories', () => {
    const alerts = evaluateBudgetAlerts([groceries, dining], 1500, marchExpenses);
    const overall = alerts.find((a) => a.key === OVERALL_BUDGET_KEY);
    expect(overall?.spent).toBeCloseTo(1950); // 600 + 90 + 1150 + 110; income excluded
    expect(overall?.level).toBe('exceeded');
    expect(overall?.crossedOn).toBe(10); // 1150 (1st) + 90 (8th) + 600 (10th) = 1840 > 1500
  });
});

describe('evaluateBudgetAlerts — a threshold is a fact of what is BOOKED, read against its calendar (2026-09-14)', () => {
  const SEPT_14 = new Date(2026, 8, 14, 12);
  const food = makeItem({ id: 'f', categoryId: 'c-food', categoryName: 'Cibo', amount: 500 });
  const tech = makeItem({ id: 't', categoryId: 'c-tech', categoryName: 'Tecnologia', amount: 1200, period: 'annual' });
  // September on the 14th: 656 booked, a 1297 mortgage dated the 27th; Tecnologia 643 since March.
  const expenses: Expense[] = [
    makeExpense({ categoryId: 'c-food', amount: -656, date: new Date(2026, 8, 10) }),
    makeExpense({ categoryId: 'c-home', type: 'variable', amount: -1297, date: new Date(2026, 8, 27) }),
    makeExpense({ categoryId: 'c-tech', amount: -643, date: new Date(2026, 2, 3) }),
    makeExpense({ categoryId: 'c-tech', amount: -900, date: new Date(2026, 11, 20) }),
  ];

  it('the ceiling counts only what is booked: a row dated after today crosses nothing yet', () => {
    const alerts = evaluateBudgetAlerts([], 3000, expenses, [50, 75, 90, 100], SEPT_14);
    // 656 of 3000 is 22%: no threshold crossed
    expect(alerts.find((a) => a.key === OVERALL_BUDGET_KEY)).toBeUndefined();
    const tight = evaluateBudgetAlerts([], 1200, expenses, [50, 75, 90, 100], SEPT_14);
    const overall = tight.find((a) => a.key === OVERALL_BUDGET_KEY)!;
    expect(overall.spent).toBe(656);
    expect(overall.threshold).toBe(50);
    expect(overall.period).toBe('monthly');
    expect(overall.calendarPct).toBeCloseTo((14 / 30) * 100);
    expect(overall.aheadOfCalendar).toBe(true); // 55% against 47% of the month
  });

  it('a monthly category carries the month’s share and is behind it when its quota is lower', () => {
    const [alert] = evaluateBudgetAlerts([{ ...food, amount: 1400 }], undefined, expenses, [25, 50], SEPT_14);
    expect(alert.label).toBe('Cibo');
    expect(alert.threshold).toBe(25); // 656/1400 = 47% rounds to 47, the calendar to 47: not ahead
    expect(alert.aheadOfCalendar).toBe(false);
    const ahead = evaluateBudgetAlerts([food], undefined, expenses, [25, 50], SEPT_14)[0];
    expect(ahead.aheadOfCalendar).toBe(true); // 131%, exceeded
    expect(ahead.level).toBe('exceeded');
  });

  it('an annual budget reads the YEAR’s share and leaves a December row out of «spent»', () => {
    const [alert] = evaluateBudgetAlerts([tech], undefined, expenses, [50, 75, 90, 100], SEPT_14);
    expect(alert.period).toBe('annual');
    expect(alert.spent).toBe(643); // the 900 of December is in the calendar, not spent
    expect(alert.threshold).toBe(50);
    expect(alert.calendarPct).toBeCloseTo((257 / 365) * 100);
    expect(alert.aheadOfCalendar).toBe(false); // 54% with the year at 70%
  });
});

describe('isRetiredTypeBudget (D-CF42)', () => {
  it('retires a budget over a spending type, and nothing else', () => {
    for (const expenseType of ['variable', 'fixed', 'debt']) expect(isRetiredTypeBudget({ scope: 'type', expenseType })).toBe(true);
    expect(isRetiredTypeBudget({ scope: 'type', expenseType: 'income' })).toBe(false);
    expect(isRetiredTypeBudget({ scope: 'category' })).toBe(false);
    expect(isRetiredTypeBudget({ scope: 'subcategory' })).toBe(false);
  });
});
