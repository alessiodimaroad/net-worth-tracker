import { describe, it, expect } from 'vitest';

import {
  addDaysIso,
  buildRenewal,
  describeDebitCheckSubtitle,
  describeDebitCheckTitle,
  describeDebitRemoved,
  describeReminderReading,
  describeRenewed,
  periodContainsToday,
  describeRenewLabel,
  describeSeriesEndSubtitle,
  describeSeriesEndTitle,
  selectDebitChecks,
  selectSeriesEnds,
  seriesTerm,
} from '@/lib/utils/recurringReminders';
import { reminderWindow } from '@/lib/utils/expenseWindows';
import type { Expense } from '@/types/expenses';

/**
 * Figures are invented and round (WORKFLOW.md rule 7). Today = 2026-12-15, `fromIso` = 2026-12-01
 * (the real DEBIT_CHECK_FROM never enters the tests). Dates sit at noon, like every fixture.
 */
const TODAY = '2026-12-15';
const FROM = '2026-12-01';

function day(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

let seq = 0;
function row(over: Partial<Expense> & { iso: string }): Expense {
  const { iso, ...rest } = over;
  seq += 1;
  return {
    id: `e${seq}`,
    userId: 'u1',
    type: 'variable',
    categoryId: 'c1',
    categoryName: 'Abbonamenti',
    amount: -10,
    currency: 'EUR',
    date: day(iso),
    createdAt: day('2026-03-01'),
    updatedAt: day('2026-03-01'),
    ...rest,
  } as Expense;
}

const rec = (iso: string, parent: string, over: Partial<Expense> = {}) =>
  row({ iso, isRecurring: true, recurringParentId: parent, recurringFrequency: 'monthly', ...over });

describe('selectDebitChecks (§ 10.1)', () => {
  const netflix = rec('2026-12-15', 'nf', { notes: 'Netflix', amount: -6.99 });
  const spotify = rec('2026-12-13', 'sp', { notes: 'Spotify', amount: -11.99 });
  const klarna = row({
    iso: '2026-12-12', isInstallment: true, installmentParentId: 'kl', installmentNumber: 2, installmentTotal: 3,
    notes: 'Divano (Installment 2/3)', amount: -50,
  });
  const notAsking = [
    rec('2026-12-20', 'in', { notes: 'Internet', amount: -29.9 }), // after today
    rec('2026-12-10', 'pa', { notes: 'Palestra', debitCheck: 'arrived' }), // answered
    rec('2026-12-05', 'mu', { type: 'debt', debitCheckOff: true }), // series switched off
    row({ iso: '2026-12-01', notes: 'Luce' }), // not a series
    rec('2026-11-15', 'nf', { notes: 'Netflix' }), // before fromIso
    rec('2026-12-01', 'ab', { createdAt: day('2026-12-14') }), // written after its own day
    row({ iso: '2026-12-10', isInstallment: true, installmentParentId: 'rb', type: 'income', amount: 100 }), // income
    row({ iso: '2026-12-15', amount: -1, feeOfTransferId: 'x' }), // a fee row has no series field
  ];

  it('asks for the debits of a series that are due, newest first', () => {
    const got = selectDebitChecks([klarna, ...notAsking, spotify, netflix], TODAY, FROM);
    expect(got.map((r) => r.notes)).toEqual(['Netflix', 'Spotify', 'Divano (Installment 2/3)']);
  });

  it('breaks a tie on the day by the larger amount, then the id', () => {
    const a = rec('2026-12-13', 'a', { id: 'b', amount: -5 });
    const b = rec('2026-12-13', 'b', { id: 'a', amount: -5 });
    const c = rec('2026-12-13', 'c', { id: 'z', amount: -20 });
    expect(selectDebitChecks([a, b, c], TODAY, FROM).map((r) => r.id)).toEqual(['z', 'a', 'b']);
  });

  it('words an instalment as a rata and a recurrence as an addebito', () => {
    expect(describeDebitCheckTitle(klarna)).toBe('È arrivata la rata di Divano?');
    expect(describeDebitCheckSubtitle(klarna, TODAY)).toBe('rata 2 di 3 · previsto il 12 dic');
    expect(describeDebitCheckTitle(netflix)).toBe("È arrivato l'addebito di Netflix?");
  });

  it('says today, yesterday, a day, and a day with its year', () => {
    expect(describeDebitCheckSubtitle(netflix, TODAY, { accountName: 'Conto Fineco' })).toBe('previsto oggi, 15 dic · Conto Fineco');
    expect(describeDebitCheckSubtitle(netflix, TODAY, { accountName: 'Conto Fineco', compact: true })).toBe('previsto oggi, 15 dic');
    expect(describeDebitCheckSubtitle(rec('2026-12-14', 'x'), TODAY)).toBe('previsto ieri, 14 dic');
    expect(describeDebitCheckSubtitle(spotify, TODAY)).toBe('previsto il 13 dic');
    expect(describeDebitCheckSubtitle(rec('2025-12-13', 'x'), TODAY)).toBe('previsto il 13 dic 2025');
  });

  it('falls back to the category when an instalment has no note', () => {
    const bare = row({ iso: '2026-12-10', isInstallment: true, installmentParentId: 'k', notes: ' (Installment 1/3)' });
    expect(describeDebitCheckTitle(bare)).toBe('È arrivata la rata di Abbonamenti?');
  });
});

describe('selectSeriesEnds (§ 10.2)', () => {
  /** Palestra: 12 monthly rows, 10/02/2026 → 10/01/2027, 39 euro. */
  const palestra = (over: Partial<Expense> = {}) => {
    const rows: Expense[] = [];
    for (let i = 0; i < 12; i++) {
      const month = 2 + i;
      const year = 2026 + Math.floor((month - 1) / 12);
      const m = ((month - 1) % 12) + 1;
      rows.push(rec(`${year}-${String(m).padStart(2, '0')}-10`, 'pal', { notes: 'Palestra', amount: -39, recurringDay: 10, ...over }));
    }
    return rows;
  };
  const first = new Map([['pal', '2026-02-10']]);

  it('asks from the penultimate payment to the last one', () => {
    const rows = palestra();
    for (const [today, asks] of [['2026-12-09', false], ['2026-12-10', true], ['2026-12-15', true], ['2027-01-10', true], ['2027-01-11', false]] as const) {
      expect(selectSeriesEnds(rows, today, first).length, today).toBe(asks ? 1 : 0);
    }
  });

  it('reads the term as the distance from the first row to the last', () => {
    const [end] = selectSeriesEnds(palestra(), TODAY, first);
    expect(end.term).toBe(12);
    expect(describeSeriesEndTitle(end, TODAY)).toBe('Palestra finisce a gennaio: la rinnovi?');
    expect(describeSeriesEndSubtitle(end)).toBe('ultimo addebito il 10 gennaio · 12 mesi, da febbraio 2026');
    expect(describeSeriesEndSubtitle(end, { compact: true })).toBe('ultimo addebito il 10 gennaio');
    expect(describeRenewLabel(end)).toBe('Rinnova per 12 mesi');
  });

  it('keeps 12 when a middle row was eliminated: distance, not count', () => {
    const rows = palestra().filter((r) => dayOfIso(r) !== '2026-06-10');
    expect(selectSeriesEnds(rows, TODAY, first)[0].term).toBe(12);
  });

  it('has no term until the first row is known, without recurringTerm', () => {
    const [end] = selectSeriesEnds(palestra(), TODAY);
    expect(end.term).toBeNull();
    expect(describeRenewLabel(end)).toBeNull();
    expect(describeSeriesEndSubtitle(end)).toBe('ultimo addebito il 10 gennaio');
  });

  it('uses recurringTerm over the distance: a renewal does not double it', () => {
    // Palestra renewed once: 10/02/2026 → 10/01/2028, the renewed rows carry recurringTerm 12.
    const rows = [...palestra(), ...renewedRows('2027-02', 12)];
    const [end] = selectSeriesEnds(rows, '2027-12-10', first);
    expect(end.endIso).toBe('2028-01-10');
    expect(end.term).toBe(12); // the distance would say 24
    expect(describeRenewLabel(end)).toBe('Rinnova per 12 mesi');
  });

  it('stops asking after «Lascia finire»', () => {
    const rows = palestra();
    rows[rows.length - 1] = { ...rows[rows.length - 1], seriesEndConfirmedOn: TODAY };
    expect(selectSeriesEnds(rows, TODAY, first)).toEqual([]);
  });

  it('asks a yearly series 30 days before its last row, not from the year before', () => {
    const rows = ['2024', '2025', '2026', '2027'].map((y) =>
      rec(`${y}-01-20`, 'ass', { notes: 'Assicurazione', recurringFrequency: 'yearly', amount: -200 }),
    );
    expect(selectSeriesEnds(rows, '2026-12-20').length).toBe(0);
    const [end] = selectSeriesEnds(rows, '2026-12-21', new Map([['ass', '2024-01-20']]));
    expect(end.startIso).toBe('2026-12-21');
    expect(end.term).toBe(4);
    expect(describeRenewLabel(end)).toBe('Rinnova per 4 anni');
    expect(describeSeriesEndTitle(end, '2026-12-21')).toBe('Assicurazione finisce a gennaio: la rinnovi?');
  });

  it('asks a one-row monthly series 30 days before it', () => {
    const rows = [rec('2027-01-10', 'one')];
    expect(selectSeriesEnds(rows, '2026-12-10').length).toBe(0);
    expect(selectSeriesEnds(rows, '2026-12-11').length).toBe(1);
  });

  it('does not ask while a later row exists: the last is the one that counts', () => {
    const rows = [
      rec('2027-01-20', 'y', { recurringFrequency: 'yearly' }),
      rec('2028-02-20', 'y', { recurringFrequency: 'yearly' }),
    ];
    expect(selectSeriesEnds(rows, '2026-12-25')).toEqual([]);
  });

  it('puts the year in the title when it is neither this year nor next January', () => {
    const [end] = selectSeriesEnds([rec('2028-03-10', 'far', { notes: 'Corso' })], '2028-03-01');
    expect(describeSeriesEndTitle(end, '2026-12-15')).toBe('Corso finisce a marzo 2028: la rinnovi?');
  });

  function dayOfIso(r: Expense): string {
    return r.date.toISOString().slice(0, 10);
  }
  function renewedRows(fromMonth: string, count: number): Expense[] {
    const out: Expense[] = [];
    const [y0, m0] = fromMonth.split('-').map(Number);
    for (let i = 0; i < count; i++) {
      const idx = y0 * 12 + (m0 - 1) + i;
      const y = Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      out.push(rec(`${y}-${String(m).padStart(2, '0')}-10`, 'pal', { notes: 'Palestra', amount: -39, recurringDay: 10, recurringTerm: 12 }));
    }
    return out;
  }
});

describe('seriesTerm', () => {
  it('counts months and years from first to last', () => {
    expect(seriesTerm('2026-02-10', '2027-01-10', 'monthly')).toBe(12);
    expect(seriesTerm('2026-02-10', '2028-01-10', 'monthly')).toBe(24);
    expect(seriesTerm('2024-01-20', '2027-01-20', 'yearly')).toBe(4);
  });
});

describe('buildRenewal (§ 10.3)', () => {
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const palestraLast = rec('2027-01-10', 'pal', { notes: 'Palestra', amount: -39, recurringDay: 10, linkedCashAssetId: 'a1', recurringTerm: 12 });

  it('extends a monthly series by 12 months from the month after, same day, same series', () => {
    const { count, rows } = buildRenewal(palestraLast, 12);
    expect(count).toBe(12);
    expect(rows.map((r) => ymd(r.date))).toEqual([
      '2027-02-10', '2027-03-10', '2027-04-10', '2027-05-10', '2027-06-10', '2027-07-10',
      '2027-08-10', '2027-09-10', '2027-10-10', '2027-11-10', '2027-12-10', '2028-01-10',
    ]);
    for (const r of rows) {
      expect(r.fields.amount).toBe(-39);
      expect(r.fields.recurringParentId).toBe('pal');
      expect(r.fields.linkedCashAssetId).toBe('a1');
      expect(r.recurringTerm).toBe(12);
    }
  });

  it('clamps day 31 to short months', () => {
    const last = rec('2027-03-31', 'x', { recurringDay: 31 });
    expect(buildRenewal(last, 3).rows.map((r) => ymd(r.date))).toEqual(['2027-04-30', '2027-05-31', '2027-06-30']);
  });

  it('extends a yearly series by years', () => {
    const last = rec('2027-01-20', 'ass', { recurringFrequency: 'yearly', recurringDay: 20 });
    expect(buildRenewal(last, 4).rows.map((r) => ymd(r.date))).toEqual(['2028-01-20', '2029-01-20', '2030-01-20', '2031-01-20']);
  });

  it('copies the last row, an increase included, and none of its answers', () => {
    const last = rec('2027-01-10', 'pal', {
      amount: -45, recurringDay: 10, debitCheck: 'arrived', debitCheckOn: '2027-01-10', seriesEndConfirmedOn: '2027-01-10',
      debitCheckOff: true, excludeFromBudget: true, balancePending: true, costCenterId: 'cc', personalMemberId: 'm1',
      externalPortfolioId: 'gift', externalInstrumentId: 'fund',
    });
    const { rows } = buildRenewal(last, 1);
    expect(rows[0].fields).toMatchObject({ amount: -45, debitCheckOff: true, excludeFromBudget: true, costCenterId: 'cc', personalMemberId: 'm1', externalPortfolioId: 'gift', externalInstrumentId: 'fund' });
    expect(Object.keys(rows[0].fields)).not.toContain('debitCheck');
    expect(Object.keys(rows[0].fields)).not.toContain('balancePending');
    expect(Object.keys(rows[0].fields)).not.toContain('seriesEndConfirmedOn');
  });

  it('stops at the cap of the cadence', () => {
    expect(buildRenewal(palestraLast, 1000).count).toBe(360);
    expect(buildRenewal(rec('2027-01-20', 'y', { recurringFrequency: 'yearly' }), 1000).count).toBe(40);
  });
});

describe('describeReminderReading (§ 5.8)', () => {
  const check = (iso: string) => rec(iso, `p${iso}`);
  const end = (iso: string) => selectSeriesEnds([rec(iso, `e${iso}`)], addDaysIso(iso, -1))[0];

  it('reads the debits', () => {
    expect(describeReminderReading([check('2026-12-15')], [], TODAY)).toBe("L'addebito previsto di oggi è passato: controlla che sia arrivato.");
    expect(describeReminderReading([check('2026-12-14')], [], TODAY)).toBe("L'addebito previsto è passato: controlla che sia arrivato.");
    expect(describeReminderReading([check('2026-12-14'), check('2026-12-15')], [], TODAY)).toBe('Due addebiti previsti sono passati: controlla che siano arrivati.');
    const eleven = Array.from({ length: 11 }, (_, i) => check(`2026-12-${String(i + 1).padStart(2, '0')}`));
    expect(describeReminderReading(eleven, [], TODAY)).toBe('11 addebiti previsti sono passati: controlla che siano arrivati.');
  });

  it('reads the ends, next month or this one, and joins the sentences', () => {
    expect(describeReminderReading([], [end('2027-01-10')], TODAY)).toBe('Una ricorrenza finisce il mese prossimo.');
    expect(describeReminderReading([], [end('2027-01-10'), end('2027-01-20')], TODAY)).toBe('Due ricorrenze finiscono entro il mese prossimo.');
    expect(describeReminderReading([], [end('2026-12-28')], TODAY)).toBe('Una ricorrenza finisce questo mese.');
    expect(describeReminderReading([check('2026-12-15')], [end('2027-01-10')], TODAY)).toBe(
      "L'addebito previsto di oggi è passato: controlla che sia arrivato. Una ricorrenza finisce il mese prossimo.",
    );
  });
});

describe('reminderWindow (§ 5.6)', () => {
  const now = new Date('2026-12-15T12:00:00');
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  it('reaches 12 months back and 13 months ahead', () => {
    const w = reminderWindow(now, '2020-01-01');
    expect(ymd(w.from)).toBe('2025-12-01');
    expect(ymd(w.to)).toBe('2028-01-31');
  });

  it('starts at the release day when that is later than the lookback', () => {
    expect(ymd(reminderWindow(now, '2026-12-10').from)).toBe('2026-12-10');
  });
});

describe('addDaysIso', () => {
  it('crosses months and years', () => {
    expect(addDaysIso('2027-01-10', -30)).toBe('2026-12-11');
    expect(addDaysIso('2027-01-20', -30)).toBe('2026-12-21');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('the messages after an answer (§ 5.4, § 5.5)', () => {
  const now = day('2026-12-15');
  const netflix = rec('2026-12-15', 'nf', { notes: 'Netflix', amount: -6.99 });

  it('«Non è arrivato» names the row, its day and, with a ceiling, how much more can be spent (6,99 € → 7 €)', () => {
    expect(describeDebitRemoved(netflix, now, 6.99)).toBe('Netflix del 15 dicembre rimossa: puoi spendere 7 € in più.');
  });

  it('without a ceiling, or for a row out of the budget, only the removal', () => {
    expect(describeDebitRemoved(netflix, now, null)).toBe('Netflix del 15 dicembre rimossa.');
    expect(describeDebitRemoved(netflix, now, 0.2)).toBe('Netflix del 15 dicembre rimossa.');
  });

  it('puts the year when the row is not of this year', () => {
    const old = rec('2025-12-13', 'sp', { notes: 'Spotify', amount: -11.99 });
    expect(describeDebitRemoved(old, now, null)).toBe('Spotify del 13 dicembre 2025 rimossa.');
  });

  it('«Rinnova» says how many rows and from which month to which (12 rows: Feb 2027 → Jan 2028)', () => {
    expect(describeRenewed('Palestra', 12, day('2027-02-10'), day('2028-01-10'))).toBe(
      'Palestra rinnovata: 12 addebiti da febbraio 2027 a gennaio 2028.',
    );
    expect(describeRenewed('Assicurazione', 1, day('2028-01-20'), day('2028-01-20'))).toBe(
      'Assicurazione rinnovata: 1 addebito da gennaio 2028 a gennaio 2028.',
    );
  });
});

describe('periodContainsToday (D-PR12)', () => {
  const now = day('2026-12-15');
  it('is true for the running month, the year so far and the year, false for another month', () => {
    expect(periodContainsToday({ kind: 'month', year: 2026, month: 12 }, now)).toBe(true);
    expect(periodContainsToday({ kind: 'ytd', year: 2026, throughMonth: 12 }, now)).toBe(true);
    expect(periodContainsToday({ kind: 'year', year: 2026 }, now)).toBe(true);
    expect(periodContainsToday({ kind: 'month', year: 2026, month: 11 }, now)).toBe(false);
    expect(periodContainsToday({ kind: 'year', year: 2025 }, now)).toBe(false);
  });
  it('a custom range counts when it reaches today', () => {
    expect(periodContainsToday({ kind: 'custom', from: day('2026-12-01'), to: day('2026-12-15') }, now)).toBe(true);
    expect(periodContainsToday({ kind: 'custom', from: day('2026-11-01'), to: day('2026-11-30') }, now)).toBe(false);
  });
});
