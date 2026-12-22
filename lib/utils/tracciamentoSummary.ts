/**
 * Every derived number of Cashflow › Tracciamento that is not a raw expense row: the period
 * totals, the delta against the previous period, the anchored month series behind the two
 * charts, the savings history, the category ranking with its residual and the movements
 * count. `cashflowNarrative.ts` turns these into words; the components only render them.
 *
 * Design: pure and Firebase-free (only `types/expenses`, the date helpers and the grouping
 * rule), so the whole layer is unit-tested without a mock. Two rules hold everywhere:
 *   - classification is by `type`, never by the sign of `amount` (a refund is still spending);
 *   - `transfer` rows are net-zero between two accounts — never income, never spending,
 *     still a movement in the inventory.
 * Month bucketing uses the Italian calendar (`getItalyYear`/`getItalyMonth`), like
 * `cashflowTimeSeries.ts`; the period slice uses `periodToRange`, like the filter toolbar.
 */

import type { Expense, ExpenseType } from '@/types/expenses';
import { EXPENSE_TYPE_LABELS } from '@/types/expenses';
import { type Period, periodToRange, MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { endOfMonthBound, getItalyDate, getItalyDateIso, getItalyMonth, getItalyMonthYear, getItalyYear, isItalyDayAfter, toDate } from '@/lib/utils/dateHelpers';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { getCategoryKey, getCategoryName, resolveDisplayLabels } from '@/lib/utils/expenseGrouping';
import { MONTH_NAMES } from '@/lib/constants/months';
import type { StripFigure } from '@/lib/utils/verdictStrip';

// ─── The phone composition: the ids and the strip (since 2026-10-12) ──────────

/**
 * THE tile and the rows of Tracciamento below `desktop:`, in the DOM's order (The First-Screen
 * Rule). The `trk-` prefix keeps every id unique in `main`: the five Cashflow tabs stay
 * mounted together (`forceMount`), so a bare `movimenti` would exist twice. The DOM ids are not
 * narrative, so they live here and not in `cashflowNarrative.ts` (the Panoramica's precedent,
 * `overviewSummary.ts`).
 */
export const TRACKING_SECTION_IDS = {
  periodo: 'trk-periodo',
  spese: 'trk-spese',
  entrate: 'trk-entrate',
  andamento: 'trk-andamento',
  movimenti: 'trk-movimenti',
  accantonamenti: 'trk-accantonamenti',
} as const;

/** The verdict's «Il perché» of this tab, a row of its controller (`useMobileSections`' `restId`). */
export const TRACKING_REST_ID = 'trk-perche';

/** The block of `CashflowPeriodoTile` the strip lifts: the trio's three values, never its rate or deltas. */
export const TRACKING_TRIO_BLOCK = 'trio';

/** Rows the Movimenti feed reveals per «Carica altri». */
export const FEED_PAGE_SIZE = 20;

/**
 * The feed's next window after «Carica altri»: one page past what is SHOWN, never past what is
 * stored. The two differ after a save from the «+»: the feed widens its window in the render to
 * reach the saved row (`TransactionFeed.focusRowId`), so the row at index 50 shows 51 rows while
 * the stored window is still 20 — and a page counted from the stored window (20 + 20) took rows
 * away (51 → 40; seen red on 2026-10-12, in the spec's retirement). The feed hands over what it
 * shows, the tab keeps the larger of the two.
 */
export function growFeedWindow({ stored, shown, page = FEED_PAGE_SIZE }: { stored: number; shown: number; page?: number }): number {
  return Math.max(stored, shown) + page;
}

/**
 * The three figures under the title on a phone — the trio of THE tile, lifted whole (the
 * PERIOD's totals, calendar included, which is why the page passes `describeTrackingScope` as
 * the verdict's `scope`): Entrate opens the income categories, Spese the spending ones, Risparmio
 * the savings history. Each prints EXACTLY what `CashflowKpiTrio` prints (`__tests__/
 * tracciamentoSummary.test.ts` holds the identity): the compact euro, `text-positive` on an income
 * above zero, `text-destructive` on spending above zero, the «−» of the trio on a negative net and
 * no colour on it. Nothing in, nothing out: `[]` with income and spending at zero (the verdict
 * then says «Nessun movimento registrato.» whole).
 */
export function selectTracciamentoStrip({ totals }: { totals: PeriodCashflowTotals }): StripFigure[] {
  if (totals.income <= 0 && totals.expenses <= 0) return [];
  const lifts = { section: TRACKING_SECTION_IDS.periodo, block: TRACKING_TRIO_BLOCK };
  return [
    {
      label: 'Entrate',
      value: totals.income,
      format: 'currency',
      decimals: 2,
      ...(totals.income > 0 ? { tone: 'positive' as const } : {}),
      opens: TRACKING_SECTION_IDS.entrate,
      lifts,
    },
    {
      label: 'Spese',
      value: totals.expenses,
      format: 'currency',
      decimals: 2,
      ...(totals.expenses > 0 ? { tone: 'negative' as const } : {}),
      opens: TRACKING_SECTION_IDS.spese,
      lifts,
    },
    { label: 'Risparmio', value: totals.net, format: 'currency', decimals: 2, opens: TRACKING_SECTION_IDS.periodo, lifts },
  ];
}

// ─── Period totals ────────────────────────────────────────────────────────────

export interface PeriodCashflowTotals {
  /** Income and spending as positive magnitudes; net = income − expenses. */
  income: number;
  expenses: number;
  net: number;
  /** (income − expenses) / income, in percent; null without income — a rate needs a denominator. */
  savingsRate: number | null;
  /** income / expenses; null without spending or without income. The second number of the pair, kept on purpose. */
  coverageRatio: number | null;
  /** Transfers in the period: never a flow, still movements — the verdict must not deny them. */
  transferCount: number;
}

/** The rows the trio's «Spese» counts: every type but income and transfer (shared with `spendingTrend.ts`). */
export function isSpendingRow(expense: Expense): boolean {
  return expense.type !== 'income' && expense.type !== 'transfer';
}

/** The derived half of the totals — net, rate, coverage — from the two sums and the transfer count. */
function buildTotals(income: number, spending: number, transferCount: number): PeriodCashflowTotals {
  return {
    income,
    expenses: spending,
    net: income - spending,
    savingsRate: income > 0 ? ((income - spending) / income) * 100 : null,
    // A ratio with a zero numerator says nothing the "nessuna entrata" verdict has not.
    coverageRatio: spending > 0 && income > 0 ? income / spending : null,
    transferCount,
  };
}

/** Totals of a list of rows, classified by type. Amount signs are ignored on purpose. */
export function summarizePeriodCashflow(expenses: Expense[]): PeriodCashflowTotals {
  let income = 0;
  let spending = 0;
  let transferCount = 0;
  for (const expense of expenses) {
    if (expense.type === 'transfer') {
      transferCount++;
    } else if (expense.type === 'income') {
      // A negative income row is a reversal of income, not spending.
      income += expense.amount;
    } else if (isSpendingRow(expense)) {
      // Spending is a magnitude (the convention of calculateTotalExpenses): a positive
      // spending row never turns into income.
      spending += Math.abs(expense.amount);
    }
  }
  return buildTotals(income, spending, transferCount);
}

/**
 * The totals of what has ALREADY happened: the period's totals minus its scheduled slice.
 *
 * The period's figures include the calendar by the owner's decision (`filterExpensesByPeriod`),
 * and the verdict judges this part, not them — on the 14th, a salary dated the 15th is not yet a
 * reason to say the month is going well (2026-09-14). Same input as the totals, so the two can
 * never disagree on what is «già in calendario».
 */
export function settleTotals(totals: PeriodCashflowTotals, scheduled: ScheduledSlice): PeriodCashflowTotals {
  return buildTotals(totals.income - scheduled.income, totals.expenses - scheduled.expenses, totals.transferCount);
}

function sliceBetween(expenses: Expense[], from: Date, to: Date): Expense[] {
  return expenses.filter((expense) => {
    const date = getExpenseDate(expense.date);
    return date >= from && date <= to;
  });
}

/**
 * The rows of the period, both ends inclusive — the calendar's bounds, nothing narrower.
 * «Il 2026» is January → December even in August: recurring series and instalments are
 * materialised as real future-dated rows, and the page shows them rather than hiding them.
 *
 * What is not spent yet is never passed off as spent: `summarizeScheduled` counts it and
 * every sentence built on these totals names it as a PART of them («Nel totale ci sono ancora
 * 1850 € di spese già in calendario»), while the list marks each such row. Two windows that must
 * NOT follow this rule and stay anchored to today: `previousPeriod` (a comparison needs two
 * comparable windows) and `resolveAnchorMonth` (the trailing savings history is history, not
 * the period).
 */
export function filterExpensesByPeriod(expenses: Expense[], period: Period): Expense[] {
  const range = periodToRange(period);
  return sliceBetween(expenses, range.from, range.to);
}

/**
 * A row the period counts but that has not happened yet — an instalment, a recurring occurrence.
 *
 * The comparison is by Italian calendar DAY, not by instant: a row dated today is never scheduled,
 * whatever hour it carries. See `isItalyDayAfter` for why an instant comparison marks a spesa
 * recorded an hour ago as «in calendario».
 */
export function isScheduledRow(expense: Expense, now: Date): boolean {
  return isItalyDayAfter(getExpenseDate(expense.date), now);
}

/** `isScheduledRow` with the right-hand side hoisted, for loops over many rows. */
function isScheduledAfterDay(expense: Expense, todayIso: string): boolean {
  return getItalyDateIso(getExpenseDate(expense.date)) > todayIso;
}

export interface ScheduledSlice {
  /** Rows dated after today, across every type. */
  count: number;
  /** Spending not yet spent, as a magnitude. */
  expenses: number;
  /** Income not yet received. */
  income: number;
  /** The last month the period still has ahead of it; null when nothing is scheduled. */
  throughMonth: number | null;
}

/**
 * The part of a period that has not happened yet. The totals above it include this; this is
 * the number that lets every sentence say so, instead of letting a forecast read as a fact.
 */
export function summarizeScheduled(expenses: Expense[], now: Date): ScheduledSlice {
  let count = 0;
  let spending = 0;
  let income = 0;
  let throughMonth: number | null = null;
  const todayIso = getItalyDateIso(now);
  for (const expense of expenses) {
    if (!isScheduledAfterDay(expense, todayIso)) continue;
    count++;
    if (expense.type === 'income') income += expense.amount;
    else if (isSpendingRow(expense)) spending += Math.abs(expense.amount);
    const month = getItalyMonth(getExpenseDate(expense.date));
    if (throughMonth === null || month > throughMonth) throughMonth = month;
  }
  return { count, expenses: spending, income, throughMonth };
}

/** A year period that is still running — it reaches past today. */
export function isYearToDate(period: Period, now: Date): boolean {
  return period.kind === 'year' && period.year === getItalyMonthYear(now).year;
}

/** Where a month period stands against today's Italian calendar month. */
function relateMonthToToday(period: Extract<Period, { kind: 'month' }>, now: Date): 'past' | 'current' | 'future' {
  const today = getItalyMonthYear(now);
  if (period.year === today.year && period.month === today.month) return 'current';
  return period.year > today.year || (period.year === today.year && period.month > today.month) ? 'future' : 'past';
}

/**
 * The window of the CURRENT period that its predecessor can honestly be compared with: the
 * period itself for a closed one; for a year still running, January → the end of today's
 * month; for the month in progress, the 1st → today. The period's own totals span the whole
 * calendar unit; a delta may not, because the other side has nothing to match the days not yet
 * lived against — twelve months against eight, or a whole August against fourteen days of
 * September, is a change by construction. The month case was left out until 2026-09-14, and the
 * default view printed «in calo del 59,8% su agosto» on the 14th of the month.
 *
 * Null when there is nothing to compare: a custom range (no honest predecessor) and a period
 * that has not started (nothing lived on this side yet).
 */
export function currentComparisonWindow(period: Period, now: Date): Period | null {
  if (period.kind === 'custom') return null;
  // A ytd period already stops at today's month: it IS its own comparable window.
  if (period.kind === 'ytd') return period;
  if (period.kind === 'year' && isYearToDate(period, now)) {
    const anchor = resolveAnchorMonth(period, now);
    return { kind: 'custom', from: new Date(period.year, 0, 1), to: endOfMonthBound(period.year, anchor.month) };
  }
  if (period.kind === 'month') {
    const relation = relateMonthToToday(period, now);
    if (relation === 'future') return null;
    if (relation === 'current') {
      const today = getItalyDate(now);
      return { kind: 'custom', from: new Date(period.year, period.month - 1, 1), to: new Date(period.year, period.month - 1, today.getDate()) };
    }
  }
  return period;
}

/**
 * The other side of the delta: `previousPeriod`, except for the month in progress, where it is
 * the same days of the previous month (the 1st → the 14th of August against the 1st → the 14th
 * of September; a day the previous month does not have — the 31st — clamps to its last day, and
 * the label says which days were compared). Kept apart from `previousPeriod` because the
 * projection still reads LAST MONTH WHOLE («Ad agosto 4854 €»): a reference for where the month
 * lands is the whole previous month, a delta on what has been lived is not.
 *
 * Null exactly when `currentComparisonWindow` is null.
 */
export function previousComparisonWindow(period: Period, now: Date): Period | null {
  if (period.kind === 'month') {
    const relation = relateMonthToToday(period, now);
    if (relation === 'future') return null;
    if (relation === 'current') {
      const previous = period.month === 1 ? { year: period.year - 1, month: 12 } : { year: period.year, month: period.month - 1 };
      const daysInPrevious = new Date(previous.year, previous.month, 0).getDate();
      const day = Math.min(getItalyDate(now).getDate(), daysInPrevious);
      return { kind: 'custom', from: new Date(previous.year, previous.month - 1, 1), to: new Date(previous.year, previous.month - 1, day) };
    }
  }
  return previousPeriod(period, now);
}

/**
 * For the month in progress, how many days of the previous month the delta compares — today's
 * day, clamped to the previous month's length (`previousComparisonWindow`); null for any other
 * period. The narrative names them («sui primi 14 giorni di agosto», «1–14 ago»).
 */
export function comparedDaysOfPreviousMonth(period: Period, now: Date): number | null {
  if (period.kind !== 'month' || relateMonthToToday(period, now) !== 'current') return null;
  const previous = period.month === 1 ? { year: period.year - 1, month: 12 } : { year: period.year, month: period.month - 1 };
  return Math.min(getItalyDate(now).getDate(), new Date(previous.year, previous.month, 0).getDate());
}

/**
 * The period to compare against: the previous month; the previous year — but for a year still
 * running, the SAME months of the previous year (a full year against eight months reads as a
 * drop by construction). A custom range has no honest predecessor (a same-length window would
 * compare unlike months), so null.
 */
export function previousPeriod(period: Period, now: Date): Period | null {
  if (period.kind === 'month') {
    return period.month === 1
      ? { kind: 'month', year: period.year - 1, month: 12 }
      : { kind: 'month', year: period.year, month: period.month - 1 };
  }
  // Year-to-date against the SAME months a year earlier — same shape, so it keeps its name
  // and its range rule instead of degrading into an anonymous custom window.
  if (period.kind === 'ytd') return { kind: 'ytd', year: period.year - 1, throughMonth: period.throughMonth };
  if (period.kind === 'year') {
    if (!isYearToDate(period, now)) return { kind: 'year', year: period.year - 1 };
    const anchor = resolveAnchorMonth(period, now);
    return { kind: 'custom', from: new Date(period.year - 1, 0, 1), to: new Date(period.year - 1, anchor.month, 0) };
  }
  return null;
}

export interface PeriodDelta {
  /** Percent change against the previous period; null when the previous value is zero. */
  income: number | null;
  expenses: number | null;
}

function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function computePeriodDelta(current: PeriodCashflowTotals, previous: PeriodCashflowTotals): PeriodDelta {
  return {
    income: percentChange(current.income, previous.income),
    expenses: percentChange(current.expenses, previous.expenses),
  };
}

// ─── Month windows ────────────────────────────────────────────────────────────

export interface MonthRef {
  year: number;
  month: number;
}

/**
 * The month every trailing window ends at: the selected month, the last month of the year
 * (today's month for the current year — the future is not data), or the month of a custom
 * range's last day.
 *
 * Deliberately still anchored to today for a running year, even though the period itself is
 * now the whole calendar year: this anchors the trailing SAVINGS HISTORY, which is history
 * and must not run into months that have not happened. The period's own chart uses
 * `resolveFlowWindow`, which does cover the whole year.
 */
export function resolveAnchorMonth(period: Period, now: Date): MonthRef {
  const today = getItalyMonthYear(now);
  if (period.kind === 'month') return { year: period.year, month: period.month };
  if (period.kind === 'ytd') return { year: period.year, month: period.throughMonth };
  if (period.kind === 'year') {
    return { year: period.year, month: period.year === today.year ? today.month : 12 };
  }
  return { year: getItalyYear(period.to), month: getItalyMonth(period.to) };
}

export interface FlowWindow {
  endYear: number;
  endMonth: number;
  count: number;
}

/** Months the window of the flows tile shows behind a month, and the ceiling of a custom range's. */
export const FLOW_WINDOW_MONTHS = 12;
const CUSTOM_WINDOW_MAX_MONTHS = 36;

/**
 * The window of «Entrate, spese e risparmio» (D-CF12, D-CF38): with a month among the last twelve (today's month
 * included) the twelve months that END at today's month, the chosen one only highlighted (December 2026: November or
 * March → Jan–Dec 2026); an older or a future month keeps the twelve that end at it (January 2025 → Feb 2024–Jan
 * 2025, January 2027 → Feb 2026–Jan 2027); ALL TWELVE of a year (January → December whether or not it has
 * finished; the months ahead carry only what is materialised and are drawn as scheduled), January → the month of
 * a year to date, and a custom range's own months alone. One window serves the bars of both views.
 */
export function resolveFlowWindow(period: Period, now: Date, trailing = FLOW_WINDOW_MONTHS): FlowWindow {
  if (period.kind === 'year') return { endYear: period.year, endMonth: 12, count: 12 };
  // January → the period's last month; a ytd window has no month ahead of today to mark.
  if (period.kind === 'ytd') return { endYear: period.year, endMonth: period.throughMonth, count: period.throughMonth };
  const anchor = resolveAnchorMonth(period, now);
  if (period.kind === 'custom') {
    const from = { year: getItalyYear(period.from), month: getItalyMonth(period.from) };
    const months = (anchor.year - from.year) * 12 + (anchor.month - from.month) + 1;
    return { endYear: anchor.year, endMonth: anchor.month, count: Math.min(Math.max(months, 1), CUSTOM_WINDOW_MAX_MONTHS) };
  }
  const today = getItalyMonthYear(now);
  const todayIndex = today.year * 12 + today.month - 1;
  const anchorIndex = anchor.year * 12 + anchor.month - 1;
  if (anchorIndex <= todayIndex && anchorIndex > todayIndex - trailing) {
    return { endYear: today.year, endMonth: today.month, count: trailing };
  }
  return { endYear: anchor.year, endMonth: anchor.month, count: trailing };
}

export interface MonthFlow extends MonthRef {
  /** "2026-08" — sortable, unique across years. */
  key: string;
  /** "Ago" — the axis label. */
  label: string;
  income: number;
  expenses: number;
  net: number;
  /** Percent; null when the month had no income. */
  savingsRate: number | null;
  /**
   * The month has not started yet: its bars hold only what is already in the calendar.
   * False for the month in progress — that one is partly real, and `highlightKey` marks it.
   */
  scheduled: boolean;
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * A gap-free series of `count` months ending at (endYear, endMonth), oldest first. Rows
 * outside the window are ignored; an empty month is a zero bucket with a null rate.
 *
 * `now` marks the months that have not started; omit it and nothing is marked (a window
 * entirely in the past needs no mark).
 */
export function buildTrailingMonthFlows(expenses: Expense[], endYear: number, endMonth: number, count: number, now?: Date): MonthFlow[] {
  // Walk back from the anchor to build the axis, then reverse into chronological order.
  const axis: MonthRef[] = [];
  let year = endYear;
  let month = endMonth;
  for (let i = 0; i < count; i++) {
    axis.unshift({ year, month });
    month--;
    if (month < 1) {
      month = 12;
      year--;
    }
  }

  // A month is scheduled when it starts after today — the month in progress is partly real.
  const today = now ? getItalyMonthYear(now) : null;
  const startsAfterToday = (ref: MonthRef) =>
    today !== null && (ref.year > today.year || (ref.year === today.year && ref.month > today.month));

  const byKey = new Map<string, MonthFlow>();
  for (const ref of axis) {
    byKey.set(monthKey(ref.year, ref.month), {
      ...ref,
      key: monthKey(ref.year, ref.month),
      label: MONTH_NAMES_SHORT[ref.month - 1],
      income: 0,
      expenses: 0,
      net: 0,
      savingsRate: null,
      scheduled: startsAfterToday(ref),
    });
  }

  for (const expense of expenses) {
    if (expense.type === 'transfer') continue;
    const date = toDate(expense.date);
    const bucket = byKey.get(monthKey(getItalyYear(date), getItalyMonth(date)));
    if (!bucket) continue;
    if (expense.type === 'income') bucket.income += expense.amount;
    else bucket.expenses += Math.abs(expense.amount);
  }

  for (const bucket of byKey.values()) {
    bucket.net = bucket.income - bucket.expenses;
    bucket.savingsRate = bucket.income > 0 ? (bucket.net / bucket.income) * 100 : null;
  }

  return axis.map((ref) => byKey.get(monthKey(ref.year, ref.month))!);
}

// ─── Savings history ──────────────────────────────────────────────────────────

export interface SavingsHistory {
  months: MonthFlow[];
  /** The month still running, if the window ends on it — drawn, never ranked. */
  ongoing: MonthFlow | null;
  /** The months that can be judged: the window minus the running one. */
  closedCount: number;
  /** Mean rate over the measured months (closed months with income); null when none. */
  average: number | null;
  best: MonthFlow | null;
  worst: MonthFlow | null;
  /** Measured months whose rate is negative, in chronological order. */
  deficitMonths: MonthFlow[];
  measuredCount: number;
}

/**
 * Average, best, worst and deficits over the CLOSED months with income. A month still running
 * (the salary is in, most of the spending is not) would be the best by construction, so it is
 * excluded from every ranking — its rate is the hero tile's job — but stays in `months` for
 * the chart.
 */
export function summarizeSavingsHistory(months: MonthFlow[], now: Date): SavingsHistory {
  const today = getItalyMonthYear(now);
  const ongoing = months.find((m) => m.year === today.year && m.month === today.month) ?? null;
  // A month that has not started is no history either: a year's window runs to December.
  const closed = months.filter((m) => m !== ongoing && !m.scheduled);
  const measured = closed.filter((m) => m.savingsRate !== null);
  if (measured.length === 0) {
    return { months, ongoing, closedCount: closed.length, average: null, best: null, worst: null, deficitMonths: [], measuredCount: 0 };
  }
  const rate = (m: MonthFlow) => m.savingsRate as number;
  const average = measured.reduce((sum, m) => sum + rate(m), 0) / measured.length;
  const best = measured.reduce((top, m) => (rate(m) > rate(top) ? m : top), measured[0]);
  const worst = measured.reduce((bottom, m) => (rate(m) < rate(bottom) ? m : bottom), measured[0]);
  return {
    months,
    ongoing,
    closedCount: closed.length,
    average,
    best,
    worst,
    deficitMonths: measured.filter((m) => rate(m) < 0),
    measuredCount: measured.length,
  };
}

// ─── The savings view's three cells (CF7, D-CF12) ─────────────────────────────

export interface SavingsCell {
  label: string;
  /** Percent; null when the cell is a count or a name (the deficit cell). */
  rate: number | null;
  /** The rate still holds calendar: printed «~58%». */
  approximate?: boolean;
  /** The words under the figure: a month's name, «mesi chiusi», «aprile», the deficit months. */
  caption: string;
  /** The deficit cell prints a count in `value` instead of a rate. */
  value?: string;
}

/** «marzo, luglio e agosto» — up to three names, the rest «un altro» / «altri N». */
export function listMonthNames(months: MonthFlow[]): string {
  const names = months.slice(0, 3).map((m) => MONTH_NAMES[m.month - 1].toLowerCase());
  const hidden = months.length - names.length;
  if (hidden > 0) names.push(hidden === 1 ? 'un altro' : `altri ${hidden}`);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/**
 * The three figures of the Risparmio view. A month: the month's rate (against the month before when it has one),
 * the mean of the CLOSED months of the window (a figure only: no line on the chart), the months in deficit with
 * their names. A year, a year to date or a range: the period's own rate, the best month, the deficit months.
 * `approximate` marks a rate that holds calendar. The running month never enters the mean, the best or the worst
 * (`summarizeSavingsHistory`).
 */
export function selectSavingsCells({ period, totals, history, hasCalendar }: { period: Period; totals: PeriodCashflowTotals; history: SavingsHistory; hasCalendar: boolean }): SavingsCell[] {
  const cells: SavingsCell[] = [];
  const deficit: SavingsCell = {
    label: 'In deficit',
    rate: null,
    value: String(history.deficitMonths.length),
    caption: history.deficitMonths.length > 0 ? listMonthNames(history.deficitMonths) : 'nessun mese',
  };
  if (period.kind === 'month') {
    const index = history.months.findIndex((m) => m.year === period.year && m.month === period.month);
    const previous = index > 0 ? history.months[index - 1] : null;
    cells.push({
      label: MONTH_NAMES[period.month - 1],
      rate: totals.savingsRate,
      approximate: hasCalendar && totals.savingsRate !== null,
      caption: previous && previous.savingsRate !== null ? `${MONTH_NAMES[previous.month - 1].toLowerCase()} ${Math.round(previous.savingsRate)}%` : '',
    });
    cells.push({
      label: `Media ${history.measuredCount} ${history.measuredCount === 1 ? 'mese' : 'mesi'}`,
      rate: history.average,
      caption: 'mesi chiusi',
    });
    cells.push(deficit);
    return cells;
  }
  cells.push({ label: period.kind === 'year' ? String(period.year) : period.kind === 'ytd' ? 'Da inizio anno' : 'Periodo', rate: totals.savingsRate, approximate: hasCalendar && totals.savingsRate !== null, caption: '' });
  cells.push({
    label: 'Mese migliore',
    rate: history.best?.savingsRate ?? null,
    caption: history.best ? MONTH_NAMES[history.best.month - 1].toLowerCase() : '',
  });
  cells.push(deficit);
  return cells;
}

// ─── Category ranking ─────────────────────────────────────────────────────────

/** Shaped like the overview payload's category rows, so `CategoryTile` renders both. */
export interface RankedCategory {
  category: string;
  categoryKey: string;
  amount: number;
  /** Share of the kind's total, 0-100. */
  percentage: number;
  /** The row's second line (`describeCategoryRowDetail`): only when the caller passes `scheduling`. */
  detail?: string;
}

export interface CategoryRanking {
  rows: RankedCategory[];
  total: number;
  /** What the capped rows leave out; null when every category is shown. */
  remainder: { amount: number; percentage: number } | null;
}

/**
 * The period's top categories of one kind — spending (fixed, variable, debt) or income —
 * keyed by category id (the grouping rule), labels qualified only where two keys share a
 * name, capped at `limit` and closed by the residual so the list adds up to its total. A
 * category whose net amount is negative (a reversed salary, a refund larger than the
 * purchases) is not a share of anything: it leaves the ranking, and the shares are measured
 * over the positive categories, so no row can read «il 120%».
 */
export function rankCategories(
  expenses: Expense[],
  kind: 'expenses' | 'income',
  limit = 5,
  scheduling?: { now: Date; withMonth: boolean },
): CategoryRanking {
  const selected = expenses.filter((e) => (kind === 'income' ? e.type === 'income' : isSpendingRow(e)));
  const byKey = new Map<string, { name: string; qualifier: string; amount: number; count: number; scheduledCount: number; scheduledDays: string[] }>();
  const todayIso = scheduling ? getItalyDateIso(scheduling.now) : null;
  let total = 0;
  for (const expense of selected) {
    const key = getCategoryKey(expense);
    const entry = byKey.get(key) ?? { name: getCategoryName(expense), qualifier: EXPENSE_TYPE_LABELS[expense.type], amount: 0, count: 0, scheduledCount: 0, scheduledDays: [] };
    const amount = kind === 'income' ? expense.amount : Math.abs(expense.amount);
    entry.amount += amount;
    entry.count += 1;
    if (todayIso) {
      const dayIso = getItalyDateIso(getExpenseDate(expense.date));
      if (dayIso > todayIso) {
        entry.scheduledCount += 1;
        if (!entry.scheduledDays.includes(dayIso)) entry.scheduledDays.push(dayIso);
      }
    }
    total += amount;
    byKey.set(key, entry);
  }
  const ranked = Array.from(byKey.entries())
    .filter(([, entry]) => entry.amount > 0)
    .sort((a, b) => b[1].amount - a[1].amount);
  total = ranked.reduce((sum, [, entry]) => sum + entry.amount, 0);
  if (total <= 0) return { rows: [], total: 0, remainder: null };

  const top = ranked.slice(0, limit);
  const labels = resolveDisplayLabels(top.map(([key, entry]) => ({ key, name: entry.name, qualifier: entry.qualifier })));
  const rows = top.map(([key, entry]) => ({
    category: labels.get(key) ?? entry.name,
    categoryKey: key,
    amount: entry.amount,
    percentage: (entry.amount / total) * 100,
    ...(scheduling ? { detail: describeCategoryRowDetail(entry.count, entry.scheduledCount, entry.scheduledDays, scheduling.withMonth) } : {}),
  }));
  const shown = rows.reduce((sum, row) => sum + row.amount, 0);
  const remainderAmount = total - shown;
  return {
    rows,
    total,
    remainder: ranked.length > limit && remainderAmount > 0 ? { amount: remainderAmount, percentage: (remainderAmount / total) * 100 } : null,
  };
}

/**
 * The second line of a category row (CF9, D-CF15): «3 voci» when everything has happened,
 * «in calendario il 27» (more days: «il 20 e il 27») when every row is still in the calendar,
 * «2 voci · il 27» when some have arrived and others have not. `scheduledDays` are the distinct
 * ISO days after today; `withMonth` adds the month («27 dic») for a period that spans several.
 * `count` is every row of the category (the ones the figure beside it adds up), `scheduledCount` those dated after today.
 */
export function describeCategoryRowDetail(count: number, scheduledCount: number, scheduledDays: string[], withMonth: boolean): string {
  const noun = count === 1 ? '1 voce' : `${count} voci`;
  if (scheduledDays.length === 0) return noun;
  const days = [...scheduledDays].sort().map((iso) => {
    const day = Number(iso.slice(8, 10));
    return withMonth ? `${day} ${MONTH_NAMES_SHORT[Number(iso.slice(5, 7)) - 1].toLowerCase()}` : String(day);
  });
  const list = days.length === 1 ? `il ${days[0]}` : `il ${days.slice(0, -1).join(', il ')} e il ${days[days.length - 1]}`;
  return scheduledCount >= count ? `in calendario ${list}` : `${noun} · ${list}`;
}

// ─── Movements ────────────────────────────────────────────────────────────────

export interface MovementsSummary {
  count: number;
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  /** Spending as a magnitude (the `calculateTotalExpenses` convention): a positive row is not income. */
  expenseTotal: number;
  /** Income as a SIGNED sum, like `summarizePeriodCashflow`: a reversal lowers the total. */
  incomeTotal: number;
  /** The amount MOVED between accounts — an inventory figure, never a flow (a transfer is net-zero). */
  transferTotal: number;
  /** The row with the largest absolute amount, labelled like the feed (note, else category). */
  largest: { label: string; amount: number; type: ExpenseType } | null;
  /**
   * The subset dated after today — listed, not yet happened. Counted across every type
   * (a scheduled income is as unspent as a scheduled instalment); the total is a magnitude,
   * so it never mixes signs. Zero when the period is entirely in the past.
   */
  scheduled: { count: number; total: number };
}

/**
 * The inventory of a list of rows: how many of each type, how much they add up to, the
 * largest of them. `now` splits it into what has happened and what is only in the calendar:
 * the register lists both, and the reading must not let them read as one.
 *
 * The totals answer «quanto fanno in tutto le righe che sto guardando?» — the question a
 * free-text search asks when a recurring note ("caffè") is used as an implicit subcategory.
 * They are the totals of the argument, so with the toolbar narrowing the list they are the
 * totals of the filtered slice, never of the period.
 */
export function summarizeMovements(expenses: Expense[], now: Date): MovementsSummary {
  let expenseCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  let expenseTotal = 0;
  let incomeTotal = 0;
  let transferTotal = 0;
  let scheduledCount = 0;
  let scheduledTotal = 0;
  let largest: Expense | null = null;
  const todayIso = getItalyDateIso(now);
  for (const expense of expenses) {
    if (expense.type === 'income') {
      incomeCount++;
      incomeTotal += expense.amount;
    } else if (expense.type === 'transfer') {
      transferCount++;
      transferTotal += Math.abs(expense.amount);
    } else {
      expenseCount++;
      expenseTotal += Math.abs(expense.amount);
    }
    if (isScheduledAfterDay(expense, todayIso)) {
      scheduledCount++;
      scheduledTotal += Math.abs(expense.amount);
    }
    if (!largest || Math.abs(expense.amount) > Math.abs(largest.amount)) largest = expense;
  }
  return {
    count: expenses.length,
    expenseCount,
    incomeCount,
    transferCount,
    expenseTotal,
    incomeTotal,
    transferTotal,
    largest: largest
      ? { label: largest.notes?.trim() || largest.categoryName, amount: Math.abs(largest.amount), type: largest.type }
      : null,
    scheduled: { count: scheduledCount, total: scheduledTotal },
  };
}

// ─── Calendar ─────────────────────────────────────────────────────────────────

export interface PeriodCalendar {
  dayOfMonth: number;
  daysInMonth: number;
}

/** The day and the length of the month («giorno 14 di 30»), only when the period IS the current Italian month. */
export function resolvePeriodCalendar(period: Period, now: Date): PeriodCalendar | null {
  if (period.kind !== 'month') return null;
  const today = getItalyMonthYear(now);
  if (period.year !== today.year || period.month !== today.month) return null;
  return {
    dayOfMonth: getItalyDate(now).getDate(),
    daysInMonth: new Date(period.year, period.month, 0).getDate(),
  };
}
