/**
 * Tests for lib/utils/cashflowNarrative.ts — the words of Cashflow › Tracciamento: the
 * verdict that answers «come sta andando il mese (o il periodo)?» and the reading line of
 * every tile. Pure; chartService's Firebase chain is mocked exactly like
 * __tests__/overviewNarrative.test.ts does.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

import type { Period } from '@/lib/utils/period';
import { narrativeToText, splitVerdict, type Narrative } from '@/lib/utils/narrative';
import { summarizeSavingsHistory, type MonthFlow, type PeriodCashflowTotals, type ScheduledSlice } from '@/lib/utils/tracciamentoSummary';
import {
  TRACKING_CLOSED_ASIDES,
  TRACKING_REST_LABEL_CLOSING,
  TRACKING_REST_LABEL_FIGURES,
  describeTrackingScope,
  scheduledScope,
  buildCashflowVerdict,
  describeCategoryShare,
  describeComparisonPhrase,
  describeFlowsReading,
  describeFlowsWindow,
  describeMovements,
  describeScheduledHorizon,
  scheduledSentence,
  describeMovementsCount,
  describePeriodCashflow,
  describePeriodSubject,
  describePreviousPeriodLabel,
  describeSavingsViewReading,
  describeTrackingClosedAnswers,
  type CashflowVerdictInput,
} from '@/lib/utils/cashflowNarrative';
import { TRACKING_SECTION_IDS } from '@/lib/utils/tracciamentoSummary';

// Intl 'it-IT' puts a no-break space before "€" and leaves four-digit amounts ungrouped
// (CLDR minimumGroupingDigits = 2): expectations are written the way the screen prints
// them, with the nbsp flattened to a plain space for readability.
const plain = (narrative: Narrative | null) => (narrative ? narrativeToText(narrative).replace(/ /g, ' ') : null);

const NOW = new Date(2026, 7, 22, 12);
const AUGUST: Period = { kind: 'month', year: 2026, month: 8 };

const TOTALS: PeriodCashflowTotals = { income: 4850, expenses: 2910, net: 1940, savingsRate: 40, coverageRatio: 1.6667, transferCount: 0 };

/** Nothing scheduled — the default for a period that has already happened. */
const NOTHING_SCHEDULED: ScheduledSlice = { count: 0, expenses: 0, income: 0, throughMonth: null };

const INPUT: CashflowVerdictInput = {
  period: AUGUST,
  now: NOW,
  totals: TOTALS,
  delta: { income: 3.19, expenses: -6.43 },
  scheduled: NOTHING_SCHEDULED,
};

describe('the ytd period in words', () => {
  const YTD: Period = { kind: 'ytd', year: 2026, throughMonth: 8 };

  it('should name itself «finora», never as the bare year', () => {
    const subject = describePeriodSubject(YTD, NOW);
    expect(subject.subject).toBe('Il 2026 finora');
    expect(subject.inPeriod).toBe('nel 2026 finora');
    expect(subject.ongoing).toBe(true);
    // The whole year is a different subject.
    expect(describePeriodSubject({ kind: 'year', year: 2026 }, NOW).subject).toBe('Il 2026');
  });

  it('should compare against the same months of the previous year', () => {
    expect(describeComparisonPhrase(YTD, NOW)).toBe('su gen–ago 2025');
    expect(describePreviousPeriodLabel(YTD, NOW)).toBe('gen–ago 2025');
  });

  it('should open the verdict with its own subject', () => {
    const verdict = buildCashflowVerdict({ ...INPUT, period: YTD });
    expect(verdict.headline).toBe('Il 2026 finora sta andando bene.');
    expect(plain(verdict.sentence)).toContain('Nel 2026 finora hai messo da parte');
  });
});

describe('describePeriodSubject', () => {
  it('should name the current month as ongoing, with the euphonic "ad"', () => {
    expect(describePeriodSubject(AUGUST, NOW)).toEqual({ subject: 'Agosto', inPeriod: 'ad agosto', ongoing: true });
    expect(describePeriodSubject({ kind: 'month', year: 2026, month: 5 }, NOW)).toEqual({ subject: 'Maggio', inPeriod: 'a maggio', ongoing: false });
  });

  it('should add the year to a month of another year', () => {
    expect(describePeriodSubject({ kind: 'month', year: 2025, month: 8 }, NOW)).toEqual({
      subject: 'Agosto 2025',
      inPeriod: 'ad agosto 2025',
      ongoing: false,
    });
  });

  it('should name a year and a custom range', () => {
    expect(describePeriodSubject({ kind: 'year', year: 2026 }, NOW)).toEqual({ subject: 'Il 2026', inPeriod: 'nel 2026', ongoing: true });
    expect(describePeriodSubject({ kind: 'year', year: 2024 }, NOW)).toEqual({ subject: 'Il 2024', inPeriod: 'nel 2024', ongoing: false });
    expect(describePeriodSubject({ kind: 'custom', from: new Date(2026, 5, 1), to: new Date(2026, 8, 30) }, NOW)).toEqual({
      subject: 'Il periodo',
      inPeriod: 'nel periodo',
      ongoing: true,
    });
    expect(describePeriodSubject({ kind: 'custom', from: new Date(2026, 5, 1), to: new Date(2026, 6, 31) }, NOW).ongoing).toBe(false);
  });
});

describe('describeComparisonPhrase', () => {
  it('should name the previous month, the previous year, and nothing for a custom range', () => {
    // A closed month against the whole previous month.
    expect(describeComparisonPhrase({ kind: 'month', year: 2026, month: 7 }, NOW)).toBe('su giugno');
    expect(describeComparisonPhrase({ kind: 'month', year: 2026, month: 1 }, NOW)).toBe('su dicembre');
    expect(describeComparisonPhrase({ kind: 'year', year: 2025 }, NOW)).toBe('sul 2024');
    expect(describeComparisonPhrase({ kind: 'custom', from: NOW, to: NOW }, NOW)).toBeNull();
  });

  it('should compare a year still running with the same months of the previous year', () => {
    expect(describeComparisonPhrase({ kind: 'year', year: 2026 }, NOW)).toBe('su gen–ago 2025');
    expect(describePreviousPeriodLabel({ kind: 'year', year: 2026 }, NOW)).toBe('gen–ago 2025');
  });

  it('should compare the month in progress with the same days of the previous month, and say so', () => {
    // NOW is the 22nd: the delta covers 1–22 August against 1–22 July, never a whole July.
    expect(describeComparisonPhrase(AUGUST, NOW)).toBe('sui primi 22 giorni di luglio');
    expect(describePreviousPeriodLabel(AUGUST, NOW)).toBe('1–22 lug');
    // The 1st compares one day; the 31st of a month after a 30-day one clamps to that month's length.
    expect(describeComparisonPhrase(AUGUST, new Date(2026, 7, 1, 12))).toBe('sul primo giorno di luglio');
    expect(describePreviousPeriodLabel(AUGUST, new Date(2026, 7, 1, 12))).toBe('1 lug');
    expect(describeComparisonPhrase({ kind: 'month', year: 2026, month: 10 }, new Date(2026, 9, 31, 12))).toBe('sui primi 30 giorni di settembre');
    // A month not yet begun has nothing lived to compare: no phrase, no caption.
    expect(describeComparisonPhrase({ kind: 'month', year: 2026, month: 11 }, NOW)).toBeNull();
    expect(describePreviousPeriodLabel({ kind: 'month', year: 2026, month: 11 }, NOW)).toBeNull();
  });

  it('should give the bare previous label for a delta caption and the capitalised row label for a projection', () => {
    expect(describePreviousPeriodLabel({ kind: 'month', year: 2026, month: 7 }, NOW)).toBe('giugno');
    expect(describePreviousPeriodLabel({ kind: 'year', year: 2025 }, NOW)).toBe('2024');
    expect(describePreviousPeriodLabel({ kind: 'custom', from: NOW, to: NOW }, NOW)).toBeNull();
  });
});

describe('buildCashflowVerdict', () => {
  it('should praise a month saving 20% or more and state every figure in the sentence', () => {
    const verdict = buildCashflowVerdict(INPUT);

    expect(verdict.headline).toBe('Agosto sta andando bene.');
    expect(verdict.tone).toBe('positive');
    expect(plain(verdict.sentence)).toBe(
      'Ad agosto hai messo da parte il 40% (1.940 €): entrate 4.850 €, spese 2.910 €, in calo del 6,4% sui primi 22 giorni di luglio.',
    );
  });

  it('should judge what has HAPPENED and let a second sentence say where the calendar takes it', () => {
    // 4850/2910 for the month, of which 500 € of income and 1.850 € of spending are still ahead:
    // the lived part is 4350/1060, and that is what the first sentence and the tone judge.
    const both = buildCashflowVerdict({ ...INPUT, scheduled: { count: 3, expenses: 1850, income: 500, throughMonth: 12 } });
    expect(both.headline).toBe('Agosto sta andando bene.');
    expect(plain(both.sentence)).toBe(
      'Ad agosto finora hai messo da parte il 76% (3.290 €): entrate 4.350 €, spese 1.060 €, in calo del 6,4% sui primi 22 giorni di luglio. Il mese chiude a +1.940 € (il 40%).',
    );

    // A slice with a count but no amounts (transfers only) is no calendar: one sentence.
    const transfersOnly = buildCashflowVerdict({ ...INPUT, scheduled: { count: 1, expenses: 0, income: 0, throughMonth: 9 } });
    expect(plain(transfersOnly.sentence)).not.toContain('in calendario');
    expect(plain(transfersOnly.sentence)).not.toContain('finora');
  });

  it('should take its tone from the lived part, not from a salary dated tomorrow', () => {
    // The mirror on 2026-09-14: 2.758 € of income of which 2.456 € dated the 15th; 1.953 € of
    // spending of which 1.297 € ahead. Lived: 302 € in, 656 € out — a deficit, whatever the month closes at.
    const september: Period = { kind: 'month', year: 2026, month: 9 };
    const now = new Date(2026, 8, 14, 12);
    const verdict = buildCashflowVerdict({
      period: september,
      now,
      totals: { income: 2758, expenses: 1953, net: 805, savingsRate: 29.19, coverageRatio: 1.41, transferCount: 0 },
      delta: null,
      scheduled: { count: 7, expenses: 1297, income: 2456, throughMonth: 9 },
    });
    expect(verdict.headline).toBe('A settembre hai speso più di quanto è entrato.');
    // N2 (D-RU9): the calendar takes the month to +805 €, so the tone steps back to neutral (never positive).
    expect(verdict.tone).toBe('neutral');
    expect(plain(verdict.sentence)).toBe(
      'A settembre finora le spese superano le entrate di 354 €: entrate 302 €, spese 656 €. Il mese chiude a +805 € (il 29%).',
    );
  });

  it('should go neutral when the calendar covers a lived deficit, and stay negative when it does not (N2)', () => {
    // Worked by hand — 15 of the month: lived income 0, lived spending 1500. Calendar: income 2800, spending 400.
    // Period totals: income 2800, spending 1900, net +900 → covered → neutral, words unchanged.
    const month: Period = { kind: 'month', year: 2026, month: 9 };
    const now = new Date(2026, 8, 15, 12);
    const covered = buildCashflowVerdict({
      period: month,
      now,
      totals: { income: 2800, expenses: 1900, net: 900, savingsRate: 32.14, coverageRatio: 1.47, transferCount: 0 },
      delta: null,
      scheduled: { count: 3, expenses: 400, income: 2800, throughMonth: 9 },
    });
    expect(covered.headline).toBe('A settembre hai speso senza entrate.');
    expect(covered.tone).toBe('neutral');
    // Calendar income 1000 instead: net = 1000 − 1900 = −900 → not covered → negative as before.
    const notCovered = buildCashflowVerdict({
      period: month,
      now,
      totals: { income: 1000, expenses: 1900, net: -900, savingsRate: -90, coverageRatio: 0.53, transferCount: 0 },
      delta: null,
      scheduled: { count: 3, expenses: 400, income: 1000, throughMonth: 9 },
    });
    expect(notCovered.headline).toBe(covered.headline);
    expect(notCovered.tone).toBe('negative');
  });

  it('should name the EMPTY side of the calendar — instalments are materialised, salaries are not', () => {
    // «Quest'anno» on the mirror: 2.510 € of instalments from October to December and no income
    // scheduled, which took the year's rate from 10% to 4%. The sentence must say why.
    const year: Period = { kind: 'year', year: 2026 };
    const now = new Date(2026, 8, 14, 12);
    const verdict = buildCashflowVerdict({
      period: year,
      now,
      totals: { income: 41531, expenses: 39868, net: 1663, savingsRate: 4.0, coverageRatio: 1.04, transferCount: 0 },
      delta: { income: -4.1, expenses: 34.4 },
      scheduled: { count: 12, expenses: 3806, income: 2456, throughMonth: 12 },
    });
    // The lived part: 41.531 − 2456 in, 39.868 − 3806 out.
    expect(plain(verdict.sentence)).toContain("Nel 2026 finora hai messo da parte l'8% (3.013 €): entrate 39.075 €, spese 36.062 €, in aumento del 34,4% su gen–set 2025.");
    expect(plain(verdict.sentence)).toContain("L'anno chiude a +1.663 € (il 4%).");

    const noIncomeAhead = buildCashflowVerdict({
      period: year,
      now,
      totals: { income: 41531, expenses: 39868, net: 1663, savingsRate: 4.0, coverageRatio: 1.04, transferCount: 0 },
      delta: null,
      scheduled: { count: 9, expenses: 3806, income: 0, throughMonth: 12 },
    });
    expect(plain(noIncomeAhead.sentence)).toContain("Senza entrate attese, l'anno chiude a +1.663 € (il 4%).");
    const noSpendingAhead = buildCashflowVerdict({ ...INPUT, scheduled: { count: 1, expenses: 0, income: 500, throughMonth: 8 } });
    expect(plain(noSpendingAhead.sentence)).toContain('Senza spese attese, il mese chiude a +1.940 € (il 40%).');
  });

  it('should say «not yet» for a period nothing has happened in, and close on what the calendar holds', () => {
    // A year the picker offers only because an instalment plan reaches it.
    const verdict = buildCashflowVerdict({
      period: { kind: 'year', year: 2043 },
      now: NOW,
      totals: { income: 0, expenses: 229, net: -229, savingsRate: null, coverageRatio: null, transferCount: 0 },
      delta: null,
      scheduled: { count: 2, expenses: 229, income: 0, throughMonth: 3 },
    });
    expect(verdict.headline).toBe('Nessun movimento ancora nel 2043.');
    expect(verdict.tone).toBe('neutral');
    expect(plain(verdict.sentence)).toBe("Senza entrate attese, l'anno chiude con 229 € di spese e nessuna entrata.");

    // A deficit the calendar does not repair keeps its sign.
    const deficit = buildCashflowVerdict({
      ...INPUT,
      totals: { income: 1000, expenses: 1300, net: -300, savingsRate: -30, coverageRatio: 0.77, transferCount: 0 },
      delta: null,
      scheduled: { count: 1, expenses: 200, income: 0, throughMonth: 8 },
    });
    expect(plain(deficit.sentence)).toContain('il mese chiude a −300 €.');
  });

  it('should conjugate a future period as not yet happened, never as gone', () => {
    expect(describePeriodSubject({ kind: 'year', year: 2043 }, NOW).ongoing).toBe(true);
    expect(describePeriodSubject({ kind: 'month', year: 2026, month: 11 }, NOW).ongoing).toBe(true);
    expect(describePeriodSubject({ kind: 'month', year: 2027, month: 1 }, NOW).ongoing).toBe(true);
    expect(buildCashflowVerdict({ ...INPUT, period: { kind: 'month', year: 2026, month: 11 }, delta: null }).headline).toBe('Novembre sta andando bene.');
  });

  it('should use the past tense for a closed month and a year', () => {
    expect(buildCashflowVerdict({ ...INPUT, period: { kind: 'month', year: 2026, month: 5 } }).headline).toBe('Maggio è andato bene.');
    expect(buildCashflowVerdict({ ...INPUT, period: { kind: 'year', year: 2025 } }).headline).toBe('Il 2025 è andato bene.');
    expect(buildCashflowVerdict({ ...INPUT, period: { kind: 'year', year: 2026 } }).headline).toBe('Il 2026 sta andando bene.');
  });

  it('should read a thin margin as neutral', () => {
    const verdict = buildCashflowVerdict({ ...INPUT, totals: { ...TOTALS, expenses: 4400, net: 450, savingsRate: 9.28 } });

    expect(verdict.headline).toBe('Agosto tiene, ma con poco margine.');
    expect(verdict.tone).toBe('neutral');
    expect(plain(verdict.sentence)).toContain('hai messo da parte il 9% (450 €)');
  });

  it('should call a deficit by its name, with the figures still in the sentence', () => {
    const deficit = { income: 4850, expenses: 5200, net: -350, savingsRate: -7.2, coverageRatio: 0.93, transferCount: 0 };
    const verdict = buildCashflowVerdict({ ...INPUT, totals: deficit, delta: { income: 3.19, expenses: 12.5 } });

    expect(verdict.headline).toBe('Ad agosto hai speso più di quanto è entrato.');
    expect(verdict.tone).toBe('negative');
    expect(plain(verdict.sentence)).toBe(
      'Ad agosto le spese superano le entrate di 350 €: entrate 4.850 €, spese 5.200 €, in aumento del 12,5% sui primi 22 giorni di luglio.',
    );
    // A closed period takes the past tense, like the headline does.
    expect(plain(buildCashflowVerdict({ ...INPUT, period: { kind: 'month', year: 2026, month: 5 }, totals: deficit, delta: null }).sentence)).toBe(
      'A maggio le spese hanno superato le entrate di 350 €: entrate 4.850 €, spese 5.200 €.',
    );
  });

  it('should drop the comparison clause when there is no previous period or no base', () => {
    expect(plain(buildCashflowVerdict({ ...INPUT, delta: null }).sentence)).toBe(
      'Ad agosto hai messo da parte il 40% (1.940 €): entrate 4.850 €, spese 2.910 €.',
    );
    expect(plain(buildCashflowVerdict({ ...INPUT, delta: { income: 3, expenses: null } }).sentence)).toBe(
      'Ad agosto hai messo da parte il 40% (1.940 €): entrate 4.850 €, spese 2.910 €.',
    );
    expect(plain(buildCashflowVerdict({ ...INPUT, delta: { income: 3, expenses: 0 } }).sentence)).toBe(
      'Ad agosto hai messo da parte il 40% (1.940 €): entrate 4.850 €, spese 2.910 €, invariate sui primi 22 giorni di luglio.',
    );
    // A change that prints as 0,0% is no change: the direction follows the printed figure.
    expect(plain(buildCashflowVerdict({ ...INPUT, delta: { income: 3, expenses: 0.04 } }).sentence)).toContain('spese 2.910 €, invariate sui primi 22 giorni di luglio.');
  });

  it('should not invent a rate without income', () => {
    const verdict = buildCashflowVerdict({
      ...INPUT,
      totals: { income: 0, expenses: 2910, net: -2910, savingsRate: null, coverageRatio: null, transferCount: 0 },
      delta: { income: null, expenses: -6.43 },
    });

    expect(verdict.headline).toBe('Ad agosto hai speso senza entrate.');
    expect(verdict.tone).toBe('negative');
    expect(plain(verdict.sentence)).toBe('Ad agosto nessuna entrata: spese 2.910 €, in calo del 6,4% sui primi 22 giorni di luglio.');
  });

  it('should say when there is nothing to judge, without denying the transfers', () => {
    const empty = { income: 0, expenses: 0, net: 0, savingsRate: null, coverageRatio: null, transferCount: 0 };
    const verdict = buildCashflowVerdict({ ...INPUT, totals: empty, delta: null });

    expect(verdict.headline).toBe('Nessuna entrata né spesa ad agosto.');
    expect(verdict.tone).toBe('neutral');
    expect(plain(verdict.sentence)).toBe('Nessun movimento registrato.');
    expect(plain(buildCashflowVerdict({ ...INPUT, totals: { ...empty, transferCount: 2 }, delta: null }).sentence)).toBe(
      'Solo 2 trasferimenti tra i tuoi conti.',
    );
    expect(plain(buildCashflowVerdict({ ...INPUT, totals: { ...empty, transferCount: 1 }, delta: null }).sentence)).toBe(
      'Solo 1 trasferimento tra i tuoi conti.',
    );
  });

  it('should pick the article from the printed percentage', () => {
    const eight = buildCashflowVerdict({ ...INPUT, totals: { ...TOTALS, savingsRate: 8.4 } });
    expect(plain(eight.sentence)).toContain("hai messo da parte l'8%");
    const zero = buildCashflowVerdict({ ...INPUT, totals: { ...TOTALS, savingsRate: 0.3 } });
    expect(plain(zero.sentence)).toContain('hai messo da parte lo 0%');
  });
});

/**
 * Where a phone cuts the verdict (since 2026-10-12; The Binding-Clause Rule, and with no strip the
 * sentence whole) and the scope line under the strip. Seen red on 2026-10-12 with `leadLength` set to the
 * first sentence in every branch (the no-calendar case then kept «Ad agosto hai messo da parte…»
 * on the first screen beside the three cells that restate it), and with `describeTrackingScope`
 * returning `null` whatever the slice.
 */
describe('the phone cut of the verdict and the scope line', () => {
  const CALENDAR: ScheduledSlice = { count: 3, expenses: 1850, income: 500, throughMonth: 12 };

  it('should hide the whole sentence behind «Il perché · le cifre del periodo» without a calendar', () => {
    const verdict = buildCashflowVerdict(INPUT);
    expect(verdict.leadLength).toBe(0);
    expect(verdict.restLabel).toBe(TRACKING_REST_LABEL_FIGURES);
    const split = splitVerdict(verdict);
    expect(split.lead).toEqual([]);
    expect(plain(split.rest)).toBe(plain(verdict.sentence));
  });

  it('should hide the lone calendar sentence the same way when nothing has happened yet', () => {
    const verdict = buildCashflowVerdict({
      ...INPUT,
      totals: { income: 1850, expenses: 1850, net: 0, savingsRate: 0, coverageRatio: 1, transferCount: 0 },
      scheduled: { count: 2, expenses: 1850, income: 1850, throughMonth: 8 },
    });
    expect(plain(verdict.sentence)).toMatch(/^Il mese chiude /);
    expect(verdict.leadLength).toBe(0);
    expect(verdict.restLabel).toBe(TRACKING_REST_LABEL_FIGURES);
  });

  it('should keep the lived sentence and hide where the calendar takes it, with a calendar and a lived part', () => {
    const verdict = buildCashflowVerdict({ ...INPUT, scheduled: CALENDAR });
    const split = splitVerdict(verdict);
    expect(plain(split.lead)).toBe('Ad agosto finora hai messo da parte il 76% (3.290 €): entrate 4.350 €, spese 1.060 €, in calo del 6,4% sui primi 22 giorni di luglio.');
    expect(plain(split.rest)).toBe(' Il mese chiude a +1.940 € (il 40%).');
    expect(split.restLabel).toBe(TRACKING_REST_LABEL_CLOSING);
    // The cut falls on the sentence boundary: the lead ends with the full stop, the rest opens the next sentence.
    expect(verdict.sentence[verdict.leadLength! - 1].text).toBe('.');
  });

  it('should not cut a period with no strip: nothing in, nothing out, the one sentence stays whole', () => {
    const empty = buildCashflowVerdict({ ...INPUT, totals: { income: 0, expenses: 0, net: 0, savingsRate: null, coverageRatio: null, transferCount: 0 } });
    expect(empty.leadLength).toBeUndefined();
    expect(splitVerdict(empty).rest).toEqual([]);
    const transfers = buildCashflowVerdict({ ...INPUT, totals: { income: 0, expenses: 0, net: 0, savingsRate: null, coverageRatio: null, transferCount: 2 } });
    expect(transfers.leadLength).toBeUndefined();
  });

  it('should write the scope line without the leading space, and none without a calendar', () => {
    const scope = describeTrackingScope(AUGUST, NOW, CALENDAR)!;
    expect(plain(scope)).toBe('Nel totale ci sono ancora 1.850 € di spese e 500 € di entrate già in calendario da qui a fine mese.');
    expect(scope[0].text).not.toMatch(/^\s/);
    expect(describeTrackingScope(AUGUST, NOW, NOTHING_SCHEDULED)).toBeNull();
    // A slice with a count and no amount (transfers ahead) is no calendar either.
    expect(describeTrackingScope(AUGUST, NOW, { count: 1, expenses: 0, income: 0, throughMonth: 9 })).toBeNull();
    // The scope is `scheduledSentence` trimmed, and nothing else: the two say the same words.
    expect(plain(scheduledScope(CALENDAR, 'a fine mese'))).toBe(plain(scheduledSentence(CALENDAR, 'a fine mese'))!.trimStart());
  });

  it('should keep the closed rows in words', () => {
    expect(Object.values(TRACKING_CLOSED_ASIDES).every((aside) => !/\d/.test(aside))).toBe(true);
    expect(TRACKING_CLOSED_ASIDES).toEqual({ spese: 'per categoria', entrate: 'per categoria', andamento: 'giorno per giorno' });
  });
});

describe('describePeriodCashflow', () => {
  it('should state the income delta and the coverage, the two facts the verdict does not', () => {
    expect(plain(describePeriodCashflow(TOTALS, { income: 3.19, expenses: -6.43 }, 'su luglio'))).toBe(
      'Entrate in aumento del 3,2% su luglio; per ogni euro speso ne entrano 1,67.',
    );
    expect(plain(describePeriodCashflow(TOTALS, { income: -8.1, expenses: 0 }, 'su luglio'))).toBe(
      "Entrate in calo dell'8,1% su luglio; per ogni euro speso ne entrano 1,67.",
    );
    expect(plain(describePeriodCashflow(TOTALS, { income: 0, expenses: 0 }, 'su luglio'))).toBe(
      'Entrate invariate su luglio; per ogni euro speso ne entrano 1,67.',
    );
    expect(plain(describePeriodCashflow(TOTALS, { income: -0.03, expenses: 0 }, 'su luglio'))).toContain('Entrate invariate su luglio');
  });

  it('should drop a clause it cannot support and return null with none left', () => {
    expect(plain(describePeriodCashflow(TOTALS, null, null))).toBe('Per ogni euro speso ne entrano 1,67.');
    expect(plain(describePeriodCashflow({ ...TOTALS, coverageRatio: null }, { income: 3.19, expenses: null }, 'su luglio'))).toBe(
      'Entrate in aumento del 3,2% su luglio.',
    );
    expect(describePeriodCashflow({ ...TOTALS, coverageRatio: null }, { income: null, expenses: null }, 'su luglio')).toBeNull();
    expect(describePeriodCashflow({ ...TOTALS, coverageRatio: null }, null, null)).toBeNull();
  });
});

describe('describeCategoryShare', () => {
  const row = (category: string, amount: number, percentage: number) => ({ category, categoryKey: category, amount, percentage });

  it('should name the top spending category and the weight of the first three', () => {
    const ranking = { rows: [row('Casa', 1150, 39.5), row('Alimentari', 520, 17.9), row('Trasporti', 310, 10.7), row('Ristoranti', 265, 9.1)], total: 2910, remainder: null };
    expect(plain(describeCategoryShare(ranking, 'expenses'))).toBe('Il 40% va in Casa; le prime tre fanno il 68%.');
    // Three rows and a residual: the clause is still informative.
    const cut = { rows: ranking.rows.slice(0, 3), total: 2910, remainder: { amount: 750, percentage: 25.8 } };
    expect(plain(describeCategoryShare(cut, 'expenses'))).toBe('Il 40% va in Casa; le prime tre fanno il 68%.');
  });

  it('should not state a tautology nor claim the whole on a rounded share', () => {
    // Exactly three categories: "le prime tre fanno il 100%" says nothing.
    const three = { rows: [row('Casa', 1600, 68.4), row('Alimentari', 620, 26.5), row('Bar', 120, 5.1)], total: 2340, remainder: null };
    expect(plain(describeCategoryShare(three, 'expenses'))).toBe('Il 68% va in Casa.');
    // A 99,6% share prints as 100% while a second row exists.
    const almost = { rows: [row('Casa', 2490, 99.6), row('Bar', 10, 0.4)], total: 2500, remainder: null };
    expect(plain(describeCategoryShare(almost, 'expenses'))).toBe('Quasi tutto in Casa.');
    const almostThree = { rows: [row('Casa', 2490, 99.6), row('Bar', 5, 0.2), row('Taxi', 3, 0.1), row('Caffè', 2, 0.1)], total: 2500, remainder: null };
    expect(plain(describeCategoryShare(almostThree, 'expenses'))).toBe('Quasi tutto in Casa; le prime tre fanno quasi tutto.');
  });

  it('should stop at the top category with fewer than three rows, and say "tutto" for a single one', () => {
    expect(plain(describeCategoryShare({ rows: [row('Casa', 900, 81.8), row('Bar', 200, 18.2)], total: 1100, remainder: null }, 'expenses'))).toBe(
      "L'82% va in Casa.",
    );
    expect(plain(describeCategoryShare({ rows: [row('Casa', 900, 100)], total: 900, remainder: null }, 'expenses'))).toBe('Tutto in Casa.');
  });

  it('should read income as a source', () => {
    const ranking = { rows: [row('Stipendio', 4200, 86.6), row('Dividendi', 650, 13.4)], total: 4850, remainder: null };
    expect(plain(describeCategoryShare(ranking, 'income'))).toBe("L'87% arriva da Stipendio.");
    expect(plain(describeCategoryShare({ rows: [row('Stipendio', 4200, 100)], total: 4200, remainder: null }, 'income'))).toBe('Tutto da Stipendio.');
  });

  it('should return null with no rows', () => {
    expect(describeCategoryShare({ rows: [], total: 0, remainder: null }, 'expenses')).toBeNull();
  });
});

/** Twelve months Sep 2025 → Aug 2026 (August running, the salary in and most spending to come), invented round figures. */
function flowsWindow() {
  const months: MonthFlow[] = [];
  for (let i = 0; i < 12; i++) {
    const year = i < 4 ? 2025 : 2026;
    const month = ((8 + i) % 12) + 1;
    let income = 3000;
    let expenses = 2500;
    if (year === 2026 && (month === 3 || month === 7)) expenses = 3500; // deficit: -500 on 3000
    if (year === 2026 && month === 4) income = 3500; // best month: 1000 on 3500
    if (year === 2026 && month === 8) expenses = 1000; // running
    const net = income - expenses;
    months.push({
      key: `${year}-${String(month).padStart(2, '0')}`,
      year,
      month,
      label: 'x',
      income,
      expenses,
      net,
      savingsRate: (net / income) * 100,
      scheduled: false,
    });
  }
  return months;
}

describe('describeFlowsReading and describeSavingsViewReading (CF7, D-CF12)', () => {
  const months = flowsWindow();
  const history = summarizeSavingsHistory(months, NOW);
  const totals: PeriodCashflowTotals = { income: 3000, expenses: 1000, net: 2000, savingsRate: (2000 / 3000) * 100, coverageRatio: 3, transferCount: 0 };

  it('should read a running month: what is left, the closed months before it, the months that overspent', () => {
    // Closed months (11): income 8 × 3000 + 2 × 3000 + 3500 (April) = 33.500; expenses 8 × 2500 + 2 × 3500 = 27.000... worked
    // by hand: the closed months are Sep–Dec 2025 + Jan–Jul 2026 = 11 months; March and July at 3500, the rest 2500
    // → 9 × 2500 + 2 × 3500 = 29.500; income 10 × 3000 + 3500 = 33.500.
    expect(plain(describeFlowsReading({ period: AUGUST, now: NOW, totals, history, hasCalendar: true }))).toBe(
      'Ad agosto, con quello che è in calendario, restano 2.000 €. Negli 11 mesi chiusi della finestra (set 2025–lug 2026) sono entrati 33.500 € e usciti 29.500 €: le spese hanno superato le entrate in marzo e luglio.',
    );
  });

  it('should name the closed months of the window, not the chosen month (D-CF38)', () => {
    // September–November 2025: three closed months of 3000 in and 2500 out → 9.000 in, 7.500 out, nothing overspent.
    const november: Period = { kind: 'month', year: 2025, month: 11 };
    const closedTotals = { ...totals, expenses: 2500, net: 500, savingsRate: (500 / 3000) * 100 };
    expect(plain(describeFlowsReading({ period: november, now: NOW, totals: closedTotals, history: summarizeSavingsHistory(months.slice(0, 3), NOW), hasCalendar: false }))).toBe(
      'A novembre sono rimasti 500 €. Nei 3 mesi chiusi della finestra (set–nov) sono entrati 9.000 € e usciti 7.500 €.',
    );
    // Spending beat income that month: «sono mancati».
    expect(plain(describeFlowsReading({ period: november, now: NOW, totals: { ...closedTotals, expenses: 3200, net: -200 }, history: summarizeSavingsHistory(months.slice(0, 1), NOW), hasCalendar: false }))).toBe('A novembre sono mancati 200 €.');
  });

  it('should read a year in one sentence for the period and one for the months that overspent', () => {
    const year: Period = { kind: 'year', year: 2026 };
    const yearTotals = { ...totals, income: 37000, expenses: 32000, net: 5000, savingsRate: (5000 / 37000) * 100 };
    expect(plain(describeFlowsReading({ period: year, now: NOW, totals: yearTotals, history, hasCalendar: true }))).toBe(
      'Nel 2026, con quello che è in calendario, entrano 37.000 € ed escono 32.000 €: restano 5.000 €. Le spese hanno superato le entrate in marzo e luglio.',
    );
    expect(plain(describeFlowsReading({ period: year, now: NOW, totals: yearTotals, history, hasCalendar: false }))).toMatch(/^Nel 2026 sono entrati 37\.000 € e usciti 32\.000 €: sono rimasti 5\.000 €\./);
  });

  it('should stay silent on a period with nothing in it', () => {
    expect(describeFlowsReading({ period: AUGUST, now: NOW, totals: { ...totals, income: 0, expenses: 0, net: 0, savingsRate: null }, history, hasCalendar: false })).toBeNull();
  });

  it('should compare the running month with the mean of the closed ones, and name the best and the worst', () => {
    // Rates: eight months at 16,67% (500 on 3000), April 28,57% (1000 on 3500), March and July −16,67%.
    // Mean of the 11 closed months = (8 × 16,667 + 28,571 − 2 × 16,667) / 11 = 128,571 / 11 = 11,69 → 12%.
    expect(plain(describeSavingsViewReading({ period: AUGUST, now: NOW, totals, history, hasCalendar: true }))).toBe(
      'Ad agosto metti da parte circa il 67%, sopra la tua media del 12% su 11 mesi chiusi; il mese migliore è stato aprile (29%), il peggiore marzo (−17%).',
    );
  });

  it('should read a year as its own rate with the best and the worst month', () => {
    const year: Period = { kind: 'year', year: 2026 };
    const yearTotals = { ...totals, savingsRate: 13.5 };
    expect(plain(describeSavingsViewReading({ period: year, now: NOW, totals: yearTotals, history, hasCalendar: true }))).toMatch(/^Nel 2026 metti da parte circa il 14% delle entrate; il mese migliore è stato aprile \(29%\)/);
  });

  it('should name a month of the other year with its year', () => {
    // Window ending November 2026 on a window that starts in December 2025.
    const wide = months.map((m) => ({ ...m, savingsRate: m.month === 12 && m.year === 2025 ? 57 : m.savingsRate }));
    const reading = plain(describeSavingsViewReading({ period: { kind: 'month', year: 2026, month: 8 }, now: NOW, totals, history: summarizeSavingsHistory(wide, NOW), hasCalendar: false }));
    expect(reading).toContain('il mese migliore è stato dicembre 2025 (57%)');
  });
});

describe('describeFlowsWindow', () => {
  const months = flowsWindow();
  it('should say «Ultimi 12 mesi» behind a month and «Mese per mese» for the rest, with the bounds', () => {
    expect(describeFlowsWindow(months, true)).toBe('Ultimi 12 mesi · Set 2025 – Ago 2026');
    expect(describeFlowsWindow(months.slice(4), false)).toBe('Mese per mese · Gen–Ago 2026');
  });
});

/** No scheduled rows — the default for a period entirely in the past. */
const NO_SCHEDULED = { count: 0, total: 0 };

describe('describeScheduledHorizon', () => {
  it('should close on the end of the PERIOD, not on the last scheduled row', () => {
    expect(describeScheduledHorizon(AUGUST, NOW)).toBe('a fine mese');
    expect(describeScheduledHorizon({ kind: 'year', year: 2026 }, NOW)).toBe('a fine anno');
    // Another month, another year: named, so «fine mese» never means the wrong month.
    expect(describeScheduledHorizon({ kind: 'month', year: 2026, month: 10 }, NOW)).toBe('a fine ottobre');
    expect(describeScheduledHorizon({ kind: 'year', year: 2027 }, NOW)).toBe('a fine 2027');
  });

  it('should name the day of a custom range, which ends on no calendar unit', () => {
    expect(describeScheduledHorizon({ kind: 'custom', from: new Date(2026, 0, 1), to: new Date(2026, 2, 20) }, NOW)).toBe('al 20 marzo');
  });

  it('should agree the verb with the AMOUNT, not with the number of clauses (Analisi still reads it)', () => {
    const say = (scheduled: ScheduledSlice) => plain(scheduledSentence(scheduled, 'a fine mese'));
    // 406 € is plural however few clauses follow it.
    expect(say({ count: 2, expenses: 406, income: 0, throughMonth: 10 })).toBe(' Nel totale ci sono ancora 406 € di spese già in calendario da qui a fine mese.');
    // Only a lone «1 €» is singular — and «1 €» is the figure AS PRINTED, so 1,40 € counts.
    expect(say({ count: 1, expenses: 1, income: 0, throughMonth: 9 })).toBe(" Nel totale c'è ancora 1 € di spese già in calendario da qui a fine mese.");
    expect(say({ count: 1, expenses: 1.4, income: 0, throughMonth: 9 })).toBe(" Nel totale c'è ancora 1 € di spese già in calendario da qui a fine mese.");
    // One euro of spending BESIDE income is plural again: two amounts, one verb.
    expect(say({ count: 2, expenses: 1, income: 500, throughMonth: 9 })).toBe(' Nel totale ci sono ancora 1 € di spese e 500 € di entrate già in calendario da qui a fine mese.');
    // A slice with a count but no amounts (transfers only) is no sentence.
    expect(scheduledSentence({ count: 1, expenses: 0, income: 0, throughMonth: 9 }, 'a fine mese')).toBeNull();
  });

  it('should let the sentence stand without a horizon', () => {
    const noHorizon = scheduledSentence({ count: 1, expenses: 406, income: 0, throughMonth: 10 }, null);
    expect(plain(noHorizon)).toBe(' Nel totale ci sono ancora 406 € di spese già in calendario.');
  });
});

describe('describeMovements', () => {
  it('should count the rows by type, sum each type and name the largest', () => {
    const summary = { count: 47, expenseCount: 40, incomeCount: 5, transferCount: 2, expenseTotal: 3200, incomeTotal: 4500, transferTotal: 500, largest: { label: 'Stipendio', amount: 4200, type: 'income' as const }, scheduled: NO_SCHEDULED };
    expect(plain(describeMovements(summary))).toBe(
      '47 movimenti: 40 spese per 3.200 €, 5 entrate per 4.500 € e 2 trasferimenti per 500 €; la voce più grande è Stipendio (4.200 €).',
    );
  });

  it('should total a search on one note, which is what makes the reading an aggregate', () => {
    expect(
      plain(describeMovements({ count: 120, expenseCount: 120, incomeCount: 0, transferCount: 0, expenseTotal: 264, incomeTotal: 0, transferTotal: 0, largest: { label: 'caffè', amount: 4, type: 'variable' as const }, scheduled: NO_SCHEDULED })),
    ).toBe('120 movimenti: 120 spese per 264 €; la voce più grande è caffè (4 €).');
  });

  it('should keep the minus on an income total reversed to below zero', () => {
    expect(
      plain(describeMovements({ count: 1, expenseCount: 0, incomeCount: 1, transferCount: 0, expenseTotal: 0, incomeTotal: -200, transferTotal: 0, largest: { label: 'Storno', amount: 200, type: 'income' as const }, scheduled: NO_SCHEDULED })),
    ).toBe('1 movimento: 1 entrata per −200 €; la voce più grande è Storno (200 €).');
  });

  it('should drop an empty type and decline the singulars', () => {
    expect(plain(describeMovements({ count: 2, expenseCount: 1, incomeCount: 1, transferCount: 0, expenseTotal: 800, incomeTotal: 1500, transferTotal: 0, largest: { label: 'Casa', amount: 800, type: 'variable' as const }, scheduled: NO_SCHEDULED }))).toBe(
      '2 movimenti: 1 spesa per 800 € e 1 entrata per 1.500 €; la voce più grande è Casa (800 €).',
    );
    expect(plain(describeMovements({ count: 1, expenseCount: 0, incomeCount: 0, transferCount: 1, expenseTotal: 0, incomeTotal: 0, transferTotal: 300, largest: { label: 'Giroconto', amount: 300, type: 'transfer' as const }, scheduled: NO_SCHEDULED }))).toBe(
      '1 movimento: 1 trasferimento per 300 €; la voce più grande è Giroconto (300 €).',
    );
    expect(describeMovements({ count: 0, expenseCount: 0, incomeCount: 0, transferCount: 0, expenseTotal: 0, incomeTotal: 0, transferTotal: 0, largest: null, scheduled: NO_SCHEDULED })).toBeNull();
  });

  it('should name the scheduled rows — the clause that keeps the list honest against the tiles', () => {
    expect(
      plain(describeMovements({ count: 47, expenseCount: 40, incomeCount: 5, transferCount: 2, expenseTotal: 3200, incomeTotal: 4500, transferTotal: 500, largest: { label: 'Stipendio', amount: 4200, type: 'income' as const }, scheduled: { count: 2, total: 406 } })),
    ).toBe('47 movimenti, di cui 2 in calendario (406 €): 40 spese per 3.200 €, 5 entrate per 4.500 € e 2 trasferimenti per 500 €; la voce più grande è Stipendio (4.200 €).');
  });

  it('should say «meno di 1 €» for a total that rounds to zero, never «3 spese per 0 €»', () => {
    expect(
      plain(describeMovements({ count: 3, expenseCount: 3, incomeCount: 0, transferCount: 0, expenseTotal: 0.36, incomeTotal: 0, transferTotal: 0, largest: { label: 'caffè', amount: 0.12, type: 'variable' as const }, scheduled: NO_SCHEDULED })),
    ).toBe('3 movimenti: 3 spese per meno di 1 €; la voce più grande è caffè (0 €).');
    // An exact zero is a real figure (two incomes that net out), and stays one.
    expect(
      plain(describeMovements({ count: 2, expenseCount: 0, incomeCount: 2, transferCount: 0, expenseTotal: 0, incomeTotal: 0, transferTotal: 0, largest: { label: 'Storno', amount: 200, type: 'income' as const }, scheduled: NO_SCHEDULED })),
    ).toBe('2 movimenti: 2 entrate per 0 €; la voce più grande è Storno (200 €).');
  });

  it('should carry the negative sign on the segment, so the tile colours it', () => {
    const segments = describeMovements({ count: 1, expenseCount: 0, incomeCount: 1, transferCount: 0, expenseTotal: 0, incomeTotal: -200, transferTotal: 0, largest: { label: 'Storno', amount: 200, type: 'income' as const }, scheduled: NO_SCHEDULED })!;
    // Intl puts a no-break space before the €.
    expect(segments.find((s) => s.text.replace(/\u00a0/g, ' ') === '−200 €')).toMatchObject({ mono: true, sign: 'negative' });
    expect(segments.filter((s) => 'sign' in s && s.sign)).toHaveLength(1);
  });

  it('should size the aside as shown of total when the list is filtered', () => {
    expect(plain(describeMovementsCount(47, 47))).toBe('47 voci');
    expect(plain(describeMovementsCount(12, 47))).toBe('12 di 47 voci');
    expect(plain(describeMovementsCount(1, 1))).toBe('1 voce');
    expect(plain(describeMovementsCount(0, 0))).toBe('nessuna voce');
  });
});

/**
 * The closed rows' answers of Tracciamento (2026-10-16): what each row says in the landscape index
 * beside its eyebrow. The index sets a gap between the segments, so the expectations join them with
 * a space. Falsified on 2026-10-16, one at a time: «one measured month is no mean» went red with the
 * `measuredCount < 2` guard set to `< 1`; «a printed 100% never claims it all» went red with the
 * `share >= 100` branch removed; «Movimenti keeps its count» went red with the row answering the
 * first category.
 */
describe('describeTrackingClosedAnswers', () => {
  const answer = (narrative: Narrative | null | undefined) => (narrative ? narrative.map((s) => s.text).join(' ').replace(/ /g, ' ') : null);
  const row = (category: string, amount: number, percentage: number) => ({ category, categoryKey: category, amount, percentage });
  const ranking = (rows: ReturnType<typeof row>[]) => ({ rows, total: rows.reduce((sum, r) => sum + r.amount, 0), remainder: null });
  const EXPENSES = ranking([row('Casa', 1200, 40), row('Alimentari', 600, 20), row('Trasporti', 300, 10)]);
  const INCOME = ranking([row('Stipendio', 3000, 100)]);
  const input = (overrides: Partial<Parameters<typeof describeTrackingClosedAnswers>[0]> = {}) =>
    describeTrackingClosedAnswers({ expenseRanking: EXPENSES, incomeRanking: INCOME, ...overrides });

  it('should answer the categories with the first row and its share, as the row prints it', () => {
    const answers = input();
    expect(answer(answers[TRACKING_SECTION_IDS.spese])).toBe('Casa 40%');
    // The share is the ONE figure, in the numeric face; the name is prose (it may be cut, never the figure).
    expect(answers[TRACKING_SECTION_IDS.spese]).toEqual([{ text: 'Casa' }, { text: '40%', mono: true }]);
    expect(answer(input({ expenseRanking: ranking([row('Casa', 1200, 39.5), row('Svago', 300, 10)]) })[TRACKING_SECTION_IDS.spese])).toBe('Casa 40%');
  });

  it('should say «tutto in/da» without a figure when one category is the whole total', () => {
    expect(answer(input()[TRACKING_SECTION_IDS.entrate])).toBe('tutto da Stipendio');
    expect(answer(input({ expenseRanking: ranking([row('Casa', 1200, 100)]) })[TRACKING_SECTION_IDS.spese])).toBe('tutto in Casa');
  });

  it('should never claim it all on a share that prints as 100% beside other rows', () => {
    const almost = ranking([row('Casa', 9960, 99.6), row('Svago', 40, 0.4)]);
    expect(answer(input({ expenseRanking: almost })[TRACKING_SECTION_IDS.spese])).toBe('quasi tutto in Casa');
  });

  it('should keep the scope of an empty category row (null)', () => {
    expect(input({ expenseRanking: ranking([]), incomeRanking: ranking([]) })).toMatchObject({
      [TRACKING_SECTION_IDS.spese]: null,
      [TRACKING_SECTION_IDS.entrate]: null,
    });
  });

  it('should leave Movimenti its count (null): an inventory answers with how many rows it lists', () => {
    expect(input()[TRACKING_SECTION_IDS.movimenti]).toBeNull();
  });

  it('should fit 22 visible characters on round figures', () => {
    for (const narrative of Object.values(input())) {
      if (narrative) expect(answer(narrative)!.length).toBeLessThanOrEqual(22);
    }
  });
});
