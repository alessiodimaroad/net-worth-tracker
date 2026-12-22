// Budget Utility Functions
//
// Pure functions for computing budget actuals, comparisons, crossing days
// and alerts from the allExpenses array. No Firestore dependency — fully testable
// with Vitest, and reused both client-side (Tracciamento) and server-side (email).
//
// Amount sign convention (same as expenseService):
//   Expenses are stored as negative numbers, income as positive.
//   We take Math.abs() when returning totals so callers get positive values.

import { Expense, ExpenseCategory } from '@/types/expenses';
import {
  BudgetAlert,
  BudgetComparison,
  BudgetItem,
  BudgetPeriod,
  DEFAULT_ALERT_THRESHOLDS,
  SpendingSplit,
} from '@/types/budget';
import { getItalyDate, getItalyDateIso, getItalyMonth, getItalyMonthYear, getItalyYear, toDate } from './dateHelpers';

// Stable key for the overall (whole-portfolio) spending budget.
export const OVERALL_BUDGET_KEY = '__overall__';

// ==================== Key Helpers ====================

/**
 * Stable composite key for a budget item used for deduplication and lookups.
 * Exported so both the component and reconcile can use the same key logic.
 */
export function budgetItemKey(item: Pick<BudgetItem, 'scope' | 'expenseType' | 'categoryId' | 'subCategoryId'>): string {
  switch (item.scope) {
    case 'type':
      return `type-${item.expenseType}`;
    case 'category':
      return `cat-${item.categoryId}`;
    case 'subcategory':
      return `sub-${item.categoryId}-${item.subCategoryId}`;
  }
}

/**
 * A budget over a whole spending type («Tutte le variabili», «Tutte le fisse», «Tutti i debiti»):
 * retired by D-CF42, budgets are of categories and subcategories. Every reader of `budgets/{uid}` drops
 * it; the window names what was dropped, and the next «Salva» writes the document without it. The
 * income target over every income stays.
 */
export function isRetiredTypeBudget(item: { scope?: string; expenseType?: string }): boolean {
  return item.scope === 'type' && item.expenseType !== 'income';
}

/** Returns the budget kind a category implies: income categories → 'income'. */
export function categoryKind(category: Pick<ExpenseCategory, 'type'>): 'expense' | 'income' {
  return category.type === 'income' ? 'income' : 'expense';
}

// ==================== Core Matching ====================

/**
 * Whether a row is Budget's business at all — the ONE gate every total, split, projection and
 * alert in this module reads (owner, 2026-10-17). Two rows are not: a transfer (net-zero, it was
 * never spending) and a row marked «Fuori dal budget» (`Expense.excludeFromBudget`: a purchase
 * made for someone else, refunded later — the refund is income the ceiling never sees, so the
 * purchase must not weigh on it either). Everything outside Budget still counts the row.
 */
export function countsTowardBudget(expense: Pick<Expense, 'type' | 'excludeFromBudget'>): boolean {
  if (expense.type === 'transfer') return false;
  return expense.excludeFromBudget !== true;
}

/**
 * Returns true if an expense matches the budget item's scope, kind and identifiers.
 *
 * A type-scope item is the target over every income (the spending ones are retired, D-CF42). Category/subcategory items match by ID regardless of sign —
 * a category is inherently income or expense, so its `kind` is fixed by the category.
 */
function expenseMatchesItem(expense: Expense, item: BudgetItem): boolean {
  if (!countsTowardBudget(expense)) return false;

  switch (item.scope) {
    case 'type':
      return expense.type === 'income' && expense.amount > 0;
    case 'category':
      return expense.categoryId === item.categoryId;
    case 'subcategory':
      return (
        expense.categoryId === item.categoryId &&
        expense.subCategoryId === item.subCategoryId
      );
    default:
      return false;
  }
}

// ==================== Annual and Monthly Actuals ====================

/**
 * Returns the total absolute EUR amount for a budget item in a given year.
 *
 * Amounts are stored as negatives in the DB; we return a positive total.
 * Multi-currency expenses are summed as-is (no conversion), matching the
 * behavior of existing cashflow tabs.
 */
export function getActualForItem(
  item: BudgetItem,
  expenses: Expense[],
  year: number
): number {
  let total = 0;
  for (const expense of expenses) {
    const expYear = getItalyYear(toDate(expense.date));
    if (expYear !== year) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    total += Math.abs(expense.amount);
  }
  return total;
}

/**
 * Returns monthly spending breakdown for a budget item in a given year.
 * Always returns 12 entries (one per calendar month), zero for months
 * with no matching expenses. Index 0 = January, index 11 = December.
 */
export function getMonthlyActualsForItem(
  item: BudgetItem,
  expenses: Expense[],
  year: number
): number[] {
  const monthly = new Array<number>(12).fill(0);
  for (const expense of expenses) {
    const { month, year: expYear } = getItalyMonthYear(toDate(expense.date));
    if (expYear !== year) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    monthly[month - 1] += Math.abs(expense.amount);
  }
  return monthly;
}

/** Returns the absolute EUR total for a budget item in a single month of a year. */
export function getMonthActualForItem(
  item: BudgetItem,
  expenses: Expense[],
  year: number,
  month: number
): number {
  let total = 0;
  for (const expense of expenses) {
    const { month: expMonth, year: expYear } = getItalyMonthYear(toDate(expense.date));
    if (expYear !== year || expMonth !== month) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    total += Math.abs(expense.amount);
  }
  return total;
}

/**
 * The month's total spending split at `now`: booked up to today versus dated after it
 * (instalments, recurring rows of the rest of the month) — declared, never spent.
 */
export function splitMonthlyTotalExpenses(
  expenses: Expense[],
  year: number,
  month: number,
  now: Date
): SpendingSplit {
  let spentToDate = 0;
  let scheduled = 0;
  const todayIso = getItalyDateIso(now);
  for (const expense of expenses) {
    if (!countsTowardBudget(expense)) continue;
    if (expense.amount >= 0) continue;
    const date = toDate(expense.date);
    const { month: expMonth, year: expYear } = getItalyMonthYear(date);
    if (expYear !== year || expMonth !== month) continue;
    if (getItalyDateIso(date) > todayIso) scheduled += Math.abs(expense.amount);
    else spentToDate += Math.abs(expense.amount);
  }
  return { spentToDate, scheduled };
}

/**
 * A budget item's YEAR spending split at `now`: booked up to today versus dated after it. The
 * annual alerts read the former — a December row already in the calendar is not a threshold
 * crossed in September.
 */
export function splitYearActualForItem(item: BudgetItem, expenses: Expense[], year: number, now: Date): SpendingSplit {
  let spentToDate = 0;
  let scheduled = 0;
  const todayIso = getItalyDateIso(now);
  for (const expense of expenses) {
    const date = toDate(expense.date);
    if (getItalyYear(date) !== year) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    if (getItalyDateIso(date) > todayIso) scheduled += Math.abs(expense.amount);
    else spentToDate += Math.abs(expense.amount);
  }
  return { spentToDate, scheduled };
}

/** A budget item's month spending split at `now` (see splitMonthlyTotalExpenses). */
export function splitMonthActualForItem(
  item: BudgetItem,
  expenses: Expense[],
  year: number,
  month: number,
  now: Date
): SpendingSplit {
  let spentToDate = 0;
  let scheduled = 0;
  const todayIso = getItalyDateIso(now);
  for (const expense of expenses) {
    const date = toDate(expense.date);
    const { month: expMonth, year: expYear } = getItalyMonthYear(date);
    if (expYear !== year || expMonth !== month) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    if (getItalyDateIso(date) > todayIso) scheduled += Math.abs(expense.amount);
    else spentToDate += Math.abs(expense.amount);
  }
  return { spentToDate, scheduled };
}

/**
 * Returns the spend a budget item is measured against for its period, relative
 * to `now`: monthly → the current month's spend; annual → the year-to-date spend.
 */
export function getPeriodActual(item: BudgetItem, expenses: Expense[], now: Date = new Date()): number {
  const year = getItalyYear(now);
  if (item.period === 'annual') {
    return getActualForItem(item, expenses, year);
  }
  return getMonthActualForItem(item, expenses, year, getItalyMonth(now));
}

/**
 * Returns the individual expenses a budget item matches in its current period,
 * relative to `now`, sorted by absolute amount descending (largest first).
 *
 * Period window mirrors getPeriodActual: monthly → the current month; annual →
 * the current year (year-to-date). Reuses expenseMatchesItem so the listed
 * expenses always reconcile with the total getPeriodActual reports — the email's
 * per-expense breakdown can never disagree with the row's spent amount.
 */
export function getPeriodExpensesForItem(
  item: BudgetItem,
  expenses: Expense[],
  now: Date = new Date()
): Expense[] {
  const year = getItalyYear(now);
  const month = item.period === 'annual' ? null : getItalyMonth(now);

  const matched: Expense[] = [];
  for (const expense of expenses) {
    const { month: expMonth, year: expYear } = getItalyMonthYear(toDate(expense.date));
    if (expYear !== year) continue;
    if (month !== null && expMonth !== month) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    matched.push(expense);
  }
  return matched.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

// ==================== Default Pre-fill ====================

/**
 * Computes the suggested default amount for a new budget item from history.
 *
 * Uses the most recent prior year with data: the full annual total for an
 * annual budget, or that total / 12 for a monthly budget. Returns 0 when no
 * historical data exists (so the input field starts empty).
 */
export function getDefaultAmount(
  item: Pick<BudgetItem, 'kind' | 'scope' | 'expenseType' | 'categoryId' | 'subCategoryId'>,
  expenses: Expense[],
  historyStartYear: number,
  period: BudgetItem['period'] = 'monthly'
): number {
  const currentYear = getItalyYear();
  const previousYear = currentYear - 1;

  const yearsToTry: number[] = [];
  for (let y = previousYear; y >= historyStartYear; y--) {
    yearsToTry.push(y);
  }
  if (yearsToTry.length === 0) return 0;

  const probe = { ...item, id: '', amount: 0, order: 0, period } as BudgetItem;
  for (const year of yearsToTry) {
    const annual = getActualForItem(probe, expenses, year);
    if (annual > 0) return period === 'annual' ? annual : annual / 12;
  }

  return 0;
}

// ==================== Comparison Builder ====================

/**
 * Builds the full BudgetComparison object for a single budget item.
 *
 * budgetUsedRatio = currentYearTotal / annual budget (amount, or amount×12 if monthly).
 */
export function buildBudgetComparison(
  item: BudgetItem,
  expenses: Expense[],
  currentYear: number,
  historyStartYear: number
): BudgetComparison {
  const previousYear = currentYear - 1;

  const currentYearTotal = getActualForItem(item, expenses, currentYear);
  const previousYearTotal = getActualForItem(item, expenses, previousYear);

  const currentYearMonthly = getMonthlyActualsForItem(item, expenses, currentYear);
  const previousYearMonthly = getMonthlyActualsForItem(item, expenses, previousYear);

  const historicalYears: number[] = [];
  for (let y = historyStartYear; y < currentYear; y++) {
    historicalYears.push(y);
  }

  let historicalAverage = 0;
  const historicalMonthlyAverage = new Array<number>(12).fill(0);

  if (historicalYears.length > 0) {
    const annualTotals = historicalYears.map((y) => getActualForItem(item, expenses, y));
    historicalAverage = annualTotals.reduce((a, b) => a + b, 0) / historicalYears.length;

    const monthlyTotals = historicalYears.map((y) => getMonthlyActualsForItem(item, expenses, y));
    for (let m = 0; m < 12; m++) {
      const sum = monthlyTotals.reduce((acc, yearData) => acc + yearData[m], 0);
      historicalMonthlyAverage[m] = sum / historicalYears.length;
    }
  }

  const annualBudget = item.period === 'annual' ? item.amount : item.amount * 12;
  const budgetUsedRatio = annualBudget > 0 ? currentYearTotal / annualBudget : 0;

  return {
    item,
    currentYearTotal,
    previousYearTotal,
    historicalAverage,
    currentYearMonthly,
    previousYearMonthly,
    historicalMonthlyAverage,
    budgetUsedRatio,
  };
}

// ==================== Reconcile (opt-in) ====================

/**
 * Reconciles the user's saved budget items against the live categories.
 *
 * Budgets are opt-in: this function never auto-creates an item per category.
 * It keeps only the items the user explicitly created whose target still exists,
 * refreshes denormalized names and `kind` from the live category, and drops
 * orphans (category/subcategory deleted). Type-scope items are always kept.
 * User-set `amount`, `period` and `order` are preserved.
 */
export function reconcileBudgetItems(
  categories: ExpenseCategory[],
  existingItems: BudgetItem[]
): BudgetItem[] {
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const reconciled: BudgetItem[] = [];
  for (const item of existingItems) {
    if (item.scope === 'type') {
      reconciled.push(item);
      continue;
    }

    const category = item.categoryId ? categoryById.get(item.categoryId) : undefined;
    if (!category) continue; // orphan — category deleted

    if (item.scope === 'subcategory') {
      const sub = category.subCategories.find((s) => s.id === item.subCategoryId);
      if (!sub) continue; // orphan — subcategory deleted
      reconciled.push({
        ...item,
        kind: categoryKind(category),
        categoryName: category.name,
        subCategoryName: sub.name,
      });
      continue;
    }

    reconciled.push({
      ...item,
      kind: categoryKind(category),
      categoryName: category.name,
    });
  }

  return reconciled;
}

// ==================== Overall Budget Validation ====================

export interface BudgetAllocationValidation {
  valid: boolean;
  overall: number;
  // Sum of top-level expense budgets (type + category scope; subcategory excluded
  // to avoid double-counting a slice already covered by its parent category).
  allocated: number;
  available: number; // overall − allocated (negative when over-allocated)
}

/**
 * Validates that the sum of expense budgets does not exceed the overall budget.
 * Income budgets are never counted — the overall budget is a spending ceiling.
 * When no overall budget is set, the allocation is always valid.
 */
export function validateBudgetAllocation(
  items: BudgetItem[],
  overallMonthlyAmount: number | undefined
): BudgetAllocationValidation {
  const overall = overallMonthlyAmount ?? 0;
  // Only monthly expense ceilings consume the monthly overall budget. Annual
  // budgets are a different unit; subcategory budgets are slices of a category.
  const allocated = items
    .filter((i) => i.kind === 'expense' && i.scope !== 'subcategory' && i.period === 'monthly')
    .reduce((sum, i) => sum + i.amount, 0);
  const available = overall - allocated;
  return {
    valid: overall <= 0 || allocated <= overall,
    overall,
    allocated,
    available,
  };
}

// ==================== The month's calendar ====================

/** Number of days in the calendar month of `date` (Italy timezone). */
function daysInMonthFor(date: Date): number {
  const italy = getItalyDate(date);
  return new Date(italy.getFullYear(), italy.getMonth() + 1, 0).getDate();
}

/** Day of month (1-31) for `date` in Italy timezone, clamped to the month length. */
function dayOfMonthFor(date: Date): number {
  return Math.min(getItalyDate(date).getDate(), daysInMonthFor(date));
}

export interface BudgetCalendar {
  dayOfMonth: number;
  daysInMonth: number;
  daysLeft: number;
}

/** The month's calendar as the budget layer reads it: day, length, days left. */
export function resolveBudgetCalendar(now: Date): BudgetCalendar {
  const daysInMonth = daysInMonthFor(now);
  const dayOfMonth = dayOfMonthFor(now);
  return { dayOfMonth, daysInMonth, daysLeft: Math.max(0, daysInMonth - dayOfMonth) };
}

export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

/** Day of year from calendar fields, so DST never shifts it (AGENTS.md § Commands, `TZ=Europe/Rome`). */
export function dayOfYear(date: Date): number {
  return Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 86_400_000);
}

/** Share of the year elapsed at `now`, 0-100, on the Italian calendar — the annual budgets' mark. */
export function yearElapsedPctAt(now: Date): number {
  const italy = getItalyDate(now);
  return (dayOfYear(italy) / daysInYear(italy.getFullYear())) * 100;
}

// ==================== The day a limit is crossed ====================

/** A dated amount of the month, the unit the crossing-day scan works on. */
export interface DatedAmount {
  /** Day of the month (1-31), Italy timezone. */
  day: number;
  amount: number;
}

/** The month's spending rows as dated amounts (income, transfers and the rows «fuori dal budget» out), unsorted. */
export function collectMonthSpending(expenses: Expense[], year: number, month: number): DatedAmount[] {
  const out: DatedAmount[] = [];
  for (const expense of expenses) {
    if (!countsTowardBudget(expense) || expense.amount >= 0) continue;
    const date = toDate(expense.date);
    const { month: expMonth, year: expYear } = getItalyMonthYear(date);
    if (expYear !== year || expMonth !== month) continue;
    out.push({ day: getItalyDate(date).getDate(), amount: Math.abs(expense.amount) });
  }
  return out;
}

/** A budget item's month rows as dated amounts (see collectMonthSpending). */
export function collectMonthItemSpending(item: BudgetItem, expenses: Expense[], year: number, month: number): DatedAmount[] {
  const out: DatedAmount[] = [];
  for (const expense of expenses) {
    const date = toDate(expense.date);
    const { month: expMonth, year: expYear } = getItalyMonthYear(date);
    if (expYear !== year || expMonth !== month) continue;
    if (!expenseMatchesItem(expense, item)) continue;
    out.push({ day: getItalyDate(date).getDate(), amount: Math.abs(expense.amount) });
  }
  return out;
}

/**
 * The first day of the month on which the running total of `entries` exceeds `limit`, or
 * null when it never does. Rows are summed by calendar day (two coffees on the 13th cross
 * together), so the answer is a day, never a row: «hai superato il tetto il 13». A row dated
 * after today (an instalment already in the calendar) can put the crossing in the future —
 * the caller reads the day against today and says «supererai» instead of «hai superato».
 */
export function findCrossingDay(entries: DatedAmount[], limit: number): number | null {
  if (limit <= 0) return null;
  const byDay = new Map<number, number>();
  for (const entry of entries) byDay.set(entry.day, (byDay.get(entry.day) ?? 0) + entry.amount);
  let running = 0;
  for (const day of [...byDay.keys()].sort((a, b) => a - b)) {
    running += byDay.get(day)!;
    if (running > limit) return day;
  }
  return null;
}

// ==================== Labels ====================

/** Display label for a budget item (denormalized names; no live-category lookup). */
export function budgetItemLabel(item: BudgetItem): string {
  if (item.scope === 'subcategory') {
    return `${item.categoryName ?? ''} › ${item.subCategoryName ?? ''}`;
  }
  return item.categoryName ?? item.expenseType ?? '';
}

// ==================== Budget Alerts ====================

/** Highest configured threshold (%) that `ratioPct` has crossed, or null. */
function highestCrossedThreshold(ratioPct: number, thresholds: number[]): number | null {
  const crossed = thresholds.filter((t) => ratioPct >= t).sort((a, b) => b - a);
  return crossed.length > 0 ? crossed[0] : null;
}

/**
 * Evaluates threshold alerts across expense budgets and the overall budget.
 * Each budget is measured over its own period (monthly → current month, annual →
 * year-to-date), on what is BOOKED UP TO TODAY: a threshold is a fact, and a row dated
 * after today has not crossed anything yet (until 2026-09-14 the ceiling counted the
 * month's scheduled rows, so a mortgage due on the 27th put the ceiling «at 65%» on the
 * 14th). An alert fires when that spend crosses a configured threshold, never on a pace.
 *
 * Every alert carries the share of ITS window elapsed today (`calendarPct`) and whether the
 * used share is ahead of it: the tile paints the warning colour only on the rows that are,
 * because a quota read without its calendar says nothing (the Budget Track rule).
 *
 * Sorted by used ratio descending so the most urgent alert is first.
 */
export function evaluateBudgetAlerts(
  expenseItems: BudgetItem[],
  overallMonthlyAmount: number | undefined,
  expenses: Expense[],
  thresholds: number[] = DEFAULT_ALERT_THRESHOLDS,
  now: Date = new Date()
): BudgetAlert[] {
  const year = getItalyYear(now);
  const month = getItalyMonth(now);
  const alerts: BudgetAlert[] = [];
  const calendar = resolveBudgetCalendar(now);
  const monthCalendarPct = (calendar.dayOfMonth / calendar.daysInMonth) * 100;
  const yearCalendarPct = yearElapsedPctAt(now);

  const evaluate = (
    key: string,
    label: string,
    period: BudgetPeriod,
    spent: number,
    budgetAmount: number,
    crossedOn: number | null,
  ) => {
    if (budgetAmount <= 0) return;
    const usedRatio = spent / budgetAmount;
    const crossed = highestCrossedThreshold(usedRatio * 100, thresholds);
    if (crossed === null) return;
    const calendarPct = period === 'annual' ? yearCalendarPct : monthCalendarPct;
    alerts.push({
      key,
      label,
      level: usedRatio >= 1 ? 'exceeded' : 'warning',
      period,
      threshold: crossed,
      spent,
      budgetAmount,
      usedRatio,
      calendarPct,
      // Judged on the printed figures, like the ceiling's reading: 54% against «anno al 70%».
      aheadOfCalendar: Math.round(usedRatio * 100) > Math.round(calendarPct),
      crossedOn,
    });
  };

  // Per-category expense budgets (skip subcategory to avoid double alerts)
  for (const item of expenseItems) {
    if (item.scope === 'subcategory') continue;
    const spent =
      item.period === 'annual'
        ? splitYearActualForItem(item, expenses, year, now).spentToDate
        : splitMonthActualForItem(item, expenses, year, month, now).spentToDate;
    // The day the budget went over — monthly budgets only: an annual one crosses on a date of
    // the year, which is a different sentence the alerts do not tell yet.
    const crossedOn = item.period === 'monthly' ? findCrossingDay(collectMonthItemSpending(item, expenses, year, month), item.amount) : null;
    evaluate(budgetItemKey(item), budgetItemLabel(item), item.period, spent, item.amount, crossedOn);
  }

  // Overall spending ceiling — measured against ALL month spending, not just
  // the budgeted categories (issue #148: "applies to all expenses combined").
  if (overallMonthlyAmount && overallMonthlyAmount > 0) {
    const split = splitMonthlyTotalExpenses(expenses, year, month, now);
    const crossedOn = findCrossingDay(collectMonthSpending(expenses, year, month), overallMonthlyAmount);
    evaluate(OVERALL_BUDGET_KEY, 'Budget complessivo', 'monthly', split.spentToDate, overallMonthlyAmount, crossedOn);
  }

  return alerts.sort((a, b) => b.usedRatio - a.usedRatio);
}

// ==================== Section Ordering ====================
