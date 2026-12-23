import { beforeEach, describe, expect, it, vi } from 'vitest';

const chart = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('yahoo-finance2', () => ({ default: class { chart = chart; } }));
vi.mock('@/lib/services/dashboardOverviewInvalidation.server', () => ({ invalidateDashboardOverviewSummaryServer: vi.fn(async () => undefined) }));

import { fake } from './helpers/adminFake';
import {
  createExternalPortfolio,
  createExternalTrade,
  deleteExternalPortfolio,
  deleteExternalTrade,
  linkExpenses,
  listLinkableExpenses,
  movePortfolio,
  removeExternalInstrument,
  saveExternalInstrument,
  syncExternalPortfolios,
  updateExternalTrade,
} from '@/lib/server/externalPortfolios';
import { toEuroCloses } from '@/lib/server/marketCloses';
import { createPortfolio, getPortfoliosAdmin } from '@/lib/server/portfolios';
import { externalPortfolioPatchSchema, externalTradePatchSchema } from '@/lib/server/validation';

const OWNER = 'owner';
const target = { name: 'Regalo', lines: [{ assetClass: 'equity' as const, percent: 100 }] };
const category = { categoryId: 'altro', subCategoryId: 'regalo' };
const quote = (day: string, close: number) => ({ date: new Date(`${day}T08:00:00Z`), close });
const expense = (id: string, day: string, over = {}) =>
  fake.set(`expenses/${id}`, { userId: OWNER, type: 'variable', categoryId: 'altro', categoryName: 'Altro', subCategoryId: 'regalo', subCategoryName: 'Regalo', amount: -150, currency: 'EUR', date: new Date(`${day}T12:00:00Z`), ...over });
const tradeOf = (id: string) => fake.get(`externalTrades/${id}`);

async function gift(): Promise<{ id: string; instrumentId: string }> {
  const { id } = await createExternalPortfolio(OWNER, target);
  const state = await saveExternalInstrument(OWNER, id, { name: 'Fenicottero ETF', ticker: 'FEN.MI', assetClass: 'equity' });
  return { id, instrumentId: state.portfolios[0].instruments[0].id };
}

beforeEach(() => {
  fake.reset();
  chart.mockReset();
  chart.mockResolvedValue({ meta: { currency: 'EUR', gmtoffset: 3600 }, quotes: [quote('2026-03-06', 125), quote('2026-03-09', 100)] });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('linking past expenses', () => {
  it('lists the ones that can feed it, and builds the operations at the price of their day', async () => {
    const { id, instrumentId } = await gift();
    expense('e1', '2026-03-06');
    expense('e2', '2026-03-07'); // Saturday
    expense('altra', '2026-03-06', { subCategoryId: 'pranzi' });
    expense('altrui', '2026-03-06', { userId: 'other' });
    expect((await listLinkableExpenses(OWNER, id, 'altro', 'regalo')).map((row) => row.id)).toEqual(['e2', 'e1']);

    await linkExpenses(OWNER, id, { instrumentId, linkIds: ['e1', 'e2'], unlinkIds: [], category });
    expect(tradeOf('expense_e1')).toMatchObject({ quantity: 1.2, priceEur: 125, contributedEur: 150 });
    expect(tradeOf('expense_e2')).toMatchObject({ quantity: 1.5, priceEur: 100, priceDay: '2026-03-09' });
    // The expense stays what it was: only the link is new, and `updatedAt` is not touched.
    expect(fake.get('expenses/e1')).toMatchObject({ amount: -150, categoryId: 'altro', externalPortfolioId: id, externalInstrumentId: instrumentId });
    expect(fake.get('expenses/e1')).not.toHaveProperty('updatedAt');

    expect((await syncExternalPortfolios(OWNER)).changed).toBe(0);
    await linkExpenses(OWNER, id, { instrumentId, linkIds: [], unlinkIds: ['e1'], category });
    expect(tradeOf('expense_e1')).toBeUndefined();
    expect(fake.get('expenses/e1')).not.toHaveProperty('externalPortfolioId');
  });

  it('follows an expense changed or deleted by anyone', async () => {
    const { id, instrumentId } = await gift();
    expense('e1', '2026-03-06', { externalPortfolioId: id, externalInstrumentId: instrumentId });
    await syncExternalPortfolios(OWNER);
    expense('e1', '2026-03-06', { externalPortfolioId: id, externalInstrumentId: instrumentId, amount: -250 });
    await syncExternalPortfolios(OWNER);
    expect(tradeOf('expense_e1')).toMatchObject({ quantity: 2 });
    fake.docs.delete('expenses/e1');
    await syncExternalPortfolios(OWNER);
    expect(tradeOf('expense_e1')).toBeUndefined();
  });

  it('refuses another account’s expense, an income and an instrument it does not have', async () => {
    const { id, instrumentId } = await gift();
    expense('altrui', '2026-03-06', { userId: 'other' });
    expense('entrata', '2026-03-06', { type: 'income', amount: 150 });
    const link = (linkIds: string[], instrument: string | null = instrumentId) => linkExpenses(OWNER, id, { instrumentId: instrument, linkIds, unlinkIds: [], category });
    await expect(link(['altrui'])).rejects.toMatchObject({ status: 404 });
    await expect(link(['entrata'])).rejects.toMatchObject({ status: 422 });
    await expect(link([], 'nope')).rejects.toMatchObject({ status: 422 });
    expect(fake.get('expenses/altrui')).not.toHaveProperty('externalPortfolioId');
  });

  it('without a market price waits for one typed by hand, then keeps it', async () => {
    chart.mockRejectedValue(new Error('no market'));
    const { id, instrumentId } = await gift();
    expense('e1', '2026-03-06', { externalPortfolioId: id, externalInstrumentId: instrumentId });
    await syncExternalPortfolios(OWNER);
    expect(tradeOf('expense_e1')).toMatchObject({ pending: 'missing', quantity: 0 });
    await updateExternalTrade(OWNER, id, 'expense_e1', { quantity: 1, priceEur: 150, fees: 0 });
    chart.mockResolvedValue({ meta: { currency: 'EUR', gmtoffset: 0 }, quotes: [quote('2026-03-06', 125)] });
    await syncExternalPortfolios(OWNER, { fresh: true });
    expect(tradeOf('expense_e1')).toMatchObject({ quantity: 1, priceEur: 150, manuallyEdited: true });
    expect(tradeOf('expense_e1')).not.toHaveProperty('pending');
  });
});

describe('operations by hand', () => {
  it('a sale never takes more than is held, and an operation of an expense is not deleted from here', async () => {
    const { id, instrumentId } = await gift();
    expense('e1', '2026-03-06', { externalPortfolioId: id, externalInstrumentId: instrumentId });
    await syncExternalPortfolios(OWNER);
    const sell = (quantity: number) => createExternalTrade(OWNER, id, { instrumentId, type: 'sell', day: '2026-03-09', quantity, priceEur: 100, fees: 0 });
    await expect(sell(2)).rejects.toMatchObject({ status: 422 });
    const state = await sell(1);
    const sale = state.trades.find((trade) => trade.type === 'sell')!;
    // The purchase cannot shrink under what was sold after it.
    await expect(updateExternalTrade(OWNER, id, 'expense_e1', { quantity: 0.5, priceEur: 125, fees: 0 })).rejects.toMatchObject({ status: 422 });
    await expect(deleteExternalTrade(OWNER, id, 'expense_e1')).rejects.toMatchObject({ status: 422 });
    await deleteExternalTrade(OWNER, id, sale.id);
    expect(tradeOf(sale.id)).toBeUndefined();
    await expect(removeExternalInstrument(OWNER, id, instrumentId)).rejects.toMatchObject({ status: 422 });
  });

  it('refuses a day still to come', async () => {
    const { id, instrumentId } = await gift();
    await expect(createExternalTrade(OWNER, id, { instrumentId, type: 'buy', day: '2999-01-01', quantity: 1, priceEur: 1, fees: 0 })).rejects.toMatchObject({ status: 422 });
  });
});

describe('the portfolio', () => {
  it('deleted, takes its operations with it and leaves the expenses', async () => {
    const { id, instrumentId } = await gift();
    expense('e1', '2026-03-06', { externalPortfolioId: id, externalInstrumentId: instrumentId });
    await syncExternalPortfolios(OWNER);
    expect((await deleteExternalPortfolio(OWNER, id)).portfolios).toEqual([]);
    expect(tradeOf('expense_e1')).toBeUndefined();
    expect(fake.get('expenses/e1')).toMatchObject({ amount: -150 });
    expect(fake.get('expenses/e1')).not.toHaveProperty('externalPortfolioId');
  });

  it('never appears among the ones of the wealth', async () => {
    await gift();
    expect(await getPortfoliosAdmin(OWNER)).toEqual({ portfolios: [], assignments: [] });
  });

  it('moves in and out of the wealth only while it is empty', async () => {
    const { portfolio } = await createPortfolio(OWNER, { ...target, name: 'Medio' });
    await movePortfolio(OWNER, portfolio.id, false);
    expect((await getPortfoliosAdmin(OWNER)).portfolios).toEqual([]);
    const state = await syncExternalPortfolios(OWNER);
    expect(state.portfolios).toMatchObject([{ id: portfolio.id, name: 'Medio', instruments: [] }]);
    await movePortfolio(OWNER, portfolio.id, true);
    expect((await getPortfoliosAdmin(OWNER)).portfolios).toMatchObject([{ id: portfolio.id }]);

    fake.set('assetTransactions/t1', { userId: OWNER, portfolioShares: [{ portfolioId: portfolio.id, percent: 30 }] });
    await expect(movePortfolio(OWNER, portfolio.id, false)).rejects.toMatchObject({ status: 422 });
  });

  it('an account with none costs one read', async () => {
    fake.reads.length = 0;
    await syncExternalPortfolios(OWNER);
    expect(fake.reads).toEqual([`externalPortfolios/${OWNER}`]);
  });
});

describe('closes in euro', () => {
  it('uses the rate of each day, the last known one on a holiday', () => {
    // 110 at 0,90 = 99; the 7th has no rate: 0,90 again. Pence: 11.000 / 100.
    const rates = [{ day: '2026-03-06', eur: 0.9 }, { day: '2026-03-09', eur: 0.95 }];
    expect(toEuroCloses([{ day: '2026-03-05', price: 1 }, { day: '2026-03-06', price: 110 }, { day: '2026-03-07', price: 100 }], rates)).toEqual([{ day: '2026-03-06', eur: 99 }, { day: '2026-03-07', eur: 90 }]);
    expect(toEuroCloses([{ day: '2026-03-09', price: 11000 }], [{ day: '2026-03-06', eur: 1.2 }], 100)).toEqual([{ day: '2026-03-09', eur: 132 }]);
  });
});

describe('what the server accepts', () => {
  it('one kind of change at a time, and no liquidity as an instrument', () => {
    const accepts = (patch: unknown) => externalPortfolioPatchSchema.safeParse(patch).success;
    expect(accepts({ instrument: { name: 'X', assetClass: 'equity' } })).toBe(true);
    expect(accepts({ instrument: { name: 'X', assetClass: 'cash' } })).toBe(false);
    expect(accepts({ cashView: 'included', portfolio: target })).toBe(false);
    expect(externalTradePatchSchema.safeParse({ quantity: 0, priceEur: 1, fees: 0 }).success).toBe(false);
  });
});
