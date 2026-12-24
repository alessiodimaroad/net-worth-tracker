import { describe, expect, it } from 'vitest';
import type { MealVoucherValue } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import { narrativeToText } from '@/lib/utils/narrative';
import { countMealVouchers, describeVoucherBatches, describeVoucherTotal, needsVoucherCredits, voucherDraftFromValues, voucherDraftProblem, voucherValuesFromDraft } from '@/lib/utils/mealVouchers';

const TODAY = '2027-04-20';
const OLD: MealVoucherValue = { value: 5.5 };
const NEW = { value: 10, from: '2027-03-01' };
const row = (day: string, amount: number, extra: Partial<Expense> = {}) =>
  ({ type: amount > 0 ? 'income' : 'variable', amount, linkedCashAssetId: 'buoni', date: new Date(`${day}T12:00:00`), ...extra }) as Expense;
const count = (balance: number, rows: Expense[], values = [OLD, NEW]) => countMealVouchers('buoni', balance, values, rows, TODAY);
const text = (c: ReturnType<typeof count>) => `${describeVoucherTotal(c.count)}: ${narrativeToText(describeVoucherBatches(c))}`.replace(/\u00a0/g, ' ');

describe('countMealVouchers', () => {
  it('reads one value from the balance alone, with no movements', () => {
    expect(needsVoucherCredits([OLD])).toBe(false);
    expect(text(count(220, [], [OLD]))).toBe('40 buoni pasto: da 5,50 €');
    expect(text(count(223.2, [], [OLD]))).toBe('40 buoni pasto: da 5,50 € e altri 3,20 €');
    expect(text(count(5.5, [], [OLD]))).toBe('1 buono pasto: da 5,50 €');
  });

  it('counts the credits from the change on at the new value, the balance before at the old one', () => {
    // 220 € of before + 70 € credited after = 40 da 5,50 e 7 da 10.
    expect(text(count(290, [row('2027-03-05', 70)]))).toBe('47 buoni pasto: 40 da 5,50 € · 7 da 10,00 €');
    // The day of the change is already the new value; the day before is not.
    expect(count(125, [row('2027-03-01', 70), row('2027-02-28', 55)]).batches).toEqual([{ value: 5.5, count: 10 }, { value: 10, count: 7 }]);
  });

  it('spends the oldest first', () => {
    // 55 € of old, 300 € credited, 75 € spent: the ten old ones and two new ones are gone.
    const rows = [row('2027-03-05', 300), row('2027-03-20', -75)];
    expect(text(count(280, rows))).toBe('28 buoni pasto: da 10,00 €');
  });

  it('leaves out other accounts, rows still waiting for their date and a value that has not started', () => {
    const rows = [row('2027-03-05', 70), row('2027-04-25', 300, { balancePending: true }), row('2027-03-06', 500, { linkedCashAssetId: 'altro' })];
    expect(count(290, rows).count).toBe(47);
    expect(count(220, [], [OLD, { value: 10, from: '2027-05-01' }]).batches).toEqual([{ value: 5.5, count: 40 }]);
  });

  it('counts a transfer that lands on the account, and handles three values', () => {
    expect(count(100, [row('2027-03-05', 100, { type: 'transfer', linkedCashAssetId: 'conto', transferCashAssetId: 'buoni' })]).batches).toEqual([{ value: 10, count: 10 }]);
    const three = [OLD, NEW, { value: 12, from: '2027-04-01' }];
    expect(count(55 + 20 + 24, [row('2027-03-05', 20), row('2027-04-05', 24)], three).batches).toEqual([{ value: 5.5, count: 10 }, { value: 10, count: 2 }, { value: 12, count: 2 }]);
  });

  it('never goes below zero', () => {
    expect(describeVoucherTotal(count(-20, []).count)).toBe('Nessun buono pasto');
  });
});

describe('the typed rows', () => {
  it('refuses a missing value, a missing day and days out of order', () => {
    expect(voucherDraftProblem([{ value: '', from: '' }])).toBe('Scrivi quanto vale un buono');
    expect(voucherDraftProblem([{ value: '5,50', from: '' }])).toBeNull();
    expect(voucherDraftProblem([{ value: '5,50', from: '' }, { value: '10', from: '' }])).toBe('Scrivi da quando vale il nuovo importo');
    expect(voucherDraftProblem([{ value: '5,50', from: '' }, { value: '10', from: '2027-03-01' }, { value: '12', from: '2027-03-01' }])).toBe('Ogni nuovo valore parte dopo il precedente');
  });

  it('saves numbers and reads them back', () => {
    const saved = voucherValuesFromDraft([{ value: '5,50', from: '' }, { value: '10', from: '2027-03-01' }]);
    expect(saved).toEqual([OLD, NEW]);
    expect(voucherDraftFromValues(saved)).toEqual([{ value: '5,5', from: '' }, { value: '10', from: '2027-03-01' }]);
  });
});
