/** Accantonamenti (lib/utils/provisions.ts, provisionBudget.ts, provisionNarrative.ts; D-CF43). Invented figures, by hand. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));

import type { Expense } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import {
  applyProvisions,
  availableFor,
  cashAmountOf,
  setAsideFlow,
  checkAccrualChange,
  checkUses,
  summarizeProvisions,
  toCashRows,
  totalSetAside,
} from '@/lib/utils/provisions';
import { findAvoidedOverruns } from '@/lib/utils/provisionBudget';
import {
  describeAppliedProvisions,
  describeAvoidedOverrun,
  describeCoveredRow,
  describeLeftoverChoice,
  describeProvisionRefusal,
  describeProvisionRow,
  displayAmountOf,
} from '@/lib/utils/provisionNarrative';
import { describeMonthSplit } from '@/lib/utils/salesNarrative';
import { balanceEffectsOf, editBalanceEffects } from '@/lib/utils/cashSettlement';
import { aggregatedRowsOf, buildMonthTotals } from '@/lib/utils/expenseTotals';
import { getCashFlowsFromExpenses } from '@/lib/services/performanceService';
import { buildMonthlyGrowthDrivers } from '@/lib/utils/growthDrivers';
import { summarizeLaborMetrics } from '@/lib/utils/storicoSummary';

/** The formatter puts a no-break space before the sign. */
const plainSpaces = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ');
const on = (iso: string) => new Date(`${iso}T12:00:00+01:00`);
const NOW = on('2027-04-10');
let seq = 0;
const row = (over: Partial<Expense>): Expense =>
  ({
    id: `r${++seq}`, userId: 'u', type: 'variable', categoryId: 'auto', categoryName: 'Auto', amount: -10, currency: 'EUR',
    date: on('2027-03-10'), createdAt: NOW, updatedAt: NOW, ...over,
  }) as Expense;

const accrual = (over: Partial<Expense> = {}) => row({ id: 'acc', amount: -400, date: on('2026-12-10'), provision: 'accrual', provisionDue: '2027-03', notes: 'Polizza', ...over });
const use = (paid: number, taken: number, over: Partial<Expense> = {}) =>
  row({ id: 'use', amount: -(paid - taken) || 0, cashAmount: -paid, provision: 'use', provisionUses: [{ expenseId: 'acc', amount: taken }], linkedCashAssetId: 'conto', ...over });

const pick = (rows: Expense[]) => availableFor(summarizeProvisions(rows, NOW), 'auto', on('2027-03-10'));

describe('applyProvisions — the three cases', () => {
  it.each([
    [400, 0, []],
    [500, 100, []],
    [300, 0, [100]],
  ])('an expense of %i € over 400 € counts %i €', (paid, counted, left) => {
    const applied = applyProvisions(paid, pick([accrual()]));
    expect(applied.counted).toBe(counted);
    expect(applied.leftovers.map((item) => item.amount)).toEqual(left);
  });

  it('takes from two accruals in order and leaves alone the one it does not need', () => {
    const rows = [accrual({ id: 'a', amount: -200 }), accrual({ id: 'b', amount: -150, date: on('2027-01-05') })];
    expect(applyProvisions(300, pick(rows)).uses).toEqual([{ expenseId: 'a', amount: 200 }, { expenseId: 'b', amount: 100 }]);
    const small = applyProvisions(200, pick(rows));
    expect(small.uses).toEqual([{ expenseId: 'a', amount: 200 }]);
    expect(small.leftovers).toEqual([]);
  });

  it('works in cents', () => {
    expect(applyProvisions(0.3, pick([accrual({ amount: -0.1 })])).counted).toBe(0.2);
  });
});

describe('what is left', () => {
  it('is computed from the uses, twice over one accrual, and reopens when a use goes', () => {
    const rows = [accrual(), use(150, 150, { id: 'u1' }), use(100, 100, { id: 'u2' })];
    expect(summarizeProvisions(rows, NOW)[0]).toMatchObject({ accrued: 400, used: 250, left: 150, overdue: true });
    expect(totalSetAside(summarizeProvisions([rows[0], rows[1]], NOW))).toBe(250);
  });

  it('offers only the same category, not a month before it was set aside, and gives an edited row its own part back', () => {
    const rows = [accrual(), use(300, 300)];
    const items = summarizeProvisions(rows, NOW);
    expect(availableFor(items, 'casa', on('2027-03-10'))).toEqual([]);
    expect(availableFor(items, 'auto', on('2026-11-30'))).toEqual([]);
    expect(availableFor(items, 'auto', on('2026-12-01'))[0].available).toBe(100);
    expect(availableFor(items, 'auto', on('2027-03-10'), { id: 'use' })[0].available).toBe(400);
  });

  it('is not overdue in the month it is expected in, nor once it is used up', () => {
    expect(summarizeProvisions([accrual()], on('2027-03-31'))[0].overdue).toBe(false);
    expect(summarizeProvisions([accrual(), use(400, 400)], NOW)[0].overdue).toBe(false);
  });

  it('over the whole life, what counted is the money out plus what is still set aside', () => {
    const rows = [accrual(), use(300, 300)];
    const counted = -rows.reduce((sum, r) => sum + r.amount, 0);
    const paid = -toCashRows(rows).reduce((sum, r) => sum + r.amount, 0);
    expect([counted, paid, totalSetAside(summarizeProvisions(rows, NOW))]).toEqual([400, 300, 100]);
  });
});

describe("the month's split of the net worth", () => {
  it('names what was set aside, then what was paid out of it, and leaves «altre variazioni» at zero', () => {
    expect(setAsideFlow([accrual(), row({ amount: -50 })], NOW)).toBe(400);
    expect(setAsideFlow([use(500, 400)], NOW)).toBe(-400);
    expect(setAsideFlow([accrual({ date: on('2027-05-01') })], NOW)).toBe(0);
    // 2000 € in, 450 € of spending of which 400 € only set aside: the accounts grew by 1950 €.
    const words = describeMonthSplit({ delta: 1950, marketEffect: 0, savings: 1550, flows: { pensionPaidIn: 0, debts: [], setAside: 400 } })
      .map((part) => part.text).join('');
    expect(plainSpaces(words)).toMatch(/1\.?550 € risparmiati e \+400 € accantonati\.$|1\.?550 € risparmiati, \+400 € accantonati\.$/);
  });
});

describe('refusals', () => {
  const items = summarizeProvisions([accrual(), use(300, 300)], NOW);
  it('a use that no longer fits, or an accrual gone', () => {
    expect(checkUses(items, [{ expenseId: 'acc', amount: 101 }])).toEqual({ kind: 'too-much', available: 100 });
    expect(checkUses(items, [{ expenseId: 'acc', amount: 400 }], 'use')).toBeNull();
    expect(checkUses(items, [{ expenseId: 'x', amount: 1 }])).toEqual({ kind: 'gone' });
  });
  it('an accrual in use: not under what was used, not deleted, not another category', () => {
    expect(checkAccrualChange(items[0], { amount: -299, categoryId: 'auto' })).toEqual({ kind: 'below-used', used: 300 });
    expect(checkAccrualChange(items[0], { amount: -300, categoryId: 'auto' })).toBeNull();
    expect(checkAccrualChange(items[0], null)?.kind).toBe('in-use');
    expect(describeProvisionRefusal(checkAccrualChange(items[0], { amount: -400, categoryId: 'casa' })!)).toContain('«Auto» di marzo 2027');
  });
});

describe('the account', () => {
  it('an accrual moves nothing, a covered expense its whole price', () => {
    expect(balanceEffectsOf(accrual({ linkedCashAssetId: 'conto' }))).toEqual([]);
    expect(balanceEffectsOf(use(500, 400))).toEqual([{ assetId: 'conto', delta: -500 }]);
    expect(balanceEffectsOf(use(400, 400))).toEqual([{ assetId: 'conto', delta: -400 }]);
  });
  it('covering a saved expense leaves the account where it is; a new price moves the difference', () => {
    const plain = row({ amount: -500, linkedCashAssetId: 'conto' });
    expect(editBalanceEffects(plain, use(500, 400), NOW).effects).toEqual([]);
    expect(editBalanceEffects(use(500, 400), use(450, 400), NOW).effects).toEqual([{ assetId: 'conto', delta: 50 }]);
  });
  it('a covered expense dated ahead waits for its day even when it counts 0', () => {
    expect(editBalanceEffects(row({}), use(400, 400, { date: on('2027-06-01') }), NOW).pending).toBe(true);
  });
});

describe('the budgets', () => {
  const budget = (amount: number): BudgetItem => ({ id: 'b', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'auto', categoryName: 'Auto', amount, order: 0 }) as unknown as BudgetItem;
  const march = [use(200, 200), row({ amount: -150 })];
  it.each([
    [300, [{ kind: 'avoided', label: 'Auto', amount: 50 }]],
    [400, []],
    [100, []],
  ])('350 € paid, 200 € covered, a budget of %i €', (limit, expected) => {
    expect(findAvoidedOverruns(march, [budget(limit)], null)).toEqual(expected);
  });
  it('speaks for the ceiling too, and never for a row outside the budget', () => {
    expect(findAvoidedOverruns(march, [], 300)).toEqual([{ kind: 'avoided', label: null, amount: 50 }]);
    expect(findAvoidedOverruns([use(200, 200, { excludeFromBudget: true }), row({ amount: -150 })], [budget(300)], 300)).toEqual([]);
  });
  it('in the month it is set aside, says how much of an overrun is only set aside', () => {
    expect(findAvoidedOverruns([accrual()], [budget(300)], null)).toEqual([{ kind: 'accrued', label: 'Auto', amount: 400 }]);
  });
  it('says it in words', () => {
    expect(plainSpaces(describeAvoidedOverrun({ kind: 'avoided', label: 'Auto', amount: 50 }))).toBe('Auto: senza l’accantonamento avresti superato il budget di 50 €.');
    expect(plainSpaces(describeAvoidedOverrun({ kind: 'avoided', label: null, amount: 50 }))).toBe('Senza l’accantonamento avresti superato il tetto di 50 €.');
  });
});

describe('the words', () => {
  it('says what counts, what leaves the account and what a leftover does', () => {
    const applied = applyProvisions(500, pick([accrual()]));
    expect(plainSpaces(describeAppliedProvisions(500, applied, on('2027-03-10'), true))).toBe('Spesa 500 €: 400 € già accantonati, 100 € contano a marzo. Dal conto escono 500 €.');
    expect(plainSpaces(describeAppliedProvisions(400, applyProvisions(400, pick([accrual()])), on('2027-04-10'), false))).toBe('Spesa 400 €: 400 € già accantonati, niente conta ad aprile.');
    expect(plainSpaces(describeCoveredRow(use(500, 400)))).toBe('400 € da accantonamento · 100 € nel mese');
    expect(displayAmountOf(use(500, 400))).toBe(500);
    expect(plainSpaces(describeLeftoverChoice('move', 100, accrual(), 'Casa'))).toBe('A dicembre 2026 100 € passano da Auto a Casa: il totale del mese non cambia.');
    expect(plainSpaces(describeProvisionRow(summarizeProvisions([accrual(), use(300, 300)], NOW)[0]))).toBe('Auto · era per marzo 2027 · usati 300 € di 400 €');
  });
});

describe('the money readers — the same history written without accantonamenti', () => {
  const salary = [row({ type: 'income', categoryId: 'work', categoryName: 'Stipendio', amount: 2000, date: on('2026-12-27') }), row({ type: 'income', categoryId: 'work', categoryName: 'Stipendio', amount: 2000, date: on('2027-03-27') })];
  const withProvision = [...salary, row({ amount: -50, date: on('2026-12-12') }), accrual(), use(500, 400)];
  const plain = [...salary, row({ amount: -50, date: on('2026-12-12') }), row({ amount: -500 })];

  it('returns the very same array when there is none', () => {
    expect(toCashRows(plain)).toBe(plain);
    expect(cashAmountOf(plain[2])).toBe(-50);
  });

  const aggregated = (rows: Expense[]) =>
    [{ year: 2026, month: 12 }, { year: 2027, month: 3 }].flatMap((m) => {
      const own = rows.filter((r) => r.date.getUTCMonth() + 1 === m.month);
      return aggregatedRowsOf('u', m, { builtAt: NOW, ...buildMonthTotals(own) });
    });

  it.each([['rows', withProvision], ['monthly totals', aggregated(withProvision)]])('Rendimenti (%s)', (_name, rows) => {
    const range = [on('2026-12-01'), on('2027-04-01')] as const;
    expect(getCashFlowsFromExpenses(rows, ...range)).toEqual(getCashFlowsFromExpenses(plain, ...range));
  });

  const snapshot = (year: number, month: number, total: number) =>
    ({ userId: 'u', year, month, totalNetWorth: total, liquidNetWorth: total, illiquidNetWorth: 0, byAsset: [], byAssetClass: {}, assetAllocation: {}, createdAt: NOW }) as unknown as MonthlySnapshot;
  const snapshots = [snapshot(2026, 11, 1000), snapshot(2026, 12, 2950), snapshot(2027, 3, 4450)];

  it('Storico: the Driver and «Lavoro e investimenti»', () => {
    const drivers = (expenses: Expense[]) =>
      buildMonthlyGrowthDrivers(snapshots, { expenses, transactions: [], assets: [] as Asset[], pension: { contributions: [], startMonth: null }, today: NOW });
    expect(drivers(withProvision)).toEqual(drivers(plain));
    expect(drivers(aggregated(withProvision)).map((d) => d.netSavings)).toEqual(drivers(plain).map((d) => d.netSavings));
    const labor = (expenses: Expense[]) =>
      summarizeLaborMetrics(snapshots, expenses, ['work'], 2026, [{ baseline: { year: 2026, month: 11 }, latest: { year: 2027, month: 3 } }], 0);
    expect(labor(withProvision)).toEqual(labor(plain));
  });

  it('the monthly totals keep the spending too, and store the money only where it differs', () => {
    const december = buildMonthTotals([accrual(), row({ amount: -50, date: on('2026-12-12') })]);
    expect(december.cells).toMatchObject([{ sum: -450, cashSum: -50, count: 2 }]);
    const march = buildMonthTotals([use(400, 400), row({ amount: 20 })]);
    expect(march.cells.map((cell) => [cell.negative, cell.sum, cell.cashSum])).toEqual([[false, 20, undefined], [true, 0, -400]]);
    expect(buildMonthTotals([row({ amount: -50 })]).cells[0]).not.toHaveProperty('cashSum');
  });
});
