/**
 * Every number of Cashflow › Centri di Costo (the list and the detail), free of React and
 * Firestore. The page has NO period axis: a center's cost is its whole cost, so every figure
 * here is lifetime unless it says otherwise — and the ones that use another window carry it
 * in their name (`ytd`, `lastYear`, `trailing…`, the budget's own `period`, `yearScheduled`).
 *
 * A CENTER HAS NO PACE (2026-09-18, the owner's call). A window's end is what is booked plus
 * what is already in the calendar, and nothing else. The linear pace this module used until
 * then was wrong twice over on a project: a recurring series is N real future rows, so its
 * future already sits in `scheduled` and pacing its booked part counted it twice (50 €/month
 * of insurance read 779 € at year end instead of 600); and a project spends in blocks — a
 * repair, August's holiday — that a daily rate extrapolates into a figure nobody can defend
 * (a 1650 € repair on the 17th read «~2942 € a fine mese»). What the rule gives up is said in
 * the guide: habitual spending typed by hand (fuel) is not foreseen. Since 2026-12-22
 * the budgets follow the same rule (D-CF41).
 *
 * A monthly ceiling still reads the month through the Budget page's `summarizeCeiling`
 * (today's mark on the track, the crossing day), so the two tracks never disagree on what
 * was spent; only the risk is the center's own — see `CenterBudgetSummary`.
 *
 * "Booked" means dated up to `now`: a row dated after today (an instalment, a recurring
 * charge) is never counted as spent — it lives in `scheduled`.
 *
 * SIGN CONVENTION: callers pass the center's outgoing rows (amount < 0); every figure returned
 * here is a positive cost.
 */

import type { Expense } from '@/types/expenses';
import type { CostCenter, CostCenterBudgetPeriod, CostCenterLifecycle, CostCenterRecurringSplit } from '@/types/costCenters';
import { getLifecycleStatus, resolveLastActivityDate, splitRecurringVsOneOff } from '@/lib/utils/costCenterUtils';
import { summarizeCeiling } from '@/lib/utils/budgetSummary';
import { getItalyDate, getItalyMonth, getItalyYear, isItalyDayAfter, toDate } from '@/lib/utils/dateHelpers';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';

// ─── The phone composition: the ids (since 2026-10-12) ────────────────────────

/**
 * The tiles of a center's detail below `desktop:`, in the DOM's order; `cdc-` keeps them unique among
 * the `forceMount` tabs. The list has none: it is one list, open at every width (D-CF51,
 * doc/guide/centri-di-costo.md § Composizione mobile).
 */
export const COST_CENTER_SECTION_IDS = {
  centro: 'cdc-centro-costo',
  centroCategorie: 'cdc-centro-categorie',
  centroCiclo: 'cdc-centro-ciclo',
  centroSottocategorie: 'cdc-centro-sottocategorie',
  centroAnalisi: 'cdc-centro-analisi',
  centroMovimenti: 'cdc-centro-movimenti',
} as const;

/** The detail verdict's «Il perché» (its memory: `cost-centers-center`). */
export const COST_CENTER_DETAIL_REST_ID = 'cdc-centro-perche';

// ─── Calendar ─────────────────────────────────────────────────────────────────

export interface YearCalendar {
  dayOfYear: number;
  daysInYear: number;
  daysLeft: number;
}

function daysInYearOf(year: number): number {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return isLeap ? 366 : 365;
}

/**
 * Day of year in Italy time, computed from the calendar fields in UTC so the DST hour never
 * shortens a day (an expense stamped at local midnight came out a day short otherwise).
 */
function dayOfYearOf(date: Date): number {
  const italy = getItalyDate(date);
  const start = Date.UTC(italy.getFullYear(), 0, 0);
  const current = Date.UTC(italy.getFullYear(), italy.getMonth(), italy.getDate());
  return Math.round((current - start) / 86_400_000);
}

/** The year as an annual ceiling reads it: today's day, the year's length, the days left. */
export function resolveYearCalendar(now: Date): YearCalendar {
  const daysInYear = daysInYearOf(getItalyYear(now));
  const dayOfYear = Math.min(dayOfYearOf(now), daysInYear);
  return { dayOfYear, daysInYear, daysLeft: Math.max(0, daysInYear - dayOfYear) };
}

// ─── Row helpers ──────────────────────────────────────────────────────────────

const cost = (expense: Expense) => Math.abs(expense.amount);
/**
 * A row already happened, by Italian calendar DAY — the same boundary Tracciamento's
 * `isScheduledRow` uses, so a spesa recorded today is booked here too whatever hour it carries.
 */
const isBooked = (expense: Expense, now: Date) => !isItalyDayAfter(toDate(expense.date), now);
const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

function sum(rows: Expense[]): number {
  return rows.reduce((total, row) => total + cost(row), 0);
}

/** Whole calendar months from the month of `from` to the month of `to`, both included. */
function monthsBetween(from: Date, to: Date): number {
  return (getItalyYear(to) - getItalyYear(from)) * 12 + (getItalyMonth(to) - getItalyMonth(from)) + 1;
}

function wholeDaysBetween(from: Date, to: Date): number {
  const a = getItalyDate(from);
  const b = getItalyDate(to);
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
}

// ─── The budget ───────────────────────────────────────────────────────────────

export interface CenterBudgetSummary {
  period: CostCenterBudgetPeriod;
  amount: number;
  /** What is used on the window, the rows already in the calendar included («impegnato»). */
  spent: number;
  spentToDate: number;
  scheduled: number;
  /** spent / amount, 0-100 (can exceed 100). */
  usedPct: number;
  /** Today on the window (day / days in month, or day / days in year), 0-100. */
  calendarPct: number;
  /** The FACT: what is booked up to today is already past the ceiling. */
  exceeded: boolean;
  /**
   * The RISK (The Risk-vs-Fact Rule): still under on what is booked, past the ceiling once
   * the rows already in the calendar land. Never a pace — see the module header.
   */
  atRisk: boolean;
  /** max(0, spent − amount): how far past the ceiling the window ends on what is known today. */
  overBy: number;
  remaining: number;
  daysLeft: number;
  /** Monthly only: the day the running total went past the ceiling — after today when it is the calendar that crosses it (`atRisk`). */
  crossedOn: number | null;
  status: 'ok' | 'warning' | 'over';
}

function budgetStatus(usedPct: number): CenterBudgetSummary['status'] {
  return usedPct > 100 ? 'over' : usedPct >= 90 ? 'warning' : 'ok';
}

function summarizeMonthlyBudget(amount: number, expenses: Expense[], now: Date): CenterBudgetSummary | null {
  const ceiling = summarizeCeiling(amount, expenses, now);
  if (!ceiling) return null;
  // Budget's `exceeded` counts the scheduled rows too; here the fact is what is booked, and
  // a crossing the calendar has yet to deliver is the risk.
  const exceeded = ceiling.spentToDate > amount;
  return {
    period: 'monthly',
    amount,
    spent: ceiling.spent,
    spentToDate: ceiling.spentToDate,
    scheduled: ceiling.scheduled,
    usedPct: ceiling.usedPct,
    calendarPct: ceiling.calendarPct,
    exceeded,
    atRisk: !exceeded && ceiling.spent > amount,
    overBy: ceiling.overBy,
    remaining: ceiling.remaining,
    daysLeft: ceiling.calendar.daysLeft,
    crossedOn: ceiling.crossedOn,
    status: budgetStatus(ceiling.usedPct),
  };
}

interface YearSplit {
  spentToDate: number;
  scheduled: number;
}

/** This year's rows split at today (see splitMonthlyTotalExpenses for the month). */
function splitYearSpending(expenses: Expense[], now: Date): YearSplit {
  const year = getItalyYear(now);
  let spentToDate = 0;
  let scheduled = 0;
  for (const expense of expenses) {
    if (getItalyYear(toDate(expense.date)) !== year) continue;
    if (isBooked(expense, now)) spentToDate += cost(expense);
    else scheduled += cost(expense);
  }
  return { spentToDate, scheduled };
}

function summarizeAnnualBudget(amount: number, split: YearSplit, calendar: YearCalendar): CenterBudgetSummary {
  const spent = split.spentToDate + split.scheduled;
  const usedPct = (spent / amount) * 100;
  const exceeded = split.spentToDate > amount;
  return {
    period: 'annual',
    amount,
    spent,
    spentToDate: split.spentToDate,
    scheduled: split.scheduled,
    usedPct,
    calendarPct: (calendar.dayOfYear / calendar.daysInYear) * 100,
    exceeded,
    atRisk: !exceeded && spent > amount,
    overBy: Math.max(0, spent - amount),
    remaining: Math.max(0, amount - spent),
    daysLeft: calendar.daysLeft,
    crossedOn: null,
    status: budgetStatus(usedPct),
  };
}

// ─── One center ───────────────────────────────────────────────────────────────

export interface CenterSummary {
  center: CostCenter;
  /** The center's outgoing rows as given, for the bars and the movements list. */
  expenses: Expense[];
  /** Everything booked up to today — the center's cost. */
  total: number;
  count: number;
  /** Rows dated after today: in the calendar, not spent. */
  scheduled: { total: number; count: number };
  firstDate: Date | null;
  /** Most recent booked row, unscoped — what dormancy is measured on. */
  lastDate: Date | null;
  /** Whole days since `lastDate`; null when never used. */
  idleDays: number | null;
  /** Calendar months from the first expense's month to today's, both included (≥ 1 once used). */
  monthsSpan: number;
  monthsWithSpending: number;
  /** total / monthsSpan — a sporadic project reads as the low monthly cost it is. */
  averageMonthly: number;
  ytd: number;
  /** ytd / total, 0-100. */
  ytdPct: number;
  lastYear: number;
  /** This year's rows dated after today: what the calendar adds to `ytd` by year end. */
  yearScheduled: number;
  /** Booked in the running month up to today. */
  monthSpentToDate: number;
  /** The running month's rows dated after today: what the calendar adds by month end. */
  monthScheduled: number;
  budget: CenterBudgetSummary | null;
  lifecycle: CostCenterLifecycle;
  recurring: CostCenterRecurringSplit;
}

export function summarizeCenter(center: CostCenter, expenses: Expense[], now: Date): CenterSummary {
  const booked = expenses.filter((row) => isBooked(row, now));
  const scheduledRows = expenses.filter((row) => !isBooked(row, now));
  const total = sum(booked);
  const firstDate = booked.length > 0 ? booked.map((row) => toDate(row.date)).reduce((min, date) => (date < min ? date : min)) : null;
  const lastDate = resolveLastActivityDate(booked);
  const lifecycle = getLifecycleStatus(center, lastDate, now);
  const monthsSpan = firstDate ? Math.max(1, monthsBetween(firstDate, now)) : 0;
  const monthsWithSpending = new Set(booked.map((row) => monthKey(getItalyYear(toDate(row.date)), getItalyMonth(toDate(row.date))))).size;

  const year = getItalyYear(now);
  const yearSplit = splitYearSpending(expenses, now);
  const lastYear = sum(booked.filter((row) => getItalyYear(toDate(row.date)) === year - 1));
  const yearCalendar = resolveYearCalendar(now);

  const month = getItalyMonth(now);
  const monthRows = expenses.filter((row) => getItalyYear(toDate(row.date)) === year && getItalyMonth(toDate(row.date)) === month);
  const monthSplit = { spentToDate: sum(monthRows.filter((row) => isBooked(row, now))), scheduled: sum(monthRows.filter((row) => !isBooked(row, now))) };

  const budget = resolveBudget(center, expenses, now, yearSplit, yearCalendar);

  return {
    center,
    expenses,
    total,
    count: booked.length,
    scheduled: { total: sum(scheduledRows), count: scheduledRows.length },
    firstDate,
    lastDate,
    idleDays: lastDate ? Math.max(0, wholeDaysBetween(lastDate, now)) : null,
    monthsSpan,
    monthsWithSpending,
    averageMonthly: monthsSpan > 0 ? total / monthsSpan : 0,
    ytd: yearSplit.spentToDate,
    ytdPct: total > 0 ? (yearSplit.spentToDate / total) * 100 : 0,
    lastYear,
    yearScheduled: yearSplit.scheduled,
    monthSpentToDate: monthSplit.spentToDate,
    monthScheduled: monthSplit.scheduled,
    budget,
    lifecycle,
    recurring: splitRecurringVsOneOff(booked),
  };
}

function resolveBudget(
  center: CostCenter,
  expenses: Expense[],
  now: Date,
  yearSplit: YearSplit,
  yearCalendar: YearCalendar,
): CenterBudgetSummary | null {
  const { budgetAmount, budgetPeriod } = center;
  if (!budgetAmount || budgetAmount <= 0 || !budgetPeriod) return null;
  if (budgetPeriod === 'monthly') return summarizeMonthlyBudget(budgetAmount, expenses, now);
  return summarizeAnnualBudget(budgetAmount, yearSplit, yearCalendar);
}

// ─── The list ─────────────────────────────────────────────────────────────────

/** One center as the list draws it: its spending summary and what came in. */
export interface CenterListRow {
  summary: CenterSummary;
  /** Income booked up to today — lifetime, like the cost it stands beside. */
  income: number;
  /** Booked rows, spending and income together. */
  movements: number;
  /** The most recent booked row of either kind; null when the center has none. */
  lastMovement: Date | null;
}

export interface CostCentersList {
  /** The most expensive first, then by name. */
  active: CenterListRow[];
  archived: CenterListRow[];
}

export interface CenterRows {
  center: CostCenter;
  expenses: Expense[];
  income: Expense[];
}

function listRow({ center, expenses, income }: CenterRows, now: Date): CenterListRow {
  const summary = summarizeCenter(center, expenses, now);
  const received = income.filter((row) => isBooked(row, now));
  return {
    summary,
    income: sum(received),
    movements: summary.count + received.length,
    lastMovement: resolveLastActivityDate([...expenses.filter((row) => isBooked(row, now)), ...received]),
  };
}

/** The list (D-CF51): every center with its own two figures, and no total of all of them. */
export function listCostCenters(rows: ReadonlyArray<CenterRows>, now: Date): CostCentersList {
  const all = rows
    .map((row) => listRow(row, now))
    .sort((a, b) => b.summary.total - a.summary.total || a.summary.center.name.localeCompare(b.summary.center.name, 'it'));
  return {
    active: all.filter((row) => row.summary.lifecycle !== 'archived'),
    archived: all.filter((row) => row.summary.lifecycle === 'archived'),
  };
}

// ─── The bars ─────────────────────────────────────────────────────────────────

export interface MonthRef {
  key: string;
  year: number;
  month: number;
  /** «Set», «Ott» — the axis label. */
  label: string;
  ongoing: boolean;
}

/** The trailing `count` months ending on today's, oldest first. */
export function trailingMonthRefs(now: Date, count: number): MonthRef[] {
  const year = getItalyYear(now);
  const month = getItalyMonth(now);
  const refs: MonthRef[] = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const zeroBased = month - 1 - offset;
    const y = year + Math.floor(zeroBased / 12);
    const m = ((zeroBased % 12) + 12) % 12 + 1;
    refs.push({ key: monthKey(y, m), year: y, month: m, label: MONTH_NAMES_SHORT[m - 1], ongoing: offset === 0 });
  }
  return refs;
}

export interface CenterStackMonth extends MonthRef {
  total: number;
  byCenter: Record<string, number>;
}

export interface CenterStackSeries {
  id: string;
  name: string;
  /** The persisted colour value (a slot key or a legacy hex), resolved by the component. */
  color: string | undefined;
}

export interface CenterMonthStack {
  months: CenterStackMonth[];
  /** The centers with spending in the window, in the list's rank order. */
  centers: CenterStackSeries[];
}

/**
 * The trailing months stacked by center — the hero's bars. Only what is booked counts (the
 * running month shows its spending to date, not its instalments), and a center without a
 * euro in the window is not a series: a legend swatch for an empty band would be a lie.
 */
export function buildCenterMonthStack(summaries: ReadonlyArray<CenterSummary>, now: Date, count: number): CenterMonthStack {
  const refs = trailingMonthRefs(now, count);
  const months: CenterStackMonth[] = refs.map((ref) => ({ ...ref, total: 0, byCenter: {} }));
  const byKey = new Map(months.map((month) => [month.key, month]));
  const spent = new Map<string, number>();

  for (const summary of summaries) {
    const id = summary.center.id;
    for (const month of months) month.byCenter[id] = 0;
    for (const expense of summary.expenses) {
      if (!isBooked(expense, now)) continue;
      const date = toDate(expense.date);
      const month = byKey.get(monthKey(getItalyYear(date), getItalyMonth(date)));
      if (!month) continue;
      const amount = cost(expense);
      month.byCenter[id] += amount;
      month.total += amount;
      spent.set(id, (spent.get(id) ?? 0) + amount);
    }
  }

  const centers = summaries
    .filter(({ center }) => (spent.get(center.id) ?? 0) > 0)
    .map(({ center }) => ({ id: center.id, name: center.name, color: center.color }));
  // Drop the series of the centers that have nothing in the window, so the stack only carries
  // the bands the legend names.
  const kept = new Set(centers.map((center) => center.id));
  for (const month of months) {
    for (const id of Object.keys(month.byCenter)) if (!kept.has(id)) delete month.byCenter[id];
  }
  return { months, centers };
}
