/**
 * The figures of Tracciamento's budget verdict (doc/cashflow-revisione/README.md § 5.4, CF4): «how much
 * can I still spend this month?» on the monthly ceiling, in one place so the verdict, the strip and the
 * tests read the same numbers.
 *
 * Pure and SDK-free. The words live in `lib/utils/cashflowNarrative.ts`. Only facts: what is booked and
 * what is already in the calendar, never a pace (D-CF41, 2026-12-22).
 *
 * The ceiling is NOT the sum of the category budgets (D-CF3): `remaining` counts every spending row that
 * `countsTowardBudget`, whatever its category.
 */

import type { Expense } from '@/types/expenses';
import type { Period } from '@/lib/utils/period';
import {
  collectMonthSpending,
  countsTowardBudget,
  findCrossingDay,
  resolveBudgetCalendar,
  type DatedAmount,
} from '@/lib/utils/budgetUtils';
import type { StripFigure } from '@/lib/utils/verdictStrip';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { TRACKING_SECTION_IDS } from '@/lib/utils/tracciamentoSummary';
import { getItalyDate, getItalyDateIso, getItalyMonthYear, toDate } from '@/lib/utils/dateHelpers';

/** What the budget verdict says: below the ceiling today, or only the calendar says anything yet. */
export type TrackingBudgetMode = 'running' | 'future';

export interface TrackingBudgetReading {
  mode: TrackingBudgetMode;
  /** The monthly ceiling, in euro. */
  ceiling: number;
  /** S: booked up to today, counted by the budget. */
  spentToDate: number;
  /** C: dated after today, counted by the budget. */
  scheduled: number;
  /** R = ceiling − S − C (negative when the calendar already carries past the ceiling). */
  remaining: number;
  dayOfMonth: number;
  daysInMonth: number;
  /** Days left after today, `n − d`. */
  daysLeft: number;
  /** R / g, null without days left or without money left. */
  perDay: number | null;
  /** With R ≤ 0, the day the calendar's rows carry the month over the ceiling (null at R = 0 exactly). */
  calendarCrossingDay: number | null;
}

/** Why the verdict is not on the budget (the generic verdict stays, with this as its closing sentence). */
export type TrackingCeilingState =
  | { kind: 'budget'; reading: TrackingBudgetReading }
  /** The running month's ceiling is already exceeded by what happened: the day and by how much. */
  | { kind: 'exceeded'; ceiling: number; day: number | null; excess: number }
  /** A running month with no ceiling set. */
  | { kind: 'no-ceiling' }
  /** Closed months, years, ranges, a future month without calendar or ceiling: nothing to say. */
  | { kind: 'none' };

function relation(period: Extract<Period, { kind: 'month' }>, now: Date): 'past' | 'current' | 'future' {
  const today = getItalyMonthYear(now);
  if (period.year === today.year && period.month === today.month) return 'current';
  return period.year > today.year || (period.year === today.year && period.month > today.month) ? 'future' : 'past';
}

/**
 * The ceiling's reading of a month. `rows` are the period's rows (the month whole, calendar included);
 * `ceiling` is `overallMonthlyAmount` (null/0 = none), `configKnown` says the budget document has been
 * read — until then the verdict stays the generic one, never a false «Imposta un tetto».
 */
export function resolveTrackingBudget(input: {
  period: Period;
  rows: Expense[];
  now: Date;
  ceiling: number | null | undefined;
  configKnown: boolean;
}): TrackingCeilingState {
  const { period, rows, now, configKnown } = input;
  if (period.kind !== 'month' || !configKnown) return { kind: 'none' };
  const when = relation(period, now);
  if (when === 'past') return { kind: 'none' };
  const ceiling = input.ceiling && input.ceiling > 0 ? input.ceiling : 0;

  let spentToDate = 0;
  let scheduled = 0;
  const todayIso = getItalyDateIso(now);

  for (const row of rows) {
    if (row.type === 'income' || row.type === 'transfer' || row.amount >= 0 || !countsTowardBudget(row)) continue;
    const amount = Math.abs(row.amount);
    if (getItalyDateIso(toDate(row.date)) > todayIso) scheduled += amount;
    else spentToDate += amount;
  }

  if (ceiling === 0) return when === 'current' ? { kind: 'no-ceiling' } : { kind: 'none' };

  const { year, month } = period;
  if (when === 'current' && spentToDate > ceiling) {
    const lived: DatedAmount[] = collectMonthSpending(rows, year, month).filter((entry) => entry.day <= getItalyDate(now).getDate());
    return { kind: 'exceeded', ceiling, day: findCrossingDay(lived, ceiling), excess: spentToDate - ceiling };
  }

  const calendar = resolveBudgetCalendar(now);
  const monthDays = new Date(year, month, 0).getDate();
  const remaining = ceiling - spentToDate - scheduled;

  if (when === 'future') {
    if (scheduled <= 0) return { kind: 'none' };
    const calendarCrossingDay = remaining <= 0 ? findCrossingDay(collectMonthSpending(rows, year, month), ceiling) : null;
    return {
      kind: 'budget',
      reading: {
        mode: 'future', ceiling, spentToDate, scheduled, remaining,
        dayOfMonth: 0, daysInMonth: monthDays, daysLeft: monthDays,
        perDay: null, calendarCrossingDay,
      },
    };
  }

  const { dayOfMonth, daysInMonth, daysLeft } = calendar;
  const calendarCrossingDay = remaining <= 0 ? findCrossingDay(collectMonthSpending(rows, year, month), ceiling) : null;

  return {
    kind: 'budget',
    reading: {
      mode: 'running', ceiling, spentToDate, scheduled, remaining,
      dayOfMonth, daysInMonth, daysLeft,
      perDay: remaining > 0 && daysLeft > 0 ? remaining / daysLeft : null,
      calendarCrossingDay,
    },
  };
}

// ─── The strip ────────────────────────────────────────────────────────────────

/**
 * The strip of a budget verdict (§ 5.4): a running month reads Restano · Al giorno · In calendario, a month
 * ahead Restano · In calendario. Whole euros (a daily share is not cents). Restano is never coloured
 * (D-CF9, rule 8). A cell with nothing to say is left out, never a placeholder: no days left, no money
 * left, nothing in the calendar. «In calendario» opens Movimenti, whose first group is those very rows.
 */
export function selectTrackingBudgetStrip(reading: TrackingBudgetReading): StripFigure[] {
  const figures: StripFigure[] = [
    { label: 'Restano', value: reading.remaining, format: 'currency', decimals: 0, opens: TRACKING_SECTION_IDS.spese },
  ];
  if (reading.perDay !== null) figures.push({ label: 'Al giorno', value: reading.perDay, format: 'currency', decimals: 0, opens: VERDICT_REST_SECTION });
  if (reading.scheduled > 0) figures.push({ label: 'In calendario', value: reading.scheduled, format: 'currency', decimals: 0, opens: TRACKING_SECTION_IDS.movimenti });
  return figures;
}

/** The running month with no ceiling: Spese · Entrate, the period's two totals. */
export function selectNoCeilingStrip({ totals }: { totals: { income: number; expenses: number } }): StripFigure[] {
  if (totals.income <= 0 && totals.expenses <= 0) return [];
  return [
    { label: 'Spese', value: totals.expenses, format: 'currency', decimals: 2, ...(totals.expenses > 0 ? { tone: 'negative' as const } : {}), opens: TRACKING_SECTION_IDS.spese },
    { label: 'Entrate', value: totals.income, format: 'currency', decimals: 2, ...(totals.income > 0 ? { tone: 'positive' as const } : {}), opens: TRACKING_SECTION_IDS.entrate },
  ];
}
