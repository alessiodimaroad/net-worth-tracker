/** The charts of a cost center (lib/utils/costCenterCharts.ts). Every figure is invented and round. */
import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import {
  COST_CENTER_CHARTS,
  PIE_MAX_SLICES,
  buildCenterPie,
  buildIncomeExpenses,
  describeIncomeExpenses,
  parseCostCenterCharts,
  toggleCostCenterChart,
} from '@/lib/utils/costCenterCharts';
import { narrativeToText } from '@/lib/utils/narrative';

const NOW = new Date(2026, 11, 24, 12);
const row = (amount: number, categoryName: string, over: Partial<Expense> = {}): Expense =>
  ({
    id: crypto.randomUUID(), userId: 'u', type: amount > 0 ? 'income' : 'variable', categoryId: categoryName, categoryName, amount,
    currency: 'EUR', date: new Date(2026, 11, 10, 12), ...over,
  }) as Expense;
const plain = (n: Parameters<typeof narrativeToText>[0]) => narrativeToText(n).replace(/[\u00a0\u202f]/g, ' ');

const SPENDING = [row(-300, 'Viaggi'), row(-100, 'Ristoranti'), row(-100, 'Viaggi', { date: new Date(2026, 11, 30, 12) })];
const INCOME = [row(150, 'Regali')];

describe('the saved list', () => {
  it('keeps the known kinds once, in their order; anything else is dropped', () => {
    expect(parseCostCenterCharts(['expense-categories', 'altro', 'income-expenses', 'expense-categories', 3])).toEqual(['expense-categories', 'income-expenses']);
    expect(parseCostCenterCharts(undefined)).toEqual([]);
  });

  it('adds at the end and takes out', () => {
    expect(toggleCostCenterChart(['income-expenses'], 'expense-categories')).toEqual(['income-expenses', 'expense-categories']);
    expect(toggleCostCenterChart(['income-expenses', 'expense-categories'], 'income-expenses')).toEqual(['expense-categories']);
  });

  it('names every kind it offers', () => {
    expect(new Set(COST_CENTER_CHARTS.map((c) => c.label)).size).toBe(COST_CENTER_CHARTS.length);
  });
});

describe('Entrate e uscite', () => {
  it('counts what is booked to today; the calendar is said apart', () => {
    const figures = buildIncomeExpenses(SPENDING, INCOME, NOW);
    expect(figures).toEqual({ income: 150, expenses: 400, difference: -250, scheduled: 1 });
    expect(plain(describeIncomeExpenses(figures))).toBe('È uscito più di quanto è entrato: −250 €. Una voce è ancora in calendario.');
  });

  it('has a sentence for a tie and for nothing', () => {
    expect(plain(describeIncomeExpenses({ income: 100, expenses: 100, difference: 0, scheduled: 0 }))).toBe('Entrate e uscite si pareggiano.');
    expect(plain(describeIncomeExpenses({ income: 0, expenses: 0, difference: 0, scheduled: 0 }))).toBe('Nessun movimento ancora.');
  });
});

describe('the pies', () => {
  it('splits the spending by category and the income by its own', () => {
    const spending = buildCenterPie('expense-categories', SPENDING, INCOME, NOW);
    expect(spending.total).toBe(400);
    expect(spending.slices.map((s) => [s.label, s.value, s.share])).toEqual([['Viaggi', 300, 75], ['Ristoranti', 100, 25]]);
    expect(buildCenterPie('income-categories', SPENDING, INCOME, NOW)).toMatchObject({ total: 150, slices: [{ label: 'Regali', share: 100 }] });
  });

  it('merges the tail of many categories into one slice and loses no euro', () => {
    const many = Array.from({ length: 12 }, (_, i) => row(-(i + 1) * 10, `Categoria ${i}`));
    const pie = buildCenterPie('expense-categories', many, [], NOW);
    expect(pie.slices).toHaveLength(PIE_MAX_SLICES);
    expect(pie.slices.at(-1)).toMatchObject({ label: 'Altre 5', rest: true });
    expect(pie.slices.reduce((sum, s) => sum + s.value, 0)).toBe(pie.total);
  });
});
