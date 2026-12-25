// Budget feature types
//
// Budget items target categories or subcategories; a target over every income has scope 'type'.
// Scope drives which fields are populated:
//   'type'        → expenseType 'income' only (spending types retired, D-CF42)
//   'category'    → categoryId + categoryName
//   'subcategory' → categoryId + categoryName + subCategoryId + subCategoryName
//
// `kind` separates spending limits from income targets:
//   'expense' → a ceiling; going over is bad (progress fills toward 100% = warning).
//   'income'  → a target; reaching 100% is good (inverted progress semantics).
// Income budgets are intentionally kept separate from expense budgets so the
// Overall budget (a spending ceiling) only ever aggregates expense items.

type BudgetScope = 'type' | 'category' | 'subcategory';

export type BudgetKind = 'expense' | 'income';

// The horizon a budget is measured over:
//   'monthly' → `amount` is a per-month limit, tracked against the current month.
//   'annual'  → `amount` is a per-year limit, tracked against year-to-date spend.
// Annual budgets fit "spiky" categories (vacations, gifts) where a monthly cap is
// meaningless. They are independent of the (monthly) overall budget.
export type BudgetPeriod = 'monthly' | 'annual';

export interface BudgetItem {
  id: string;
  kind: BudgetKind;
  scope: BudgetScope;
  period: BudgetPeriod;
  // Populated only for scope='type', and only 'income': an older document can still name a spending
  // type, dropped at read (`isRetiredTypeBudget`)
  expenseType?: 'income';
  // Populated for scope='category' | 'subcategory'
  categoryId?: string;
  categoryName?: string; // denormalized fallback if category is deleted
  // Populated only for scope='subcategory'
  subCategoryId?: string;
  subCategoryName?: string; // denormalized fallback
  amount: number; // positive EUR limit for the item's period (monthly or annual)
  // Sort order within the item's section (period + kind group)
  order: number;
}

/** What the owner wants to put aside each month, from `from` ('YYYY-MM') on; 0 = taken off (D-CF54). */
export interface SavingsGoal {
  from: string;
  amount: number;
}

// Single document per user stored at budgets/{userId}
export interface BudgetConfig {
  userId: string;
  items: BudgetItem[];
  // The budgets over a whole spending type found in the document and left out of `items` (D-CF42): the
  // window names them until the next save, which writes the document without them.
  retired?: { label: string; amount: number }[];
  // Overall monthly spending ceiling across all expenses. undefined = not set.
  // When set, the sum of expense Category budgets must not exceed it (validateBudgetAllocation).
  overallMonthlyAmount?: number;
  // The monthly savings goals, each from its month on (lib/utils/savingsGoal.ts). Absent = never set.
  savingsGoals?: SavingsGoal[];
  // Master switch for threshold alerts (in-app banner + monthly-email section).
  alertsEnabled?: boolean;
  // Percentage thresholds that trigger an alert when crossed (default [50, 75, 90, 100]).
  alertThresholds?: number[];
  updatedAt: Date;
}

export const DEFAULT_ALERT_THRESHOLDS = [50, 75, 90, 100];

// The budget configuration as it stood in a given month — budgetHistory/{userId}/months/{YYYY-MM}.
// Written by the daily cron (lib/server/budgetHistoryService.ts), so the document of a month
// holds the configuration of its LAST captured day; the ceiling itself is not versioned in
// `budgets/{userId}`, and without this record a closed month can only be read against
// today's ceiling. Never written by the client.
export interface BudgetHistoryRecord {
  userId: string;
  // 'YYYY-MM', Italian calendar
  month: string;
  overallMonthlyAmount?: number;
  items: BudgetItem[];
  alertsEnabled: boolean;
  alertThresholds: number[];
  capturedAt: Date;
}

// Computed comparison object built from allExpenses for display
export interface BudgetComparison {
  item: BudgetItem;
  // Annual totals
  currentYearTotal: number;
  previousYearTotal: number;
  // Mean of annual totals from historyStartYear to currentYear-1
  // 0 when no historical years exist
  historicalAverage: number;
  // Monthly breakdowns (index 0 = Jan, index 11 = Dec)
  currentYearMonthly: number[];
  previousYearMonthly: number[];
  // Historical average per calendar month across available years
  historicalMonthlyAverage: number[];
  // currentYearTotal / (monthlyAmount * 12) — for the annual progress bar
  budgetUsedRatio: number;
}

// ==================== Booked and scheduled ====================

// What is booked in the month, split at today: a row dated ahead is declared, never spent.
export interface SpendingSplit {
  spentToDate: number;
  scheduled: number;
}

// ==================== Budget Alerts ====================

type BudgetAlertLevel = 'warning' | 'exceeded';

// A single fired alert for an expense budget (or the overall budget) that has
// crossed one of the configured thresholds in the current period.
export interface BudgetAlert {
  // Stable identifier of the budget scope this alert refers to (budgetItemKey or '__overall__')
  key: string;
  label: string;
  level: BudgetAlertLevel;
  // The window the budget is measured over: the month for a monthly budget (and the
  // ceiling), the year for an annual one. A row says which, because «3463 € su 1500 €»
  // without its window reads as a month.
  period: BudgetPeriod;
  // Highest crossed threshold (e.g. 90) — 100+ means the budget is exceeded.
  threshold: number;
  // Booked up to today, in the alert's window: a threshold is a fact, and a row dated after
  // today is not one yet (2026-09-14; before, the month's scheduled rows counted as spent).
  spent: number;
  budgetAmount: number;
  usedRatio: number;
  // Share of the window elapsed today, 0-100 — the calendar the used share is read against
  // (the month's for a monthly budget, the year's for an annual one).
  calendarPct: number;
  // usedRatio above the calendar's share. A crossed threshold behind the calendar is a
  // number, not a warning: Tecnologia at 54% with the year at 70% is not in trouble.
  aheadOfCalendar: boolean;
  // Day of the month on which the running total first exceeded the budget (monthly
  // budgets and the ceiling); null while under, and for annual budgets.
  crossedOn: number | null;
}
