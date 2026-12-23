/**
 * Recurring-expense reminders — the pure rules (doc/promemoria-ricorrenze/README.md § 5).
 *
 * Two questions the Cashflow tile «Da controllare» asks, both about rows that already exist:
 *
 *   - «È arrivato l'addebito di Netflix?» — a row of a recurring series or an instalment plan,
 *     from ITS day on (D-PR1), until the user answers.
 *   - «Palestra finisce a gennaio: la rinnovi?» — a recurring series close to its last row (D-PR4).
 *
 * Nothing here reads or writes: rows and the Italian day of «today» go in, the rows to ask about
 * and the words come out. A series is materialised as ordinary rows (recurrenceDates.ts), so
 * there is no rule to evaluate, only rows to look at. Every day is an Italian calendar day as
 * 'YYYY-MM-DD' (`getItalyDateIso`), compared as a string.
 */

import { DEBIT_CHECK_FROM, SERIES_END_LEAD_DAYS } from '@/lib/constants/recurringReminders';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { periodToRange, type Period } from '@/lib/utils/period';
import { rowTitle } from '@/lib/utils/expenseRowSubtitle';
import {
  buildRecurrenceDates,
  MAX_RECURRENCE_OCCURRENCES,
  resolveRecurrenceFrequency,
} from '@/lib/utils/recurrenceDates';
import type { Expense, RecurrenceFrequency } from '@/types/expenses';

const MONTHS = [
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre',
] as const;
const MONTHS_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'] as const;

// ─── Days as 'YYYY-MM-DD' ─────────────────────────────────────────────────────

function parseIso(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

/** `iso` plus `days` calendar days (negative goes back). UTC arithmetic: a day is a day, DST has no say. */
export function addDaysIso(iso: string, days: number): string {
  const { year, month, day } = parseIso(iso);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function monthIndexOf(iso: string): number {
  const { year, month } = parseIso(iso);
  return year * 12 + month - 1;
}

function dayOf(expense: Pick<Expense, 'date'>): string {
  return getItalyDateIso(expense.date);
}

// ─── Which rows ask «è arrivato?» (§ 5.2) ─────────────────────────────────────

/** A row of a recurring series or of an instalment plan (§ 5.2, rule 1). */
function isSeriesRow(row: Expense): boolean {
  return (!!row.isRecurring && !!row.recurringParentId) || (!!row.isInstallment && !!row.installmentParentId);
}

/**
 * The rows that ask «è arrivato l'addebito?» — ALL of: part of a series; a debit (`amount < 0`: an
 * instalment income and a fee row, which carries no series field, stay out, D-PR14); its day is
 * today or before (D-PR1) and not before `fromIso` (D-PR10) nor before the day it was WRITTEN (a
 * series typed in after the fact was seen by whoever typed it); no answer yet and the series not
 * switched off (D-PR6).
 *
 * Newest day first; on the same day the larger amount, then the id — a total order, so the tile
 * does not shuffle between two reads.
 */
export function selectDebitChecks(rows: Expense[], todayIso: string, fromIso: string = DEBIT_CHECK_FROM): Expense[] {
  return rows
    .filter((row) => {
      if (!isSeriesRow(row) || !(row.amount < 0)) return false;
      if (row.debitCheck || row.debitCheckOff) return false;
      const day = dayOf(row);
      if (day > todayIso || day < fromIso) return false;
      if (row.createdAt && day < getItalyDateIso(row.createdAt)) return false;
      return true;
    })
    .sort((a, b) => {
      const byDay = dayOf(b).localeCompare(dayOf(a));
      if (byDay !== 0) return byDay;
      const byAmount = Math.abs(b.amount) - Math.abs(a.amount);
      if (byAmount !== 0) return byAmount;
      return a.id.localeCompare(b.id);
    });
}

// ─── Which series ask «la rinnovi?» (§ 5.3) ───────────────────────────────────

/** A recurring series close to its end, with what the tile needs to say about it. */
export interface SeriesEnd {
  /** The series (`recurringParentId`). */
  parentId: string;
  /** L: the row with the latest day. */
  last: Expense;
  frequency: RecurrenceFrequency;
  /** The first day the series asks. */
  startIso: string;
  /** The day of L: the series asks until then. */
  endIso: string;
  /**
   * The length «Rinnova» offers, in months (monthly) or years (yearly): `L.recurringTerm`, else the
   * distance from the first row to L when the first row's day is known, else null — the caller
   * reads the whole series for those (`getExpensesByRecurringParentId`) and asks again.
   */
  term: number | null;
  /** The day of the series' first row, when known (the caller's map, § 5.3). Null otherwise. */
  firstIso: string | null;
}

/**
 * The length of a series from its first row to its last, as the distance and not the count (a row
 * eliminated with «Non è arrivato» does not shorten it): monthly = months between + 1, yearly =
 * years between + 1. A Palestra from February 2026 to January 2027 is 12.
 */
export function seriesTerm(firstIso: string, lastIso: string, frequency: RecurrenceFrequency): number {
  if (frequency === 'yearly') return parseIso(lastIso).year - parseIso(firstIso).year + 1;
  return monthIndexOf(lastIso) - monthIndexOf(firstIso) + 1;
}

/**
 * The recurring series that ask «la rinnovi?» today.
 *
 * `rows` is the reminder window (`reminderWindow`): the series' last row is the latest of the
 * series in it, and a row after it that exists would be in the window too. From when a series asks:
 *
 *   - monthly: from the day of the row BEFORE the last one (the penultimate payment); a series of
 *     one row in the window, 30 days before it;
 *   - yearly: 30 days before the last row — the previous one is a year back, so it is no start.
 *
 * and until the day of the last row, unless «Lascia finire» was chosen on it. `firstDays` maps a
 * series to the day of its first row (the whole-series read, only needed for a series with no
 * `recurringTerm`); a series with neither stays with `term: null`.
 *
 * Ordered by the last row's day, soonest first.
 */
export function selectSeriesEnds(
  rows: Expense[],
  todayIso: string,
  firstDays: ReadonlyMap<string, string> = new Map(),
): SeriesEnd[] {
  const bySeries = new Map<string, Expense[]>();
  for (const row of rows) {
    if (!row.isRecurring || !row.recurringParentId || !(row.amount < 0)) continue;
    const list = bySeries.get(row.recurringParentId);
    if (list) list.push(row);
    else bySeries.set(row.recurringParentId, [row]);
  }

  const ends: SeriesEnd[] = [];
  for (const [parentId, list] of bySeries) {
    list.sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || a.id.localeCompare(b.id));
    const last = list[list.length - 1];
    const endIso = dayOf(last);
    if (last.seriesEndConfirmedOn) continue;

    const frequency = resolveRecurrenceFrequency(last.recurringFrequency);
    const previous = list.length > 1 ? list[list.length - 2] : undefined;
    const startIso =
      frequency === 'monthly' && previous ? dayOf(previous) : addDaysIso(endIso, -SERIES_END_LEAD_DAYS);
    if (todayIso < startIso || todayIso > endIso) continue;

    const firstIso = firstDays.get(parentId) ?? null;
    const term = last.recurringTerm ?? (firstIso ? seriesTerm(firstIso, endIso, frequency) : null);
    ends.push({ parentId, last, frequency, startIso, endIso, term, firstIso });
  }
  return ends.sort((a, b) => a.endIso.localeCompare(b.endIso) || a.parentId.localeCompare(b.parentId));
}

// ─── The renewal (§ 5.5, the pure half) ───────────────────────────────────────

/** What a renewal copies from the series' last row (D-PR17): the fields, never the answers or the settlement. */
export type RenewalFields = Pick<
  Expense,
  | 'userId'
  | 'type'
  | 'categoryId'
  | 'categoryName'
  | 'subCategoryId'
  | 'subCategoryName'
  | 'amount'
  | 'currency'
  | 'notes'
  | 'link'
  | 'linkedCashAssetId'
  | 'debtAssetId'
  | 'costCenterId'
  | 'costCenterName'
  | 'personalMemberId'
  | 'excludeFromBudget'
  | 'externalPortfolioId'
  | 'externalInstrumentId'
  | 'debitCheckOff'
  | 'recurringFrequency'
  | 'recurringDay'
  | 'recurringParentId'
>;

export interface RenewalRow {
  /** Local midnight of the day, like every series row. */
  date: Date;
  fields: RenewalFields;
  /** The series' length after this renewal, stored on the row (D-PR11). */
  recurringTerm: number;
}

export interface Renewal {
  /** How many rows: `term`, cut to the cap of the cadence. */
  count: number;
  rows: RenewalRow[];
}

/**
 * The rows that extend a series by `term` months (or years): the same day of the month, the same
 * `recurringParentId`, and everything copied from the LAST row — an increase already corrected there
 * is not lost (D-PR17). `isDebtPayoff`, the answers (`debitCheck*`, `seriesEndConfirmedOn`),
 * `importBatchId` and the settlement fields are not copied: a renewed row is a new one.
 *
 * The first date is the month after L (monthly) or the same month the year after (yearly); the
 * day is `L.recurringDay`, else L's own, clamped by `buildRecurrenceDates` to a short month.
 * Writing them (and the fee row of each) is PR2.
 */
export function buildRenewal(last: Expense, term: number): Renewal {
  const frequency = resolveRecurrenceFrequency(last.recurringFrequency);
  const count = Math.max(0, Math.min(Math.floor(term), MAX_RECURRENCE_OCCURRENCES[frequency]));
  const lastDay = parseIso(dayOf(last));
  const recurringDay = last.recurringDay ?? lastDay.day;
  const start =
    frequency === 'yearly'
      ? new Date(lastDay.year + 1, lastDay.month - 1, 1)
      : new Date(lastDay.year, lastDay.month, 1);

  const fields: RenewalFields = {
    userId: last.userId,
    type: last.type,
    categoryId: last.categoryId,
    categoryName: last.categoryName,
    subCategoryId: last.subCategoryId,
    subCategoryName: last.subCategoryName,
    amount: last.amount,
    currency: last.currency,
    notes: last.notes,
    link: last.link,
    linkedCashAssetId: last.linkedCashAssetId,
    debtAssetId: last.debtAssetId,
    costCenterId: last.costCenterId,
    costCenterName: last.costCenterName,
    personalMemberId: last.personalMemberId,
    excludeFromBudget: last.excludeFromBudget,
    externalPortfolioId: last.externalPortfolioId,
    externalInstrumentId: last.externalInstrumentId,
    debitCheckOff: last.debitCheckOff,
    recurringFrequency: frequency,
    recurringDay,
    recurringParentId: last.recurringParentId,
  };
  const dates = buildRecurrenceDates({ start, frequency, count, dayOfMonth: recurringDay });
  return { count, rows: dates.map((date) => ({ date, fields, recurringTerm: term })) };
}

// ─── The words (§ 5.8) ────────────────────────────────────────────────────────

const INSTALMENT_SUFFIX = /\s*\(Installment \d+\/\d+\)\s*$/;

/** The name a reminder uses: the note, an instalment's without its « (Installment i/n)», else the category. */
export function reminderName(expense: Pick<Expense, 'notes' | 'categoryName' | 'isInstallment'>): string {
  if (!expense.isInstallment) return rowTitle(expense);
  return expense.notes?.replace(INSTALMENT_SUFFIX, '').trim() || expense.categoryName;
}

/** «15 dic», or «13 dic 2025» when the year is not today's. */
function shortDay(iso: string, todayIso: string): string {
  const { year, month, day } = parseIso(iso);
  const withYear = year !== parseIso(todayIso).year;
  return `${day} ${MONTHS_SHORT[month - 1]}${withYear ? ` ${year}` : ''}`;
}

/** «È arrivato l'addebito di Netflix?», «È arrivata la rata di Divano?». */
export function describeDebitCheckTitle(expense: Expense): string {
  const name = reminderName(expense);
  return expense.isInstallment ? `È arrivata la rata di ${name}?` : `È arrivato l'addebito di ${name}?`;
}

/**
 * «previsto oggi, 15 dic · Conto Fineco», «previsto ieri, 14 dic», «previsto il 13 dic»; an
 * instalment starts with «rata 2 di 3 · ». The account only when the row has one and the line is
 * not `compact` (the phone's).
 */
export function describeDebitCheckSubtitle(
  expense: Expense,
  todayIso: string,
  options: { accountName?: string | null; compact?: boolean } = {},
): string {
  const day = dayOf(expense);
  const when =
    day === todayIso
      ? `previsto oggi, ${shortDay(day, todayIso)}`
      : day === addDaysIso(todayIso, -1)
        ? `previsto ieri, ${shortDay(day, todayIso)}`
        : `previsto il ${shortDay(day, todayIso)}`;
  const parts: string[] = [];
  if (expense.isInstallment && expense.installmentNumber && expense.installmentTotal) {
    parts.push(`rata ${expense.installmentNumber} di ${expense.installmentTotal}`);
  }
  parts.push(when);
  const account = options.compact ? null : options.accountName?.trim();
  if (account) parts.push(account);
  return parts.join(' · ');
}

/** «Palestra finisce a gennaio: la rinnovi?» — the year too when it is not today's and not the next January's. */
export function describeSeriesEndTitle(end: SeriesEnd, todayIso: string): string {
  const { year, month } = parseIso(end.endIso);
  const today = parseIso(todayIso);
  const needsYear = year !== today.year && !(year === today.year + 1 && month === 1);
  return `${reminderName(end.last)} finisce a ${MONTHS[month - 1]}${needsYear ? ` ${year}` : ''}: la rinnovi?`;
}

/**
 * «ultimo addebito il 10 gennaio · 12 mesi, da febbraio 2026»: the length only when known, «da …»
 * only when the first row's day is; `compact` (the phone) keeps the first part.
 */
export function describeSeriesEndSubtitle(end: SeriesEnd, options: { compact?: boolean } = {}): string {
  const { month, day } = parseIso(end.endIso);
  const lastPart = `ultimo addebito il ${day} ${MONTHS[month - 1]}`;
  if (options.compact || end.term === null) return lastPart;
  const unit = end.frequency === 'yearly' ? (end.term === 1 ? 'anno' : 'anni') : end.term === 1 ? 'mese' : 'mesi';
  let length = `${end.term} ${unit}`;
  if (end.firstIso) {
    const first = parseIso(end.firstIso);
    length += `, da ${end.frequency === 'yearly' ? first.year : `${MONTHS[first.month - 1]} ${first.year}`}`;
  }
  return `${lastPart} · ${length}`;
}

/** «Rinnova per 12 mesi», «Rinnova per 4 anni», «Rinnova per 1 mese». Null when the length is not known. */
export function describeRenewLabel(end: SeriesEnd): string | null {
  if (end.term === null) return null;
  const unit = end.frequency === 'yearly' ? (end.term === 1 ? 'anno' : 'anni') : end.term === 1 ? 'mese' : 'mesi';
  return `Rinnova per ${end.term} ${unit}`;
}

const NUMBER_WORDS = ['zero', 'un', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci'];

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The tile's one-line reading (§ 5.8): a sentence per kind of row, joined. A number is in words up
 * to ten, in figures after. «L'addebito previsto di oggi è passato» says «di oggi» only when the one
 * row is today's.
 */
export function describeReminderReading(checks: Expense[], ends: SeriesEnd[], todayIso: string): string {
  const sentences: string[] = [];

  if (checks.length === 1) {
    const today = dayOf(checks[0]) === todayIso;
    sentences.push(
      `L'addebito previsto${today ? ' di oggi' : ''} è passato: controlla che sia arrivato.`,
    );
  } else if (checks.length > 1) {
    const count = checks.length <= 10 ? capitalised(NUMBER_WORDS[checks.length]) : String(checks.length);
    sentences.push(`${count} addebiti previsti sono passati: controlla che siano arrivati.`);
  }

  if (ends.length > 0) {
    const thisMonth = monthIndexOf(todayIso);
    const allThisMonth = ends.every((end) => monthIndexOf(end.endIso) === thisMonth);
    if (ends.length === 1) {
      sentences.push(allThisMonth ? 'Una ricorrenza finisce questo mese.' : 'Una ricorrenza finisce il mese prossimo.');
    } else {
      const count = ends.length <= 10 ? capitalised(NUMBER_WORDS[ends.length]) : String(ends.length);
      sentences.push(
        allThisMonth
          ? `${count} ricorrenze finiscono questo mese.`
          : `${count} ricorrenze finiscono entro il mese prossimo.`,
      );
    }
  }
  return sentences.join(' ');
}

// ─── The messages after an answer (§ 5.4, § 5.5) ──────────────────────────────

/** «15 dicembre», «15 dicembre 2025» when the year is not today's. */
function longDay(date: Date, now: Date): string {
  const iso = getItalyDateIso(date);
  const { year, month, day } = parseIso(iso);
  return `${day} ${MONTHS[month - 1]}${year !== parseIso(getItalyDateIso(now)).year ? ` ${year}` : ''}`;
}

/**
 * After «Non è arrivato»: «Netflix del 15 dicembre rimossa: puoi spendere 7 € in più.» — the sentence
 * about the budget only with `freed` (the month's «puoi spendere ancora» goes up by it, whole euros), else
 * «Netflix del 15 dicembre rimossa.».
 */
export function describeDebitRemoved(expense: Expense, now: Date, freed: number | null): string {
  const base = `${reminderName(expense)} del ${longDay(expense.date, now)} rimossa`;
  if (freed === null || freed < 0.5) return `${base}.`;
  return `${base}: puoi spendere ${Math.round(freed).toLocaleString('it-IT', { useGrouping: true })} € in più.`;
}

/** After «Rinnova»: «Palestra rinnovata: 12 addebiti da febbraio 2027 a gennaio 2028.» (yearly: from the year's own month). */
export function describeRenewed(name: string, count: number, first: Date, last: Date): string {
  const label = (date: Date) => {
    const { year, month } = parseIso(getItalyDateIso(date));
    return `${MONTHS[month - 1]} ${year}`;
  };
  return `${name} rinnovata: ${count} ${count === 1 ? 'addebito' : 'addebiti'} da ${label(first)} a ${label(last)}.`;
}

/** The tile shows only when the period on screen contains today (D-PR12): the running month, the year so far, the year, a range up to today. */
export function periodContainsToday(period: Period, now: Date): boolean {
  const { from, to } = periodToRange(period);
  return from.getTime() <= now.getTime() && now.getTime() <= to.getTime();
}
