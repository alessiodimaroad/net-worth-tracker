import { describe, it, expect } from 'vitest';
import type { Expense } from '@/types/expenses';
import type { CostCenter } from '@/types/costCenters';
import {
  buildCenterMonthStack,
  listCostCenters,
  resolveYearCalendar,
  summarizeCenter,
} from '@/lib/utils/costCenterSummary';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

// 22 August 2026, 10:00 in Italy: day 22 of 31, day 234 of 365.
const NOW = new Date('2026-08-22T10:00:00+02:00');

function expense(partial: Partial<Expense> & { date: Date; amount: number }): Expense {
  return {
    id: Math.random().toString(36).slice(2),
    userId: 'u1',
    type: 'variable',
    categoryId: 'c1',
    categoryName: 'Carburante',
    currency: 'EUR',
    createdAt: partial.date,
    updatedAt: partial.date,
    ...partial,
  };
}

// Built the way the dialog builds one: local midnight, no time component.
const day = (iso: string) => new Date(`${iso}T00:00:00`);

function center(partial: Partial<CostCenter> = {}): CostCenter {
  return {
    id: 'auto',
    userId: 'u1',
    name: 'Automobile',
    createdAt: day('2023-03-12'),
    updatedAt: day('2023-03-12'),
    ...partial,
  };
}

const AUTO_ROWS: Expense[] = [
  expense({ date: day('2023-03-14'), amount: -100 }),
  expense({ date: day('2025-12-10'), amount: -380 }),
  expense({ date: day('2026-02-03'), amount: -620, categoryName: 'Assicurazione', categoryId: 'c2', isRecurring: true }),
  expense({ date: day('2026-08-05'), amount: -140 }),
  expense({ date: day('2026-08-18'), amount: -70 }),
  // Dated after today: an instalment already in the calendar.
  expense({ date: day('2026-08-28'), amount: -50, isInstallment: true }),
];

// ─── The year window ──────────────────────────────────────────────────────────

describe('resolveYearCalendar', () => {
  it('reads day 234 of 365 on 22 August 2026 with 131 days left', () => {
    expect(resolveYearCalendar(NOW)).toEqual({ dayOfYear: 234, daysInYear: 365, daysLeft: 131 });
  });

  it('counts the day from the Italian calendar fields, not from elapsed hours', () => {
    expect(resolveYearCalendar(new Date('2026-01-10T10:00:00+01:00')).dayOfYear).toBe(10);
  });

  it('counts 366 days in a leap year', () => {
    expect(resolveYearCalendar(new Date('2028-03-01T10:00:00+01:00')).daysInYear).toBe(366);
  });
});

// ─── One center ───────────────────────────────────────────────────────────────

describe('summarizeCenter', () => {
  it('reads an empty center as never used: no total, nothing in the calendar, dormant', () => {
    const s = summarizeCenter(center(), [], NOW);
    expect(s.total).toBe(0);
    expect(s.count).toBe(0);
    expect(s.firstDate).toBeNull();
    expect(s.lastDate).toBeNull();
    expect(s.idleDays).toBeNull();
    expect(s.lifecycle).toBe('dormant');
    expect(s.yearScheduled).toBe(0);
    expect(s.monthScheduled).toBe(0);
    expect(s.budget).toBeNull();
    expect(s.averageMonthly).toBe(0);
  });

  it('totals what is booked up to today and keeps the rows dated after today apart', () => {
    const s = summarizeCenter(center(), AUTO_ROWS, NOW);
    expect(s.total).toBe(1310);
    expect(s.count).toBe(5);
    expect(s.scheduled).toEqual({ total: 50, count: 1 });
  });

  it('measures the monthly average over the calendar months since the first expense', () => {
    const s = summarizeCenter(center(), AUTO_ROWS, NOW);
    // March 2023 → August 2026 inclusive = 42 months.
    expect(s.monthsSpan).toBe(42);
    expect(s.averageMonthly).toBeCloseTo(1310 / 42, 6);
    expect(s.monthsWithSpending).toBe(4);
  });

  it('splits this year and last year on the Italian calendar', () => {
    const s = summarizeCenter(center(), AUTO_ROWS, NOW);
    expect(s.ytd).toBe(830);
    expect(s.ytdPct).toBeCloseTo((830 / 1310) * 100, 6);
    expect(s.lastYear).toBe(380);
  });

  it('reads a window end as what is booked plus what is in the calendar — no pace', () => {
    const s = summarizeCenter(center(), AUTO_ROWS, NOW);
    expect(s.ytd).toBe(830);
    expect(s.yearScheduled).toBe(50);
    expect(s.monthSpentToDate).toBe(210);
    expect(s.monthScheduled).toBe(50);
  });

  it('never counts a recurring series twice: its future rows ARE the calendar', () => {
    // 50 € of insurance on the 1st of every month of 2026, materialised as twelve real rows.
    const insurance = Array.from({ length: 12 }, (_, i) =>
      expense({ date: day(`2026-${String(i + 1).padStart(2, '0')}-01`), amount: -50, isRecurring: true, recurringParentId: 'series' }),
    );
    const s = summarizeCenter(center(), insurance, NOW);
    // Eight booked (January → August), four to come: the year ends at 600, the series' own sum.
    // The pace the module used until 2026-09-18 read (400 / 234) × 365 + 200 = 824.
    expect(s.ytd).toBe(400);
    expect(s.yearScheduled).toBe(200);
    expect(s.ytd + s.yearScheduled).toBe(600);
  });

  it('keeps a row scheduled NEXT year out of this year\'s calendar', () => {
    const s = summarizeCenter(center(), [...AUTO_ROWS, expense({ date: day('2027-01-15'), amount: -900 })], NOW);
    expect(s.yearScheduled).toBe(50);
    expect(s.scheduled).toEqual({ total: 950, count: 2 });
  });

  it('measures dormancy on what is booked, whatever the calendar holds', () => {
    const dormant = summarizeCenter(center(), [expense({ date: day('2026-04-24'), amount: -100 })], NOW);
    expect(dormant.lifecycle).toBe('dormant');
    expect(dormant.idleDays).toBe(120);
  });

  it('names an archived center\'s lifecycle and still totals it', () => {
    const s = summarizeCenter(center({ archivedAt: day('2025-01-10') }), AUTO_ROWS, NOW);
    expect(s.lifecycle).toBe('archived');
    expect(s.total).toBe(1310);
  });

  it('reads a monthly ceiling on the running month with today on the track', () => {
    const s = summarizeCenter(center({ budgetAmount: 250, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW);
    expect(s.budget).not.toBeNull();
    const b = s.budget!;
    expect(b.period).toBe('monthly');
    expect(b.amount).toBe(250);
    // Scheduled rows count as used («impegnato»), like the Budget page's ceiling.
    expect(b.spent).toBe(260);
    expect(b.spentToDate).toBe(210);
    // Risk vs fact: 210 booked holds under 250; it is the instalment on the 28th that crosses it.
    expect(b.exceeded).toBe(false);
    expect(b.atRisk).toBe(true);
    expect(b.overBy).toBe(10);
    expect(b.calendarPct).toBeCloseTo((22 / 31) * 100, 6);
    expect(b.usedPct).toBeCloseTo(104, 6);
    // The crossing is on the instalment's day, after today: a «supererai» for the verdict.
    expect(b.crossedOn).toBe(28);
    expect(b.status).toBe('over');
  });

  it('reads a monthly ceiling as a FACT once what is booked is past it', () => {
    const b = summarizeCenter(center({ budgetAmount: 200, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW).budget!;
    expect(b.exceeded).toBe(true);
    expect(b.atRisk).toBe(false);
    // 140 on the 5th holds, 70 on the 18th crosses 200.
    expect(b.crossedOn).toBe(18);
    expect(b.overBy).toBe(60);
  });

  it('reads an annual ceiling year-to-date, with today on the year', () => {
    const s = summarizeCenter(center({ budgetAmount: 2500, budgetPeriod: 'annual' }), AUTO_ROWS, NOW);
    const b = s.budget!;
    expect(b.period).toBe('annual');
    expect(b.spent).toBe(880);
    expect(b.calendarPct).toBeCloseTo((234 / 365) * 100, 6);
    expect(b.exceeded).toBe(false);
    expect(b.remaining).toBe(1620);
    expect(b.crossedOn).toBeNull();
    expect(b.status).toBe('ok');
    expect(b.atRisk).toBe(false);
  });

  it('flags an annual ceiling at risk only when the CALENDAR carries it past, never a pace', () => {
    // 830 booked + 50 scheduled = 880. The old pace read ~1345 and cried risk on a 1000 ceiling.
    expect(summarizeCenter(center({ budgetAmount: 1000, budgetPeriod: 'annual' }), AUTO_ROWS, NOW).budget!.atRisk).toBe(false);
    const byCalendar = summarizeCenter(center({ budgetAmount: 850, budgetPeriod: 'annual' }), AUTO_ROWS, NOW).budget!;
    expect(byCalendar.exceeded).toBe(false);
    expect(byCalendar.atRisk).toBe(true);
    expect(byCalendar.overBy).toBe(30);
    const fact = summarizeCenter(center({ budgetAmount: 800, budgetPeriod: 'annual' }), AUTO_ROWS, NOW).budget!;
    expect(fact.exceeded).toBe(true);
    expect(fact.atRisk).toBe(false);
  });

  it('splits fixed and one-off spending over the booked rows', () => {
    const s = summarizeCenter(center(), AUTO_ROWS, NOW);
    expect(s.recurring.recurring).toBe(620);
    expect(s.recurring.oneOff).toBe(690);
  });
});

// ─── The list ─────────────────────────────────────────────────────────────────

describe('listCostCenters', () => {
  const income = (iso: string, amount: number) => expense({ date: day(iso), amount, type: 'income', categoryName: 'Rimborsi' });
  const rows = [
    { center: center({ id: 'bici', name: 'Bici' }), expenses: [expense({ date: day('2026-04-24'), amount: -300 })], income: [income('2026-05-02', 40)] },
    // 100 € booked, 60 € dated after today: only the first has come in.
    { center: center({ id: 'auto', name: 'Automobile' }), expenses: AUTO_ROWS, income: [income('2026-08-20', 100), income('2026-09-01', 60)] },
    { center: center({ id: 'trasloco', name: 'Trasloco', archivedAt: day('2025-01-10') }), expenses: [expense({ date: day('2024-05-01'), amount: -1800 })], income: [] },
    { center: center({ id: 'vuoto', name: 'Vuoto' }), expenses: [], income: [] },
    { center: center({ id: 'affitto', name: 'Affitto' }), expenses: [], income: [income('2026-08-01', 700)] },
  ];

  it('lists the active centers by cost, then by name, and the archived ones apart', () => {
    const list = listCostCenters(rows, NOW);
    expect(list.active.map((r) => r.summary.center.id)).toEqual(['auto', 'bici', 'affitto', 'vuoto']);
    expect(list.archived.map((r) => r.summary.center.id)).toEqual(['trasloco']);
  });

  it('gives each center its own spending and income, booked up to today', () => {
    const [auto, bici, affitto, vuoto] = listCostCenters(rows, NOW).active;
    expect([auto.summary.total, auto.income]).toEqual([1310, 100]);
    expect([bici.summary.total, bici.income]).toEqual([300, 40]);
    expect([affitto.summary.total, affitto.income]).toEqual([0, 700]);
    expect([vuoto.summary.total, vuoto.income]).toEqual([0, 0]);
  });

  it('counts the movements of both kinds and dates the last one, whichever it is', () => {
    const [auto, bici, affitto, vuoto] = listCostCenters(rows, NOW).active;
    expect([auto.movements, auto.lastMovement]).toEqual([6, day('2026-08-20')]);
    expect([bici.movements, bici.lastMovement]).toEqual([2, day('2026-05-02')]);
    expect([affitto.movements, affitto.lastMovement]).toEqual([1, day('2026-08-01')]);
    expect([vuoto.movements, vuoto.lastMovement]).toEqual([0, null]);
  });
});

// ─── The bars ─────────────────────────────────────────────────────────────────

describe('buildCenterMonthStack', () => {
  it('builds twelve gap-free months ending on the running one, stacked by center', () => {
    const summaries = [
      summarizeCenter(center({ id: 'casa', name: 'Casa al mare' }), [expense({ date: day('2026-06-10'), amount: -2000 })], NOW),
      summarizeCenter(center({ id: 'auto', name: 'Automobile', color: 'chart-1' }), AUTO_ROWS, NOW),
      summarizeCenter(center({ id: 'vuoto', name: 'Vuoto' }), [], NOW),
    ];
    const stack = buildCenterMonthStack(summaries, NOW, 12);
    expect(stack.months).toHaveLength(12);
    expect(stack.months[0].key).toBe('2025-09');
    expect(stack.months[11].key).toBe('2026-08');
    expect(stack.months[11].ongoing).toBe(true);
    expect(stack.months[10].ongoing).toBe(false);
    expect(stack.months[3].byCenter).toEqual({ auto: 380, casa: 0 });
    // The running month counts only what is booked: the instalment on the 28th is not spent.
    expect(stack.months[11].byCenter).toEqual({ auto: 210, casa: 0 });
    expect(stack.months[11].total).toBe(210);
    expect(stack.months[9].total).toBe(2000);
    // A center without spending in the window is not a series.
    expect(stack.centers.map((c) => c.id)).toEqual(['casa', 'auto']);
    expect(stack.centers[1].color).toBe('chart-1');
    expect(stack.months[0].label).toBe('Set');
  });
});
