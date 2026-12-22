/**
 * The words of Cashflow › Tracciamento: the verdict that answers «come sta andando il mese
 * (o il periodo scelto)?» before any number, and the one-line reading under each tile.
 *
 * Design: every function is pure and returns a `Narrative` (segments with `mono`/`sign`), so
 * the component sets figures in Geist Mono and colours them by sign while the prose stays
 * prose; no component writes copy. Each phrasing is pinned by a test. The Narrative Honesty
 * Rule holds throughout: a missing input drops its clause (no previous period → no
 * comparison; no income → no rate), never a placeholder. Italian grammar is data, not a
 * guess at render: the tense follows whether the period is still running, the article
 * follows the percentage AS PRINTED (`articleForPercent`), «ad» before a vowel month.
 *
 * Percentages go through the it-IT formatter of lib/utils/formatters (comma decimals); currency through
 * `cachedFormatCurrencyEUR` (nbsp before €, four-digit amounts ungrouped).
 */

import type { Period } from '@/lib/utils/period';
import type { Expense } from '@/types/expenses';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import type { Narrative, NarrativeSegment, PageVerdictModel, VerdictTone } from '@/lib/utils/narrative';
import type {
  CategoryRanking,
  MonthFlow,
  MovementsSummary,
  PeriodCashflowTotals,
  PeriodDelta,
  SavingsHistory,
  ScheduledSlice,
} from '@/lib/utils/tracciamentoSummary';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatNumberIt as formatNumber, formatPercentageIt as formatPercentage } from '@/lib/utils/formatters';
import { articleForPercent, ofThePercent } from '@/lib/utils/patrimonioNarrative';
import { getItalyDate, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { MONTH_NAMES } from '@/lib/constants/months';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { TRACKING_SECTION_IDS, comparedDaysOfPreviousMonth, isYearToDate, resolveAnchorMonth, settleTotals } from '@/lib/utils/tracciamentoSummary';
import type { RowAnswerMap } from '@/components/ui/row-answers';
import type { TrendReading, TrendScissors } from '@/lib/utils/spendingTrend';
import type { AnnualQuota, AnnualQuotaPart } from '@/lib/utils/annualQuota';
import type { TrackingBudgetReading, TrackingCeilingState } from '@/lib/utils/trackingBudget';

/** A month saving this share of its income or more is going well (the Panoramica's bar). */
export const GOOD_SAVINGS_RATE = 20;

// ─── Segment helpers ──────────────────────────────────────────────────────────

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const signed = (text: string, sign: 'positive' | 'negative'): NarrativeSegment => ({ text, mono: true, sign });

/** A whole euro figure, compact (no decimals) — the verdict and the readings never need cents. */
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

function monthInSentence(month: number): string {
  return MONTH_NAMES[month - 1].toLowerCase();
}

/** "a maggio" but "ad agosto" — the euphonic d before a vowel. */
function withPrepositionA(monthName: string): string {
  return /^[aeiou]/i.test(monthName) ? `ad ${monthName}` : `a ${monthName}`;
}

/** "il 40%", "l'8%", "lo 0%" — the printed integer decides the article. */
function percentWithArticle(value: number): NarrativeSegment[] {
  return [prose(articleForPercent(value, 0)), figure(formatPercentage(value, 0))];
}

/**
 * A delta as the reader sees it: one decimal, so a change that prints as 0,0% is narrated as
 * no change — the direction follows the figure AS PRINTED, like the article does.
 */
export function printedDelta(delta: number): number {
  return Math.round(Math.abs(delta) * 10) / 10;
}

/**
 * "gen–ago 2025" — January to the period's anchor month, one year earlier. The only honest
 * comparison for a window that stops mid-year: a full previous year against eight months
 * reads as a drop by construction.
 */
function sameMonthsLastYear(period: Period, now: Date): string {
  const anchor = resolveAnchorMonth(period, now);
  return `${MONTH_NAMES_SHORT[0].toLowerCase()}–${MONTH_NAMES_SHORT[anchor.month - 1].toLowerCase()} ${anchor.year - 1}`;
}

// ─── The period as a grammatical subject ──────────────────────────────────────

export interface PeriodSubject {
  /** The subject of the headline: "Agosto", "Agosto 2025", "Il 2026", "Il periodo". */
  subject: string;
  /** The in-sentence form: "ad agosto", "nel 2026", "nel periodo". */
  inPeriod: string;
  /** Whether the period is still running today — decides the tense. */
  ongoing: boolean;
}

export function describePeriodSubject(period: Period, now: Date): PeriodSubject {
  const today = getItalyMonthYear(now);
  // A period that has not ENDED is ongoing — the current unit and every future one alike: a
  // month of instalments dated next year is not «andato», it has not happened (2026-09-14; the
  // picker offers 2043 because a plan reaches it, and the verdict said «nel 2043 hai speso»).
  if (period.kind === 'month') {
    const sameYear = period.year === today.year;
    const yearSuffix = sameYear ? '' : ` ${period.year}`;
    const name = monthInSentence(period.month);
    return {
      subject: `${MONTH_NAMES[period.month - 1]}${yearSuffix}`,
      inPeriod: `${withPrepositionA(name)}${yearSuffix}`,
      ongoing: period.year > today.year || (sameYear && period.month >= today.month),
    };
  }
  if (period.kind === 'year') {
    return { subject: `Il ${period.year}`, inPeriod: `nel ${period.year}`, ongoing: period.year >= today.year };
  }
  // «Il 2026 finora» — never the bare year, which names the whole twelve months.
  if (period.kind === 'ytd') {
    return {
      subject: `Il ${period.year} finora`,
      inPeriod: `nel ${period.year} finora`,
      ongoing: period.year === today.year && period.throughMonth >= today.month,
    };
  }
  const todayDate = getItalyDate(now);
  todayDate.setHours(0, 0, 0, 0);
  return { subject: 'Il periodo', inPeriod: 'nel periodo', ongoing: period.to >= todayDate };
}

function previousMonthIndex(month: number): number {
  return month === 1 ? 12 : month - 1;
}

/**
 * "su luglio", "sul 2025", "su gen–ago 2025" (a year still running is compared with the same
 * months of the previous year), "sui primi 14 giorni di agosto" (the month in progress is
 * compared with the same days of the previous month, `previousComparisonWindow`) — how the
 * previous period is named; null for a custom range and for a month not yet begun.
 */
export function describeComparisonPhrase(period: Period, now: Date): string | null {
  if (period.kind === 'month') {
    const previous = monthInSentence(previousMonthIndex(period.month));
    const days = comparedDaysOfPreviousMonth(period, now);
    if (days === null) return isFutureMonth(period, now) ? null : `su ${previous}`;
    return days === 1 ? `sul primo giorno di ${previous}` : `sui primi ${days} giorni di ${previous}`;
  }
  if (period.kind === 'ytd') return `su ${sameMonthsLastYear(period, now)}`;
  if (period.kind === 'year') return isYearToDate(period, now) ? `su ${sameMonthsLastYear(period, now)}` : `sul ${period.year - 1}`;
  return null;
}

/**
 * "luglio", "2025", "gen–ago 2025", "1–14 ago" — the previous period as the caption of a delta
 * ("vs luglio"); null for a custom range and for a month not yet begun.
 */
export function describePreviousPeriodLabel(period: Period, now: Date): string | null {
  if (period.kind === 'month') {
    const days = comparedDaysOfPreviousMonth(period, now);
    if (days === null) return isFutureMonth(period, now) ? null : monthInSentence(previousMonthIndex(period.month));
    const short = MONTH_NAMES_SHORT[previousMonthIndex(period.month) - 1].toLowerCase();
    return days === 1 ? `1 ${short}` : `1–${days} ${short}`;
  }
  if (period.kind === 'ytd') return sameMonthsLastYear(period, now);
  if (period.kind === 'year') return isYearToDate(period, now) ? sameMonthsLastYear(period, now) : String(period.year - 1);
  return null;
}

/** A month that starts after today's — nothing lived on its side of a comparison yet. */
function isFutureMonth(period: Extract<Period, { kind: 'month' }>, now: Date): boolean {
  const today = getItalyMonthYear(now);
  return period.year > today.year || (period.year === today.year && period.month > today.month);
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

export interface CashflowVerdictInput {
  period: Period;
  now: Date;
  totals: PeriodCashflowTotals;
  /** Against the previous period; null when there is none (a custom range). */
  delta: PeriodDelta | null;
  /**
   * The part of the period that has not happened yet — instalments and recurring rows dated
   * ahead. The totals above INCLUDE it, so the verdict closes by naming it: without that
   * sentence a forecast would read as a fact.
   */
  scheduled: ScheduledSlice;
}

/**
 * "da qui a fine mese", "da qui a fine anno", "da qui al 20 marzo" — how far the scheduled
 * figure reaches. It is the PERIOD's end, not the last scheduled row's: the amount is
 * bounded by the window the reader is looking at, and «361 € entro ottobre» would be a
 * different (and smaller) claim than the figure actually is.
 *
 * Null for a period with no end to name — the clause is then dropped rather than guessed
 * (the Narrative Honesty Rule).
 */
export function describeScheduledHorizon(period: Period, now: Date): string | null {
  const today = getItalyMonthYear(now);
  const endOfMonthNamed = (year: number, month: number) =>
    year === today.year && month === today.month ? 'a fine mese' : `a fine ${monthInSentence(month)}`;

  if (period.kind === 'month') return endOfMonthNamed(period.year, period.month);
  // A ytd window runs to the END of today's month (period.ts → periodToRange), so it DOES carry
  // the rest of this month: its horizon is that month's end.
  if (period.kind === 'ytd') return endOfMonthNamed(period.year, period.throughMonth);
  if (period.kind === 'year') return period.year === today.year ? 'a fine anno' : `a fine ${period.year}`;
  // A custom range ends on a day, not on a calendar unit: name the day.
  return `al ${format(period.to, 'd MMMM', { locale: it })}`;
}

/**
 * "Nel totale ci sono ancora 1850 € di spese e 500 € di entrate già in calendario da qui a fine
 * anno." — the second sentence of the verdict whenever the period reaches past today; null when
 * it does not.
 *
 * It opens on «Nel totale» and not on «In calendario» because the amount is INSIDE the figure
 * the verdict has just printed, not beside it. The bare existential form shipped until
 * 2026-08-30 and read as an addition — «spese 2910 €. In calendario ci sono ancora 1850 €»
 * invites the reader to sum to 4760, when 1850 is part of the 2910. Centri di Costo says the
 * same words about a total that genuinely EXCLUDES them, which is the other half of the reason
 * this one has to be unambiguous.
 *
 * The verb agrees with the AMOUNT, not with the number of clauses: «1850 €» is plural however
 * few clauses follow it. Only a lone «1 €» takes the singular, and «1 €» means the figure AS
 * PRINTED — the euro figures here are compact, so 1,40 € prints as «1 €» and reads as one.
 * Same rule as `articleForPercent`: Italian grammar follows what the reader sees.
 *
 * `horizon` closes the sentence with how far the figure reaches («a fine mese»); without one
 * the sentence still stands, it just stops at the amount.
 */
export function scheduledSentence(scheduled: ScheduledSlice, horizon: string | null): Narrative | null {
  const amounts: number[] = [];
  const parts: Narrative[] = [];
  if (scheduled.expenses > 0) {
    amounts.push(scheduled.expenses);
    parts.push([figure(euro(scheduled.expenses)), prose(' di spese')]);
  }
  if (scheduled.income > 0) {
    amounts.push(scheduled.income);
    parts.push([figure(euro(scheduled.income)), prose(' di entrate')]);
  }
  if (parts.length === 0) return null;

  const singular = amounts.length === 1 && Math.round(amounts[0]) === 1;
  const narrative: Narrative = [prose(' Nel totale '), prose(singular ? "c'è ancora " : 'ci sono ancora ')];
  parts.forEach((part, index) => {
    if (index > 0) narrative.push(prose(' e '));
    narrative.push(...part);
  });
  narrative.push(prose(' già in calendario'));
  if (horizon) narrative.push(prose(` da qui ${horizon}`));
  narrative.push(prose('.'));
  return narrative;
}

/**
 * The same words as a caption of their own — the leading space of `scheduledSentence` dropped, so
 * the clause can open a line instead of closing a sentence. The `scope` of a verdict whose strip
 * prints totals that CONTAIN the calendar (The Binding-Clause Rule, since 2026-10-10: rendered at
 * every width by `PageVerdict`, after the strip on a phone and under the paragraph at 1440).
 */
export function scheduledScope(scheduled: ScheduledSlice, horizon: string | null): Narrative | null {
  const sentence = scheduledSentence(scheduled, horizon);
  if (!sentence) return null;
  return [{ ...sentence[0], text: sentence[0].text.trimStart() }, ...sentence.slice(1)];
}

/**
 * Tracciamento's scope line: «Nel totale ci sono ancora 1850 € di spese e 500 € di entrate già in
 * calendario da qui a fine mese.» under the three cells, which print the PERIOD's totals;
 * `null` with nothing in the calendar, and the line is simply absent. Its words are
 * `scheduledSentence`'s, the one source of that clause. Analisi gets a scope line of its own in
 * the same form (since 2026-10-14, `describeAnalisiScope` over its own horizon): what it shares is
 * `scheduledScope` above, not this function.
 */
export function describeTrackingScope(period: Period, now: Date, scheduled: ScheduledSlice): Narrative | null {
  return scheduledScope(scheduled, describeScheduledHorizon(period, now));
}

/**
 * The two labels of «Il perché» on a phone (The Binding-Clause Rule): the first sentence restates the strip's
 * three figures, so without a calendar the title stands alone and the whole sentence is «le cifre
 * del periodo»; with a calendar and a lived part, the first sentence (what has happened) stands
 * and the second — «dove chiude il periodo» — goes behind the tap.
 */
export const TRACKING_REST_LABEL_FIGURES = 'le cifre del periodo';
export const TRACKING_REST_LABEL_CLOSING = 'dove chiude il periodo';

/**
 * What the closed rows of Tracciamento say beside their eyebrow (The Closed-Row Rule): words, never
 * a figure. Movimenti is the exception that is no exception — its count («12 di 24 voci»,
 * `describeMovementsCount`) is a count of rows, not of euro.
 */
export const TRACKING_CLOSED_ASIDES = {
  spese: 'per categoria',
  entrate: 'per categoria',
  andamento: 'giorno per giorno',
} as const;

function resolveTone(savingsRate: number | null, expenses: number): VerdictTone {
  if (savingsRate === null) return expenses > 0 ? 'negative' : 'neutral';
  if (savingsRate < 0) return 'negative';
  return savingsRate >= GOOD_SAVINGS_RATE ? 'positive' : 'neutral';
}

function resolveHeadline(subject: PeriodSubject, totals: PeriodCashflowTotals, settled = false): string {
  const { savingsRate, income, expenses } = totals;
  // Judging the lived part with a calendar still ahead: an empty lived part is «not yet», not «none».
  if (income <= 0 && expenses <= 0) return settled ? `Nessun movimento ancora ${subject.inPeriod}.` : `Nessuna entrata né spesa ${subject.inPeriod}.`;
  if (savingsRate === null) return `${capitalise(subject.inPeriod)} hai speso senza entrate.`;
  if (savingsRate < 0) return `${capitalise(subject.inPeriod)} hai speso più di quanto è entrato.`;
  if (savingsRate >= GOOD_SAVINGS_RATE) return `${subject.subject} ${subject.ongoing ? 'sta andando' : 'è andato'} bene.`;
  return `${subject.subject} ${subject.ongoing ? 'tiene' : 'ha tenuto'}, ma con poco margine.`;
}

/** ", in calo del 6,4% su luglio" / ", in aumento del …" / ", invariate su luglio" — or nothing. */
function expensesDeltaClause(delta: PeriodDelta | null, comparison: string | null): Narrative {
  if (!delta || delta.expenses === null || !comparison) return [];
  const printed = printedDelta(delta.expenses);
  if (printed === 0) return [prose(`, invariate ${comparison}`)];
  const falling = delta.expenses < 0;
  return [
    prose(`, in ${falling ? 'calo' : 'aumento'} ${ofThePercent(printed)}`),
    signed(formatPercentage(printed, 1), falling ? 'positive' : 'negative'),
    prose(` ${comparison}`),
  ];
}

/**
 * The first sentence: the savings (or the deficit), then the two totals, then the spending
 * delta — each clause present only when its input is: no income → no rate, no previous period →
 * no comparison. `opening` is the period as the sentence's subject («Ad agosto», «Nel 2026
 * finora»); the tense follows `subject.ongoing`.
 */
function figuresSentence(opening: string, subject: PeriodSubject, totals: PeriodCashflowTotals, delta: PeriodDelta | null, comparison: string | null): Narrative {
  const sentence: Narrative = [];
  if (totals.savingsRate === null) {
    sentence.push(prose(`${opening} nessuna entrata: spese `), figure(euro(totals.expenses)));
  } else {
    if (totals.savingsRate < 0) {
      sentence.push(
        prose(`${opening} le spese ${subject.ongoing ? 'superano' : 'hanno superato'} le entrate di `),
        signed(euro(totals.net), 'negative'),
      );
    } else {
      sentence.push(
        prose(`${opening} hai messo da parte `),
        ...percentWithArticle(totals.savingsRate),
        prose(' ('),
        signed(euro(totals.net), 'positive'),
        prose(')'),
      );
    }
    sentence.push(prose(': entrate '), figure(euro(totals.income)), prose(', spese '), figure(euro(totals.expenses)));
  }
  sentence.push(...expensesDeltaClause(delta, comparison), prose('.'));
  return sentence;
}

/** «il mese», «l'anno», «il periodo» — what «chiude» in the calendar sentence. */
function closingSubject(period: Period): string {
  if (period.kind === 'month') return 'il mese';
  if (period.kind === 'year') return "l'anno";
  return 'il periodo';
}

/**
 * "Il mese chiude a +805 € (il 29%)." — the second sentence of a verdict whose period reaches
 * past today: where the calendar takes the figures the first sentence has just judged. The
 * amounts still to come are NOT repeated here: the scope line under the verdict says them
 * («Nel totale ci sono ancora 1297 € di spese e 2456 € di entrate già in calendario…»).
 *
 * An empty side is named, «Senza entrate attese, il mese chiude…» / «Senza spese attese, …»: the
 * two are materialised differently (an instalment plan writes its future rows, a salary is not
 * recurring — `canTypeRecur`), so a running year holds three months of instalments and no
 * income, and a sentence silent on it would let the 4% it produces pass for a measure. The
 * outcome is the PERIOD's total, the figure the tiles print, so the two sentences meet on the
 * same number.
 */
function calendarSentence(period: Period, totals: PeriodCashflowTotals, scheduled: ScheduledSlice): Narrative {
  // The amounts in the calendar are the scope line's («Nel totale ci sono ancora …», under the
  // verdict): this sentence says only where the calendar takes the period, so the two never repeat
  // each other. An empty side stays named, as «Senza entrate attese» / «Senza spese attese».
  const missing = scheduled.expenses > 0 && scheduled.income <= 0 ? 'Senza entrate attese, ' : scheduled.income > 0 && scheduled.expenses <= 0 ? 'Senza spese attese, ' : null;
  const subject = closingSubject(period);
  const sentence: Narrative = [prose(missing ? ` ${missing}${subject} chiude ` : ` ${capitalise(subject)} chiude `)];

  if (totals.income <= 0) {
    sentence.push(prose('con '), figure(euro(totals.expenses)), prose(' di spese e nessuna entrata.'));
  } else if (totals.net < 0) {
    sentence.push(prose('a '), signed(`−${euro(totals.net)}`, 'negative'), prose('.'));
  } else {
    sentence.push(prose('a '), signed(`+${euro(totals.net)}`, 'positive'));
    if (totals.savingsRate !== null) sentence.push(prose(' ('), ...percentWithArticle(totals.savingsRate), prose(')'));
    sentence.push(prose('.'));
  }
  return sentence;
}

/**
 * The headline + the sentence under it.
 *
 * With nothing in the calendar, the period's totals ARE what happened: one sentence, headline
 * and tone from the totals. With something still ahead — the month in progress, a running year,
 * a period not yet begun — the totals include a forecast (the owner's decision, declared on the
 * page), and the verdict judges what has HAPPENED (`settleTotals`): headline, tone and the first
 * sentence come from the lived part («A settembre finora …»), and a second sentence says where
 * the calendar takes it. Until 2026-09-14 the tone came from the whole span, so on the 14th a
 * salary dated the 15th made the month «andare bene».
 *
 * Where a phone cuts it (since 2026-10-12; The Binding-Clause Rule): the strip
 * under the title prints the period's three totals, so a sentence that restates them goes whole
 * behind «Il perché» (`leadLength: 0`) — without a calendar, or with the calendar alone (nothing
 * lived yet: the verdict IS the calendar sentence). With a calendar AND a lived part the first
 * sentence judges what happened on figures the strip does not print, and stands; the calendar
 * sentence goes behind the tap. A period with no strip at all (nothing in, nothing out) keeps
 * its one sentence whole: the title alone would say less than it (2026-10-12,
 * doc/guide/cashflow-tracciamento.md).
 */
export function buildCashflowVerdict(input: CashflowVerdictInput): PageVerdictModel {
  const subject = describePeriodSubject(input.period, input.now);
  const { totals, scheduled } = input;
  const comparison = describeComparisonPhrase(input.period, input.now);
  const hasCalendar = scheduled.expenses > 0 || scheduled.income > 0;

  if (!hasCalendar) {
    const headline = resolveHeadline(subject, totals);
    const tone = resolveTone(totals.savingsRate, totals.expenses);
    if (totals.income <= 0 && totals.expenses <= 0) {
      // A transfer is a movement, not a flow: the inventory counts it, the verdict must not deny it.
      const sentence =
        totals.transferCount > 0
          ? [prose(`Solo ${totals.transferCount} ${pluralize(totals.transferCount, 'trasferimento', 'trasferimenti')} tra i tuoi conti.`)]
          : [prose('Nessun movimento registrato.')];
      return { headline, tone, sentence };
    }
    return {
      headline,
      tone,
      sentence: figuresSentence(capitalise(subject.inPeriod), subject, totals, input.delta, comparison),
      leadLength: 0,
      restLabel: TRACKING_REST_LABEL_FIGURES,
    };
  }

  const settled = settleTotals(totals, scheduled);
  const headline = resolveHeadline(subject, settled, true);
  // N2 (D-RU9): lived part in the red but the period, calendar included, closes in the black → the
  // tone steps back to neutral. Never `positive`: the verdict judges what happened (2026-09-14).
  const livedTone = resolveTone(settled.savingsRate, settled.expenses);
  const tone: VerdictTone = livedTone === 'negative' && totals.net >= 0 ? 'neutral' : livedTone;
  const calendar = calendarSentence(input.period, totals, scheduled);

  if (settled.income <= 0 && settled.expenses <= 0) {
    // Nothing lived yet: the calendar sentence stands alone (its leading space trimmed).
    return {
      headline,
      tone,
      sentence: [{ ...calendar[0], text: calendar[0].text.trimStart() }, ...calendar.slice(1)],
      leadLength: 0,
      restLabel: TRACKING_REST_LABEL_FIGURES,
    };
  }

  // «finora» marks the lived part; the ytd subject already says it.
  const opening = `${capitalise(subject.inPeriod)}${input.period.kind === 'ytd' ? '' : ' finora'}`;
  const lived = figuresSentence(opening, subject, settled, input.delta, comparison);
  return { headline, tone, sentence: [...lived, ...calendar], leadLength: lived.length, restLabel: TRACKING_REST_LABEL_CLOSING };
}

// ─── The budget verdict (CF4, doc/cashflow-revisione/README.md § 5.4) ────────────────

/**
 * The verdict of a running or future month with a ceiling that what has happened has not exceeded:
 * «A dicembre puoi spendere ancora 600 €.», read on the ceiling (D-CF3: every spending row that counts for
 * the budget, the calendar to month end included). The tone is neutral under the ceiling, `warning` when
 * what is already in the calendar takes the month over it, never on the figure itself (D-CF9, rule 8). On a phone the strip says
 * the figures, so the sentence goes whole behind «Il perché» (`leadLength: 0`).
 */
export function buildTrackingBudgetVerdict(reading: TrackingBudgetReading, month: number): PageVerdictModel {
  const monthName = capitalise(withPrepositionA(monthInSentence(month)));
  const ceiling = figure(euro(reading.ceiling));
  const spent = figure(euro(reading.spentToDate));
  const calendar = figure(euro(reading.scheduled));
  const restLabel = 'il conto del mese';

  if (reading.mode === 'future') {
    if (reading.remaining <= 0) {
      return {
        headline: reading.calendarCrossingDay !== null ? `${monthName} il calendario supera il tetto il ${reading.calendarCrossingDay}.` : `${monthName} il tetto è già tutto impegnato.`,
        tone: 'warning',
        sentence: [prose('Sul tetto di '), ceiling, prose(' hai già '), calendar, prose(' in calendario.')],
        leadLength: 0,
        restLabel,
      };
    }
    return {
      headline: `${monthName} hai già ${euro(reading.scheduled)} in calendario.`,
      tone: 'neutral',
      sentence: [prose('Sul tetto di '), ceiling, prose(' restano '), figure(euro(reading.remaining)), prose(' per il resto del mese.')],
      leadLength: 0,
      restLabel,
    };
  }

  const inCalendar = reading.scheduled > 0 ? [prose(' e ne hai '), calendar, prose(' già in calendario')] : [];

  // The calendar alone carries the month to the ceiling or past it.
  if (reading.remaining <= 0) {
    const over = -reading.remaining;
    return {
      headline: reading.calendarCrossingDay !== null ? `${monthName} il calendario supera il tetto il ${reading.calendarCrossingDay}.` : `${monthName} il tetto è già tutto impegnato.`,
      tone: 'warning',
      sentence: [
        prose('Sul tetto di '), ceiling, prose(' hai speso '), spent, prose(' e ne hai '), calendar, prose(' in calendario'),
        ...(over > 0 ? [prose(': sono '), figure(euro(over)), prose(' oltre il tetto.')] : [prose(': non resta nulla da spendere.')]),
      ],
      leadLength: 0,
      restLabel,
    };
  }

  const remaining = figure(euro(reading.remaining));
  const perDay = reading.perDay !== null ? Math.round(reading.perDay) : null;
  const daysPhrase = `${reading.daysLeft} ${pluralize(reading.daysLeft, 'giorno', 'giorni')}`;

  return {
    headline: `${monthName} puoi spendere ancora ${euro(reading.remaining)}.`,
    tone: 'neutral',
    sentence: [
      prose('Sul tetto di '), ceiling, prose(' hai speso '), spent, ...inCalendar,
      prose(': restano '), remaining,
      ...(perDay !== null ? [prose(', circa '), figure(euro(perDay)), prose(` al giorno per ${daysPhrase}`)] : []),
      prose('.'),
    ],
    leadLength: 0,
    restLabel,
  };
}

/**
 * The closing sentence the GENERIC verdict takes in a running month when the budget cannot lead:
 * «Il tetto di 1.900 € è superato dal 12, di 120 €.» or «Imposta un tetto per sapere ogni giorno quanto
 * puoi spendere ancora.» Null for every other state.
 */
export function describeCeilingClosing(state: TrackingCeilingState): Narrative | null {
  if (state.kind === 'exceeded') {
    return [
      prose(' Il tetto di '), figure(euro(state.ceiling)),
      prose(state.day !== null ? ` è superato dal ${state.day}, di ` : ' è superato, di '),
      signed(euro(state.excess), 'negative'), prose('.'),
    ];
  }
  if (state.kind === 'no-ceiling') return [prose(' Imposta un tetto per sapere ogni giorno quanto puoi spendere ancora.')];
  return null;
}

// ─── Tile readings ────────────────────────────────────────────────────────────

/**
 * "Entrate in aumento del 3,2% su luglio; per ogni euro speso ne entrano 1,67." — the two
 * facts the verdict does not state: how income moved, and the coverage ratio (kept next to
 * the savings rate on purpose: same relationship, different unit).
 */
export function describePeriodCashflow(totals: PeriodCashflowTotals, delta: PeriodDelta | null, comparison: string | null): Narrative | null {
  const clauses: Narrative[] = [];

  if (delta && delta.income !== null && comparison) {
    const printed = printedDelta(delta.income);
    if (printed === 0) {
      clauses.push([prose(`entrate invariate ${comparison}`)]);
    } else {
      const rising = delta.income > 0;
      clauses.push([
        prose(`entrate in ${rising ? 'aumento' : 'calo'} ${ofThePercent(printed)}`),
        signed(formatPercentage(printed, 1), rising ? 'positive' : 'negative'),
        prose(` ${comparison}`),
      ]);
    }
  }
  if (totals.coverageRatio !== null) {
    clauses.push([prose('per ogni euro speso ne entrano '), figure(formatNumber(totals.coverageRatio, 2))]);
  }
  if (clauses.length === 0) return null;

  const narrative: Narrative = [];
  clauses.forEach((clause, index) => {
    if (index > 0) narrative.push(prose('; '));
    narrative.push(...clause);
  });
  narrative[0] = { ...narrative[0], text: capitalise(narrative[0].text) };
  narrative.push(prose('.'));
  return narrative;
}

/**
 * "Il 40% va in Casa; le prime tre fanno il 68%." / "L'87% arriva da Stipendio." — the
 * concentration a ranked list shows but does not say. The phrasing works for any category
 * name because the name is never the grammatical subject.
 */
export function describeCategoryShare(ranking: CategoryRanking, kind: 'expenses' | 'income'): Narrative | null {
  const [top, ...rest] = ranking.rows;
  if (!top) return null;
  const verb = kind === 'income' ? 'arriva da' : 'va in';

  const preposition = kind === 'income' ? 'da' : 'in';
  if (rest.length === 0) return [prose(`Tutto ${preposition} ${top.category}.`)];

  // Decided on the printed integer: a 99,6% share prints as 100% and must not claim it all.
  const narrative: Narrative =
    Math.round(top.percentage) >= 100
      ? [prose(`Quasi tutto ${preposition} ${top.category}`)]
      : (() => {
          const [article, share] = percentWithArticle(top.percentage);
          return [{ ...article, text: capitalise(article.text) }, share, prose(` ${verb} ${top.category}`)];
        })();

  // The top-three clause only when something lies beyond them — otherwise it is a tautology.
  const beyondThree = ranking.rows.length > 3 || ranking.remainder !== null;
  if (kind === 'expenses' && ranking.rows.length >= 3 && beyondThree) {
    const topThree = ranking.rows.slice(0, 3).reduce((sum, row) => sum + row.percentage, 0);
    narrative.push(
      prose('; le prime tre fanno '),
      ...(Math.round(topThree) >= 100 ? [prose('quasi tutto')] : percentWithArticle(topThree)),
    );
  }
  narrative.push(prose('.'));
  return narrative;
}

/** A month's rate as printed in a history reading: "44%", or "−8%" with the loss colour. */
function historyRate(rate: number): NarrativeSegment {
  const text = formatPercentage(Math.abs(rate), 0);
  return rate < 0 ? signed(`−${text}`, 'negative') : figure(text);
}

/** «Gen–Dic 2026» inside a year, «Dic 2025 – Nov 2026» across two. */
function describeWindowBounds(first: MonthFlow, last: MonthFlow): string {
  const short = (m: MonthFlow) => MONTH_NAMES_SHORT[m.month - 1];
  return first.year === last.year ? `${short(first)}–${short(last)} ${last.year}` : `${short(first)} ${first.year} – ${short(last)} ${last.year}`;
}

/**
 * The sub-eyebrow of the unified tile's bars (D-CF12): «Ultimi 12 mesi · Gen–Dic 2026» behind a month,
 * «Mese per mese · Gen–Dic 2026» for a year, a year to date or a range.
 */
export function describeFlowsWindow(flows: MonthFlow[], monthly: boolean): string {
  if (flows.length === 0) return 'Nessun mese';
  const bounds = describeWindowBounds(flows[0], flows[flows.length - 1]);
  return monthly ? `Ultimi ${flows.length} mesi · ${bounds}` : `Mese per mese · ${bounds}`;
}

/**
 * "N spese per 3200 €" — a count with the amount it adds up to. A negative total (income
 * reversed to more than it was received) keeps its minus and its colour, like every other
 * signed figure of the page.
 */
/**
 * «40 spese per 3200 €». A total that would round to «0 €» while the rows are not nothing (three
 * coffees at 1,20 € are 3,60 €; a search on a 0,40 € note) says «meno di 1 €» instead — an
 * inventory that prints zero for rows it has just counted reads as broken.
 */
function countWithTotal(count: number, singular: string, plural: string, total: number): Narrative {
  const head: Narrative = [figure(String(count)), prose(` ${pluralize(count, singular, plural)} per `)];
  if (total !== 0 && Math.abs(total) < 0.5) return [...head, prose('meno di '), figure(euro(1))];
  const amount = total < 0 ? signed(`−${euro(total)}`, 'negative') : figure(euro(total));
  return [...head, amount];
}

/**
 * "47 movimenti, di cui 2 in calendario (406 €): 40 spese per 3200 €, 5 entrate per 4500 € e 2
 * trasferimenti per 500 €; la voce più grande è Stipendio (4200 €)." — the reading of the
 * Movimenti tile. Earlier wording, superseded:
 * "47 movimenti: 40 spese per 3200 €, 5 entrate per 4500 € e 2 trasferimenti per 500 €, di
 * cui 2 in calendario (406 €); la voce più grande è Stipendio (4200 €)." — the inventory's
 * own count and sum by type, and its largest row.
 *
 * The sums are what makes a free-text search an aggregate: with «caffè» typed in the toolbar
 * the reading answers «120 movimenti: 120 spese per 264 €», which is the whole point of
 * reusing one note as an implicit subcategory. They are the sums of the rows the list SHOWS
 * (`filteredExpenses`), never of the period — that is what the tiles above are for.
 *
 * The «di cui … in calendario» clause is what keeps the list honest: the register lists rows
 * dated after today, the figures above it COUNT them, and this is the sentence that decomposes
 * the count the same way `scheduledSentence` decomposes the amount. Both say «di cui» / «nel
 * totale» on purpose — the page speaks one dialect, and neither clause is an addition.
 */
export function describeMovements(summary: MovementsSummary): Narrative | null {
  if (summary.count === 0) return null;

  const parts: Narrative[] = [];
  if (summary.expenseCount > 0) parts.push(countWithTotal(summary.expenseCount, 'spesa', 'spese', summary.expenseTotal));
  if (summary.incomeCount > 0) parts.push(countWithTotal(summary.incomeCount, 'entrata', 'entrate', summary.incomeTotal));
  if (summary.transferCount > 0) {
    parts.push(countWithTotal(summary.transferCount, 'trasferimento', 'trasferimenti', summary.transferTotal));
  }

  // The calendar clause qualifies the COUNT («47 movimenti, di cui 2 in calendario») and comes
  // before the colon: after the per-type totals it read as «2 trasferimenti, di cui 2 in
  // calendario» — a subset of the last type instead of the list.
  const narrative: Narrative = [figure(String(summary.count)), prose(` ${pluralize(summary.count, 'movimento', 'movimenti')}`)];
  if (summary.scheduled.count > 0) {
    narrative.push(prose(', di cui '), figure(String(summary.scheduled.count)), prose(' in calendario ('), figure(euro(summary.scheduled.total)), prose(')'));
  }
  narrative.push(prose(': '));
  parts.forEach((part, index) => {
    if (index > 0) narrative.push(prose(index === parts.length - 1 ? ' e ' : ', '));
    narrative.push(...part);
  });
  if (summary.largest) {
    narrative.push(prose(`; la voce più grande è ${summary.largest.label} (`), figure(euro(summary.largest.amount)), prose(')'));
  }
  narrative.push(prose('.'));
  return narrative;
}

/**
 * «3 voci di Ristoranti a dicembre per 145 €: la più grande è Cena fuori del 2 (68 €).» — the reading
 * of the Movimenti tile while ONE category (or sub-category) is the list's filter, set by a tap on the
 * mosaic or on an income row (CF8, D-CF13/D-CF14). The sums are of the rows the list SHOWS. The day of the
 * largest row is «del 2» inside a month and «del 2 dicembre» over a longer period; null without rows.
 */
export function describeFilteredMovements(label: string, expenses: ReadonlyArray<Expense>, period: Period, now: Date): Narrative | null {
  if (expenses.length === 0) return null;
  const subject = describePeriodSubject(period, now);
  const total = expenses.reduce((sum, expense) => sum + Math.abs(expense.amount), 0);
  const narrative: Narrative = [figure(String(expenses.length)), prose(` ${pluralize(expenses.length, 'voce', 'voci')} di ${label} ${subject.inPeriod} per `), figure(euro(total))];
  if (expenses.length > 1) {
    const largest = expenses.reduce((best, expense) => (Math.abs(expense.amount) > Math.abs(best.amount) ? expense : best));
    const date = getExpenseDate(largest.date);
    const day = period.kind === 'month' ? `${date.getDate()}` : format(date, 'd MMMM', { locale: it });
    narrative.push(prose(`: la più grande è ${largest.notes?.trim() || largest.categoryName} del ${day} (`), figure(euro(largest.amount)), prose(')'));
  }
  narrative.push(prose('.'));
  return narrative;
}

/** The aside of the Movimenti tile: "47 voci", or "12 di 47 voci" when the toolbar narrows the list. */
export function describeMovementsCount(shown: number, total: number): Narrative {
  if (total === 0) return [prose('nessuna voce')];
  const voci: Narrative = [figure(String(total)), prose(` ${pluralize(total, 'voce', 'voci')}`)];
  return shown === total ? voci : [figure(String(shown)), prose(' di '), ...voci];
}

// ─── The closed rows' answers (2026-10-16) ────────────────────────────────────

/**
 * A category ranking as a closed row answers it: «Auto 29%», the first row as `RankedRows` prints
 * it (the share rounded to the integer). One category is «tutto in Casa» with no figure (it is the
 * whole total), and a first share that PRINTS as 100% beside other rows is «quasi tutto in Casa»,
 * the reading's own words — the row never claims it all. Null without rows (the empty state).
 * Shared by Tracciamento and Analisi, whose category tiles are the same tile.
 */
export function describeCategoryShareAnswer(ranking: CategoryRanking, kind: 'expenses' | 'income'): Narrative | null {
  const [top, ...rest] = ranking.rows;
  if (!top) return null;
  const preposition = kind === 'income' ? 'da' : 'in';
  if (rest.length === 0) return [prose(`tutto ${preposition} ${top.category}`)];
  const share = Math.round(top.percentage);
  if (share >= 100) return [prose(`quasi tutto ${preposition} ${top.category}`)];
  return [prose(top.category), figure(`${share}%`)];
}

export interface TrackingClosedAnswersInput {
  expenseRanking: CategoryRanking;
  incomeRanking: CategoryRanking;
  /** «Andamento del mese»: absent when the period is not a month (the row does not exist then). */
  spendingTrend?: TrendReading | null;
  /**
   * The period's totals and what of them is still in the calendar: «Entrate, spese e risparmio» answers its
   * savings («risparmio ~1.800 €») and «Entrate per categoria» the income still to come (CF10, § 6.2).
   * Absent → those two rows keep their aside.
   */
  flows?: { totals: { income: number; expenses: number; net: number }; scheduled: { income: number; count: number } } | null;
}

/**
 * «risparmio ~1.800 €» — the period's net as the closed row of «Entrate, spese e risparmio» says it (CF10,
 * the sketch's § 7): « ~» while something of the period is still in the calendar, the loss colour and the
 * «−» when spending passed income. Null when nothing came in or out.
 */
export function describeFlowsAnswer(totals: { income: number; expenses: number; net: number }, hasCalendar: boolean): Narrative | null {
  if (totals.income <= 0 && totals.expenses <= 0) return null;
  const amount = `${hasCalendar ? '~' : ''}${totals.net < 0 ? '\u2212' : ''}${euro(totals.net)}`;
  return [prose('risparmio'), totals.net < 0 ? signed(amount, 'negative') : figure(amount)];
}

/**
 * «3.100 € in calendario» when every euro of the period's income is still ahead (the sketch's § 7); once
 * something has arrived the row answers its first category, as before.
 */
export function describeIncomeAnswer(ranking: CategoryRanking, income: number, scheduledIncome: number): Narrative | null {
  if (scheduledIncome > 0 && scheduledIncome >= income - 0.005) return [figure(euro(scheduledIncome)), prose('in calendario')];
  return describeCategoryShareAnswer(ranking, 'income');
}

/**
 * What Tracciamento's closed rows answer (components/ui/row-answers.tsx in the landscape index, and the row's
 * own aside below `desktop:` since CF10): the first category of the spending ranking, the period's savings, the
 * income still in the calendar or its first category — none of them in the strip, THE tile or the verdict's
 * first sentence. Movimenti keeps its count: an inventory's honest answer is how many rows it lists, and it
 * follows the toolbar's filters.
 */
export function describeTrackingClosedAnswers({ expenseRanking, incomeRanking, spendingTrend = null, flows = null }: TrackingClosedAnswersInput): RowAnswerMap {
  return {
    [TRACKING_SECTION_IDS.andamento]: describeSpendingTrendAnswer(spendingTrend),
    [TRACKING_SECTION_IDS.spese]: describeCategoryShareAnswer(expenseRanking, 'expenses'),
    [TRACKING_SECTION_IDS.periodo]: flows ? describeFlowsAnswer(flows.totals, flows.scheduled.count > 0) : null,
    [TRACKING_SECTION_IDS.entrate]: flows
      ? describeIncomeAnswer(incomeRanking, flows.totals.income, flows.scheduled.income)
      : describeCategoryShareAnswer(incomeRanking, 'income'),
    [TRACKING_SECTION_IDS.movimenti]: null,
  };
}


// ─── Entrate, spese e risparmio (CF7, D-CF12; doc/cashflow-revisione/README.md § 5.6) ───

interface FlowsReadingInput {
  period: Period;
  now: Date;
  totals: PeriodCashflowTotals;
  /** The months of the window, with the closed ones ranked (`summarizeSavingsHistory`). */
  history: SavingsHistory;
  /** Something of the period is still in the calendar: the tense, and the «circa». */
  hasCalendar: boolean;
}

function monthIsRunningOrAhead(period: Period, now: Date): boolean {
  if (period.kind !== 'month') return false;
  const today = getItalyMonthYear(now);
  return period.year > today.year || (period.year === today.year && period.month >= today.month);
}

/** A month named for a window that may cross a year: «aprile», «dicembre 2025». */
function monthInWindow(month: MonthFlow, anchorYear: number): string {
  return month.year === anchorYear ? monthInSentence(month.month) : `${monthInSentence(month.month)} ${month.year}`;
}

/** «nei 5», «negli 11», «negli 8»: the article follows the number AS SPOKEN (otto, undici, ottanta…). */
function inThe(count: number): string {
  return startsWithVowelSound(count) ? 'negli' : 'nei';
}

/** «dei 5», «degli 11». */
function ofThe(count: number): string {
  return startsWithVowelSound(count) ? 'degli' : 'dei';
}

function startsWithVowelSound(count: number): boolean {
  return count === 1 || count === 8 || count === 11 || (count >= 80 && count < 90);
}

/** «gen–nov», «dic 2025–nov 2026» — the first and the last of a run of months. */
function windowSpan(months: readonly MonthFlow[]): string {
  if (months.length === 0) return '';
  const first = months[0];
  const last = months[months.length - 1];
  const short = (m: MonthFlow) => MONTH_NAMES_SHORT[m.month - 1].toLowerCase();
  if (first.year === last.year) return first === last ? short(first) : `${short(first)}–${short(last)}`;
  return `${short(first)} ${first.year}–${short(last)} ${last.year}`;
}

function listWords(words: string[]): string {
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} e ${words[words.length - 1]}`;
}

function closedMonthsOf(history: SavingsHistory): MonthFlow[] {
  return history.months.filter((m) => m !== history.ongoing && !m.scheduled);
}

/** «le spese hanno superato le entrate in marzo, luglio e agosto» — the closed months with a negative net. */
function describeOverspentMonths(history: SavingsHistory, anchorYear: number): string | null {
  const over = closedMonthsOf(history).filter((m) => m.net < 0);
  if (over.length === 0) return null;
  const names = over.slice(0, 3).map((m) => monthInWindow(m, anchorYear));
  const hidden = over.length - names.length;
  if (hidden > 0) names.push(hidden === 1 ? 'un altro' : `altri ${hidden}`);
  return `le spese hanno superato le entrate in ${listWords(names)}`;
}

/**
 * The reading of the «Entrate e spese» view: what is left, then what the closed months of the window brought in
 * and spent, and the months where spending beat income. Six cases: a running month, a closed month, a year
 * (running or past); a year to date and a range read as the year does.
 */
export function describeFlowsReading({ period, now, totals, history, hasCalendar }: FlowsReadingInput): Narrative | null {
  if (totals.income <= 0 && totals.expenses <= 0) return null;
  const left = totals.net >= 0;
  const amount = left ? figure(euro(totals.net)) : signed(euro(totals.net), 'negative');
  const calendarClause = hasCalendar ? ', con quello che è in calendario,' : '';
  const anchorYear = period.kind === 'month' ? period.year : history.months[history.months.length - 1]?.year ?? 0;
  const overspent = describeOverspentMonths(history, anchorYear);

  if (period.kind === 'month') {
    const running = monthIsRunningOrAhead(period, now);
    const name = withPrepositionA(monthInSentence(period.month));
    const head: Narrative = running
      ? [prose(`${capitalise(name)}${calendarClause} ${left ? 'restano' : 'mancano'} `), amount, prose('.')]
      : [prose(`${capitalise(name)} ${left ? 'sono rimasti' : 'sono mancati'} `), amount, prose('.')];
    // A running month is not closed (the filter already left it out); a closed one is the window's last, in its sums.
    const closed = closedMonthsOf(history);
    if (closed.length < 2) return head;
    const income = closed.reduce((sum, m) => sum + m.income, 0);
    const spent = closed.reduce((sum, m) => sum + m.expenses, 0);
    // D-CF38: the window may run past the chosen month, so the scope names the window's closed months, not the month.
    const scope = `${capitalise(inThe(closed.length))} ${closed.length} mesi chiusi della finestra (${windowSpan(closed)})`;
    return [
      ...head,
      prose(` ${scope} sono entrati `), figure(euro(income)), prose(' e usciti '), figure(euro(spent)),
      prose(overspent ? `${running ? ': ' : '; '}${overspent}.` : '.'),
    ];
  }

  const subject = period.kind === 'year' ? `nel ${period.year}` : period.kind === 'ytd' ? 'da inizio anno' : 'nel periodo';
  const running = hasCalendar;
  const sentence: Narrative = running
    ? [prose(`${capitalise(subject)}${calendarClause} entrano `), figure(euro(totals.income)), prose(' ed escono '), figure(euro(totals.expenses)), prose(`: ${left ? 'restano' : 'mancano'} `), amount, prose('.')]
    : [prose(`${capitalise(subject)} sono entrati `), figure(euro(totals.income)), prose(' e usciti '), figure(euro(totals.expenses)), prose(`: ${left ? 'sono rimasti' : 'sono mancati'} `), amount, prose('.')];
  return overspent ? [...sentence, prose(` ${capitalise(overspent)}.`)] : sentence;
}

/**
 * The reading of the «Risparmio» view: the period's rate against the mean of the closed months, and the best
 * and worst month. «Circa» whenever the rate still holds calendar; the mean is a figure here, never a line.
 */
export function describeSavingsViewReading({ period, now, totals, history, hasCalendar }: FlowsReadingInput): Narrative | null {
  const rate = totals.savingsRate;
  if (rate === null) return totals.expenses > 0 ? [prose('Senza entrate nel periodo il risparmio non ha un tasso: contano le cifre.')] : null;
  const anchorYear = period.kind === 'month' ? period.year : history.months[history.months.length - 1]?.year ?? 0;
  const rateText: NarrativeSegment[] = rate < 0 ? [historyRate(rate)] : percentWithArticle(rate);
  const approx = hasCalendar ? 'circa ' : '';

  const tail: Narrative = [];
  if (history.measuredCount >= 2 && history.best && history.worst && (history.best.savingsRate ?? 0) !== (history.worst.savingsRate ?? 0)) {
    const label = period.kind === 'month' && !monthIsRunningOrAhead(period, now) ? ['il migliore è stato', 'il peggiore'] : ['il mese migliore è stato', 'il peggiore'];
    tail.push(
      prose(`; ${label[0]} ${monthInWindow(history.best, anchorYear)} (`), historyRate(history.best.savingsRate ?? 0),
      prose(`), ${label[1]} ${monthInWindow(history.worst, anchorYear)} (`), historyRate(history.worst.savingsRate ?? 0), prose(')'),
    );
  }

  if (period.kind === 'month') {
    const running = monthIsRunningOrAhead(period, now);
    const head: Narrative = [prose(`${capitalise(withPrepositionA(monthInSentence(period.month)))} ${running ? `metti da parte ${approx}` : 'hai messo da parte '}`), ...rateText];
    const average = history.average;
    let compare: Narrative = [];
    if (average !== null && history.measuredCount >= 2) {
      const above = Math.round(rate) > Math.round(average);
      const same = Math.round(rate) === Math.round(average);
      // «della media del 12%», «della media di −8%»: the preposition follows the printed figure.
      const avgText: NarrativeSegment[] = average < 0 ? [prose('di '), historyRate(average)] : [prose(ofThePercent(average, 0)), figure(formatPercentage(average, 0))];
      const closedMonths = closedMonthsOf(history);
      const span = running
        ? [prose(' su '), figure(String(history.closedCount)), prose(` ${pluralize(history.closedCount, 'mese chiuso', 'mesi chiusi')}`)]
        : [prose(` ${ofThe(closedMonths.length)} ${closedMonths.length} mesi chiusi della finestra (${windowSpan(closedMonths)})`)];
      compare = [prose(`, ${same ? 'in linea con' : above ? 'sopra' : 'sotto'} la ${running ? 'tua ' : ''}media `), ...avgText, ...span];
    }
    return [...head, ...compare, ...tail, prose('.')];
  }

  const subject = period.kind === 'year' ? `Nel ${period.year}` : period.kind === 'ytd' ? 'Da inizio anno' : 'Nel periodo';
  return [prose(`${subject} metti da parte ${approx}`), ...rateText, prose(' delle entrate'), ...tail, prose('.')];
}


// ─── Andamento del mese (doc/andamento-spese/README.md § 5.5) ─────────────────

/** «Al 25», «All'8», «All'11», «Al 1°» — the article follows the day AS SPOKEN. */
function dayInSentence(day: number): string {
  if (day === 1) return 'Al 1°';
  return day === 8 || day === 11 ? `All'${day}` : `Al ${day}`;
}

/** The sign of a spending delta: more is the loss colour, less the gain; null when it prints as zero euro. */
function trendDeltaSign(delta: number): 'positive' | 'negative' | null {
  if (Math.round(Math.abs(delta)) === 0) return null;
  return delta > 0 ? 'negative' : 'positive';
}

/**
 * The tile's reading: how much the month has cost so far and how it stands against the comparison at
 * the same days. The difference is judged on the printed euro («0 €» says «come»), a past month is
 * judged whole (a month that closed is judged whole, and a shorter comparison month loses none of the
 * days the axis does not show), a month with no comparison says so instead of leaving a gap.
 */
export function describeSpendingTrend(reading: TrendReading): Narrative {
  const monthName = monthInSentence(reading.month);
  if (reading.relation === 'future') {
    const lead = reading.scheduled > 0
      ? [prose(`${capitalise(withPrepositionA(monthName))} ci sono già `), figure(euro(reading.scheduled)), prose(' di spese in calendario.')]
      : [prose(`${capitalise(withPrepositionA(monthName))} non ci sono ancora spese in calendario.`)];
    return reading.comparison ? [...lead, prose(` ${reading.comparison.comparison.phrases.closes} `), figure(euro(reading.comparison.total)), prose('.')] : lead;
  }

  const opening = reading.relation === 'current' && reading.day !== null ? `${dayInSentence(reading.day)} ${monthName}` : capitalise(withPrepositionA(monthName));
  const spent: NarrativeSegment[] = [prose(`${opening} hai speso `), figure(euro(reading.spent))];
  if (!reading.comparison || reading.comparison.delta === null) {
    return [...spent, prose('. Nessun mese prima da confrontare.')];
  }

  const { comparison, delta, total } = reading.comparison;
  const sign = trendDeltaSign(delta);
  const tail = reading.relation === 'past' ? " sull'intero mese." : ' agli stessi giorni.';
  const against: NarrativeSegment[] = sign
    ? [prose(', '), signed(euro(delta), sign), prose(` ${delta > 0 ? 'in più' : 'in meno'} ${comparison.phrases.than}${tail}`)]
    : [prose(`, come ${comparison.phrases.like}${tail}`)];
  // D-CF36: with the mean, the scissors at the reading's day say where the month stands among the normal ones; the
  // ceiling is the chart's zone and the verdict's, no longer this sentence's.
  if (reading.scissors) return [...spent, ...against, ...trendScissors(reading.relation, reading.spent, reading.scissors)];
  if (reading.relation === 'past') return [...spent, ...against];
  return [...spent, ...against, prose(` ${comparison.phrases.closes} `), figure(euro(total)), prose('.')];
}

/**
 * «Al 16 i mesi normali avevano speso tra 1.403 € (aprile) e 2.075 € (novembre): sei sotto il più leggero.» — the
 * running month; a closed one: «Un mese normale chiudeva tra 1.964 € (aprile) e 2.632 € (novembre).»
 */
function trendScissors(relation: TrendReading['relation'], spent: number, scissors: TrendScissors): NarrativeSegment[] {
  const { low, high, day } = scissors;
  const named = (point: { month: number; value: number }): NarrativeSegment[] => [figure(euro(point.value)), prose(` (${monthInSentence(point.month)})`)];
  const same = euro(low.value) === euro(high.value);
  if (relation === 'past') {
    return same
      ? [prose(' Un mese normale chiudeva a '), ...named(low), prose('.')]
      : [prose(' Un mese normale chiudeva tra '), ...named(low), prose(' e '), ...named(high), prose('.')];
  }
  const where = spent < low.value ? 'sei sotto il più leggero' : spent > high.value ? 'sei sopra il più pesante' : 'sei dentro';
  const lead = ` ${dayInSentence(day)} i mesi normali avevano speso `;
  if (same) return [prose(lead), ...named(low), prose(spent < low.value ? ': sei sotto.' : spent > high.value ? ': sei sopra.' : '.')];
  return [prose(`${lead}tra `), ...named(low), prose(' e '), ...named(high), prose(`: ${where}.`)];
}

/** The line under the plot naming the months the mean left out; null when none was. */
export function describeExcludedMonths(excluded: readonly { month: number; total: number }[]): string | null {
  if (excluded.length === 0) return null;
  const list = excluded.map((m) => `${MONTH_NAMES[m.month - 1].toLowerCase()} (${euro(m.total)})`).join(', ');
  return `Fuori dalla media ${excluded.length} ${excluded.length === 1 ? 'mese fuori scala' : 'mesi fuori scala'}: ${list}.`;
}

/** The closed row's answer in the landscape index: «7 € sopra la media», «come settembre»; null without a comparison. */
function describeSpendingTrendAnswer(reading: TrendReading | null): Narrative | null {
  if (!reading?.comparison || reading.comparison.delta === null) return null;
  const { comparison, delta } = reading.comparison;
  const sign = trendDeltaSign(delta);
  if (!sign) return [prose(`come ${comparison.phrases.short}`)];
  return [signed(euro(delta), sign), prose(`${delta > 0 ? 'sopra' : 'sotto'} ${comparison.phrases.short}`)];
}

// ─── The quota of the annual budgets (CF6b, § 5.5.1, D-CF29, D-CF30) ─────────

/** «500 € al mese · 6.000 € ÷ 12» — the head of the row. */
export function describeQuotaHead(quota: AnnualQuota): string {
  return `${euro(quota.quota)} al mese · ${euro(quota.yearTotal)} ÷ 12`;
}

export interface AnnualQuotaReading {
  /** The sentence under the row, one, in euro: the month against its quota, then the pace of the year. */
  lead: Narrative;
  /** What to do when the pace is exceeded: «Per restare nei budget dell'anno: » · «400 €» · « al mese fino a dicembre.» */
  advice: { before: string; figure: string; after: string } | null;
}

/**
 * The sentence of § 5.5.1: «Dicembre: 385 € della quota di 500 €. Da gennaio 5.320 € su 6.000 €.» A month past
 * its quota says it is an average; a pace exceeded says by how much and, while the year can still be kept, what
 * to spend each month until December. Never red, never «12 quote».
 */
export function describeAnnualQuota(quota: AnnualQuota): AnnualQuotaReading {
  const chosen = quota.months[quota.chosen - 1];
  const name = MONTH_NAMES[quota.chosen - 1];
  const lead: Narrative = [];
  if (!quota.lit) {
    // The running year's view (D-CF40): no month lit, only the pace to today.
    lead.push(prose('Da gennaio a oggi '));
  } else if (quota.overQuota > 0) {
    lead.push(
      prose(`${name}: `),
      figure(euro(chosen.used)),
      prose(', '),
      figure(euro(quota.overQuota)),
      prose(' sopra la quota di '),
      figure(euro(quota.quota)),
      prose('. È una media: un mese di picco ci sta. '),
    );
  } else {
    lead.push(
      prose(`${name}: `),
      figure(euro(chosen.used)),
      prose(' della quota di '),
      figure(euro(quota.quota)),
      prose('. '),
    );
  }
  if (quota.lit) lead.push(prose('Da gennaio '));
  lead.push(figure(euro(quota.sinceJanuary)), prose(' su '), figure(euro(quota.expected)));
  let advice: AnnualQuotaReading['advice'] = null;
  if (quota.overYear > 0) {
    lead.push(prose(": i budget dell'anno sono superati di "), figure(euro(quota.overYear)), prose('.'));
  } else if (quota.overPace > 0) {
    lead.push(prose(': '), figure(euro(quota.overPace)), prose(' oltre il passo.'));
    if (quota.adviceMonthly !== null) {
      advice = {
        before: " Per restare nei budget dell'anno: ",
        figure: euro(quota.adviceMonthly),
        after: ' al mese fino a dicembre.',
      };
    }
  } else lead.push(prose('.'));
  return { lead, advice };
}

export interface QuotaBubble {
  title: string;
  /** Label · figure rows, in order. */
  rows: { label: string; value: string; tone?: 'warning' }[];
  parts: AnnualQuotaPart[] | null;
  /** The pace line, or null for a month after the chosen one. */
  pace: string | null;
}

/** The bubble of one container (D-CF30). `todayMonth` = the chosen month is the running one («a oggi»). */
export function describeQuotaBubble(quota: AnnualQuota, month: number, chosenIsToday: boolean): QuotaBubble {
  const m = quota.months[month - 1];
  const title = MONTH_NAMES[month - 1];
  if (m.position === 'after') {
    return {
      title,
      rows: [{ label: 'In calendario', value: `${euro(m.scheduled)} della quota di ${euro(quota.quota)}` }],
      parts: null,
      pace: null,
    };
  }
  const diff = m.used - quota.quota;
  const rows: QuotaBubble['rows'] = [
    { label: 'Speso nelle categorie annuali', value: euro(m.used) },
    { label: 'Quota del mese', value: euro(quota.quota) },
    diff > 0.5
      ? { label: 'Sopra la quota', value: `+${euro(diff)}`, tone: 'warning' }
      : { label: 'Restano', value: euro(Math.max(0, -diff)) },
  ];
  const gap = quota.sinceJanuary - quota.expected;
  const upTo = chosenIsToday ? 'a oggi' : `a fine ${MONTH_NAMES[quota.chosen - 1].toLowerCase()}`;
  const pace =
    m.position === 'chosen'
      ? `Da gennaio ${upTo} ${amountOf(quota.sinceJanuary)} di ${euro(quota.expected)}: ${euro(Math.abs(gap))} ${gap > 0.5 ? 'oltre' : 'sotto'}.`
      : null;
  return { title, rows, parts: m.parts.length ? m.parts : null, pace };
}

const amountOf = (value: number) => euro(value).replace(/\s*€$/, '');
