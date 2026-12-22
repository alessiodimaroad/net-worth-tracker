/**
 * The monthly ceiling's standing against the calendar, for whoever reads one (Centri di Costo):
 * what is booked, what is already in the calendar, what is left. Pure and SDK-free; it never
 * extrapolates a pace (D-CF41, 2026-12-22).
 */

import type { Expense } from '@/types/expenses';

import {
  collectMonthSpending,
  findCrossingDay,
  resolveBudgetCalendar,
  splitMonthlyTotalExpenses,
  type BudgetCalendar,
} from '@/lib/utils/budgetUtils';
import { getItalyMonth, getItalyYear } from '@/lib/utils/dateHelpers';

// ─── The phone composition: the ids and the strip (since 2026-10-12) ──────────

// ─── The ceiling ──────────────────────────────────────────────────────────────

export interface CeilingSummary {
  ceiling: number;
  /**
   * Everything booked in the month, scheduled rows included — what the ratios (`usedPct`,
   * `remaining`, `exceeded`) read. Never printed as «speso»: the words and the hero say
   * `spentToDate`, and name `scheduled` as its own clause (The Scheduled-Is-Not-Spent Rule).
   */
  spent: number;
  /** Booked up to today — the only figure «hai speso» may stand for. */
  spentToDate: number;
  /** Dated after today, inside the month: an instalment, a recurring charge — declared, not spent. */
  scheduled: number;
  /** spent / ceiling, 0-100 (can exceed 100). */
  usedPct: number;
  /** spentToDate / ceiling, 0-100 — the share the reading compares with the calendar. */
  spentToDatePct: number;
  /** dayOfMonth / daysInMonth, 0-100 — where the calendar stands today. */
  calendarPct: number;
  calendar: BudgetCalendar;
  /** max(0, ceiling − spent). */
  remaining: number;
  /** The remaining spread over the days left; null once the month has no day left. */
  dailyAllowance: number | null;
  exceeded: boolean;
  /** max(0, spent − ceiling). */
  overBy: number;
  /** Day of the month the running total went past the ceiling (scheduled rows included — a day after today reads «supererai»); null while under. */
  crossedOn: number | null;
}

/**
 * The overall ceiling against ALL of the month's spending (never only the budgeted
 * categories), read against the calendar. Null without a ceiling: the tile has nothing to
 * measure against, and a tile with nothing to say is not rendered.
 */
export function summarizeCeiling(ceiling: number | undefined, expenses: Expense[], now: Date): CeilingSummary | null {
  if (!ceiling || ceiling <= 0) return null;
  const calendar = resolveBudgetCalendar(now);
  const split = splitMonthlyTotalExpenses(expenses, getItalyYear(now), getItalyMonth(now), now);
  const spent = split.spentToDate + split.scheduled;
  const remaining = Math.max(0, ceiling - spent);
  const year = getItalyYear(now);
  const month = getItalyMonth(now);
  const rows = collectMonthSpending(expenses, year, month);
  const exceeded = spent > ceiling;
  return {
    ceiling,
    spent,
    spentToDate: split.spentToDate,
    scheduled: split.scheduled,
    usedPct: (spent / ceiling) * 100,
    spentToDatePct: (split.spentToDate / ceiling) * 100,
    calendarPct: (calendar.dayOfMonth / calendar.daysInMonth) * 100,
    calendar,
    remaining,
    dailyAllowance: calendar.daysLeft > 0 ? remaining / calendar.daysLeft : null,
    exceeded,
    overBy: Math.max(0, spent - ceiling),
    crossedOn: exceeded ? findCrossingDay(rows, ceiling) : null,
  };
}

// ─── Income targets ───────────────────────────────────────────────────────────

// ─── Annual budgets ───────────────────────────────────────────────────────────

// ─── Per-category rows ────────────────────────────────────────────────────────

// ─── Trailing months ──────────────────────────────────────────────────────────

// ─── Alerts ───────────────────────────────────────────────────────────────────

