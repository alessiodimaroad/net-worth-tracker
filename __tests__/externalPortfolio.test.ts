import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import {
  buildExternalHistory,
  planTradesFromExpenses,
  priceForDay,
  priceTrade,
  replayExternalTrades,
  resolveExternalPrice,
  summarizeExternalPortfolio,
  unitsFor,
  type DailyClose,
} from '@/lib/utils/externalPortfolio';
import type { Expense } from '@/types/expenses';
import type { ExternalPortfolio, ExternalTrade } from '@/types/externalPortfolios';

const NOW = '2026-03-20T19:00:00.000Z';
const TODAY = '2026-03-20';
const portfolio: ExternalPortfolio = {
  id: 'gift', name: 'Regalo', lines: [{ assetClass: 'equity', percent: 100 }], createdAt: NOW, updatedAt: NOW,
  instruments: [{ id: 'fund', name: 'Fenicottero ETF', ticker: 'FEN.MI', assetClass: 'equity' }],
};
// Friday 6 March closes at 125; the exchange opens again on Monday 9.
const CLOSES: DailyClose[] = [{ day: '2026-03-05', eur: 120 }, { day: '2026-03-06', eur: 125 }, { day: '2026-03-09', eur: 100 }, { day: '2026-03-19', eur: 150 }];
const expense = (over: Partial<Expense> = {}) =>
  ({ id: 'e1', type: 'variable', amount: -150, date: new Date(2026, 2, 6, 12), externalPortfolioId: 'gift', externalInstrumentId: 'fund', ...over }) as Expense;
const plan = (expenses: Expense[], trades: ExternalTrade[] = [], today = TODAY) => planTradesFromExpenses({ portfolios: [portfolio], expenses, trades, today, now: NOW });
const settle = (expenses: Expense[], trades: ExternalTrade[] = [], today = TODAY, closes: DailyClose[] | null = CLOSES) =>
  plan(expenses, trades, today).write.map(({ trade, reprice }) => (reprice ? priceTrade(trade, closes, today) : trade));
const trade = (over: Partial<ExternalTrade>): ExternalTrade => ({ id: 't', portfolioId: 'gift', instrumentId: 'fund', type: 'buy', day: '2026-03-06', quantity: 0, priceEur: 0, fees: 0, createdAt: NOW, ...over });

describe('the price of a day', () => {
  it('is that day’s close, or the first one after it when the exchange is shut', () => {
    expect(priceForDay(CLOSES, '2026-03-06', TODAY)).toEqual({ eur: 125, day: '2026-03-06', provisional: false });
    expect(priceForDay(CLOSES, '2026-03-07', TODAY)).toEqual({ eur: 100, day: '2026-03-09', provisional: false });
  });

  it('is provisional while the day is still open', () => {
    expect(priceForDay([{ day: TODAY, eur: 151 }], TODAY, TODAY)).toMatchObject({ provisional: true });
  });

  it('waits for a price that is still to come, and is missing when it never will', () => {
    expect(priceForDay(CLOSES, '2026-03-20', TODAY)).toEqual({ pending: 'waiting' });
    expect(priceForDay(CLOSES, '2026-03-20', '2026-04-20')).toEqual({ pending: 'missing' });
    // The instrument is quoted from the 5th: a payment of January was not made in it.
    expect(priceForDay(CLOSES, '2026-01-10', TODAY)).toEqual({ pending: 'missing' });
    expect(priceForDay(null, '2026-03-06', TODAY)).toEqual({ pending: 'missing' });
  });
});

describe('from the expenses to the operations', () => {
  it('150 € at 125 € are 1,2 units', () => {
    expect(unitsFor(150, 125)).toBe(1.2);
    expect(settle([expense()])).toEqual([{ id: 'expense_e1', portfolioId: 'gift', instrumentId: 'fund', type: 'buy', day: '2026-03-06', quantity: 1.2, priceEur: 125, fees: 0, expenseId: 'e1', contributedEur: 150, createdAt: NOW }]);
  });

  it('run again on the same expenses changes nothing', () => {
    expect(plan([expense()], settle([expense()]))).toEqual({ write: [], removeIds: [] });
  });

  it('follows a changed amount and a changed day', () => {
    const before = settle([expense()]);
    expect(settle([expense({ amount: -250 })], before)).toMatchObject([{ id: 'expense_e1', quantity: 2, contributedEur: 250 }]);
    // Saturday 7: bought on Monday at 100.
    expect(settle([expense({ date: new Date(2026, 2, 7, 12) })], before)).toMatchObject([{ day: '2026-03-07', priceDay: '2026-03-09', quantity: 1.5 }]);
  });

  it('removes the operation of an expense that is gone, and never one typed by hand', () => {
    const typed = trade({ id: 'typed', quantity: 1, priceEur: 100 });
    expect(plan([], [...settle([expense()]), typed]).removeIds).toEqual(['expense_e1']);
  });

  it('leaves a row of the calendar alone until its day', () => {
    expect(plan([expense({ date: new Date(2026, 2, 21, 12) })]).write).toEqual([]);
  });

  it('counts the money that left, not what is only set aside, nor an income or a transfer', () => {
    // Covered by an accantonamento: 0 counts in the month, 150 left the account.
    expect(settle([expense({ amount: 0, cashAmount: -150, provision: 'use' })])).toMatchObject([{ contributedEur: 150 }]);
    expect(plan([expense({ provision: 'accrual' }), expense({ id: 'e2', type: 'income', amount: 150 }), expense({ id: 'e3', type: 'transfer', amount: 150 })]).write).toEqual([]);
  });

  it('prices again the next day what was bought before the close', () => {
    const [bought] = settle([expense({ date: new Date(2026, 2, 20, 12) })], [], TODAY, [{ day: TODAY, eur: 150 }]);
    expect(bought).toMatchObject({ quantity: 1, provisional: true });
    expect(plan([expense({ date: new Date(2026, 2, 20, 12) })], [bought]).write).toEqual([]);
    const [closed] = settle([expense({ date: new Date(2026, 2, 20, 12) })], [bought], '2026-03-21', [{ day: TODAY, eur: 120 }]);
    expect(closed).toMatchObject({ quantity: 1.25, priceEur: 120 });
    expect(closed.provisional).toBeUndefined();
  });

  it('keeps a hand correction: only the money and the day still follow the expense', () => {
    const [bought] = settle([expense()]);
    const corrected: ExternalTrade = { ...bought, quantity: 1, priceEur: 140, manuallyEdited: true };
    expect(plan([expense()], [corrected]).write).toEqual([]);
    expect(settle([expense({ amount: -200 })], [corrected])).toEqual([{ ...corrected, contributedEur: 200 }]);
  });

  it('without an instrument the payment stays in liquidity', () => {
    const [deposit] = settle([expense({ externalInstrumentId: undefined })]);
    expect(deposit).toMatchObject({ instrumentId: null, quantity: 0, contributedEur: 150 });
    expect(deposit.pending).toBeUndefined();
    expect(replayExternalTrades([deposit])).toMatchObject({ cash: 150, contributed: 150 });
  });
});

describe('what it holds', () => {
  const deposit = trade({ id: 'a', expenseId: 'e1', contributedEur: 150, quantity: 1, priceEur: 140 });

  it('keeps in liquidity what a purchase did not use, and spends it first', () => {
    // 150 in, 140 spent: 10 left. A purchase of 60 by hand uses them and adds 50.
    expect(replayExternalTrades([deposit])).toMatchObject({ cash: 10, contributed: 150, contributedByHand: 0 });
    expect(replayExternalTrades([deposit, trade({ id: 'b', day: '2026-03-07', quantity: 0.5, priceEur: 120 })])).toMatchObject({ cash: 0, contributed: 200, contributedByHand: 50 });
  });

  it('turns a sale into liquidity, net of its costs', () => {
    // 1 unit at 160 less 5 of tax, plus the 10 left.
    const state = replayExternalTrades([deposit, trade({ id: 's', type: 'sell', day: '2026-03-10', quantity: 1, priceEur: 160, fees: 5 })]);
    expect(state).toMatchObject({ cash: 165, contributed: 150, oversold: null });
    expect(state.holdings.fund.units).toBe(0);
  });

  it('names a sale of more than it has', () => {
    expect(replayExternalTrades([deposit, trade({ id: 's', type: 'sell', day: '2026-03-10', quantity: 2, priceEur: 160 })]).oversold).toEqual({ tradeId: 's', instrumentId: 'fund', held: 1 });
  });

  it('reads value, gain and target from the same operations', () => {
    // 1,2 units at 150 = 180 on 150 put in: +30, +20%.
    const summary = summarizeExternalPortfolio(portfolio, settle([expense()]), { fund: { eur: 150, day: '2026-03-19', source: 'market' } });
    expect(summary.value).toBeCloseTo(180, 6);
    expect(summary.gain).toBeCloseTo(30, 6);
    expect(summary.gainPct).toBeCloseTo(20, 6);
    expect(summary.row.balance.lines[0]).toMatchObject({ currentPct: 100, action: 'OK' });
  });

  it('counts a payment still without a price as liquidity, never as a loss', () => {
    const waiting = settle([expense()], [], TODAY, null);
    expect(waiting).toMatchObject([{ pending: 'missing', quantity: 0 }]);
    const summary = summarizeExternalPortfolio(portfolio, waiting, {});
    expect(summary).toMatchObject({ value: 150, gain: 0 });
    expect(summary.pending).toHaveLength(1);
  });

  it('takes the market’s price, then the one typed, then the last operation’s', () => {
    const [instrument] = portfolio.instruments;
    const typed = { ...instrument, manualPrice: { eur: 130, day: '2026-03-10' } };
    expect(resolveExternalPrice(typed, CLOSES, [])).toEqual({ eur: 150, day: '2026-03-19', source: 'market' });
    expect(resolveExternalPrice(typed, null, settle([expense()]))).toMatchObject({ eur: 130, source: 'manual' });
    expect(resolveExternalPrice(instrument, null, settle([expense()]))).toMatchObject({ eur: 125, source: 'trade' });
    expect(resolveExternalPrice(instrument, null, [])).toBeNull();
  });

  it('draws value and money put in, from the first operation to today', () => {
    const history = buildExternalHistory(settle([expense()]), () => CLOSES, TODAY);
    // 6 March → 20 March: fifteen days. 1,2 × 125 = 150; on the 9th 1,2 × 100 = 120; on the last 1,2 × 150 = 180.
    expect(history).toHaveLength(15);
    expect(history[0]).toEqual({ day: '2026-03-06', value: 150, contributed: 150 });
    expect(history[3]).toEqual({ day: '2026-03-09', value: 120, contributed: 150 });
    expect(history.at(-1)).toEqual({ day: '2026-03-20', value: 180, contributed: 150 });
  });
});
