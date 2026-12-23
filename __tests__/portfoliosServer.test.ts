import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('@/lib/server/tradeFxService', () => ({
  resolveTradePriceEur: vi.fn(async (_currency: string, price: number) => price),
  resolveBaselinePriceEur: vi.fn(async () => 100),
  TradeFxUnavailableError: class extends Error {},
}));
vi.mock('@/lib/services/dashboardOverviewInvalidation.server', () => ({ invalidateDashboardOverviewSummaryServer: vi.fn(async () => undefined) }));
vi.mock('@/lib/server/dividendLedgerSync', () => ({ syncOpenPaymentsForAsset: vi.fn(async () => undefined) }));

import { ASSET_TRANSACTIONS_META_COLLECTION } from '@/types/assetTransactions';
import { fake } from './helpers/adminFake';
import { getAssetTransactionsAdmin } from '@/lib/server/assetAdminRepository';
import { portfolioQuantities } from '@/lib/utils/portfolioSlices';
import { assignPortfolioShares, createAssetTransaction, updateAssetTransaction } from '@/lib/server/assetTransactionUseCase';
import {
  createPortfolio,
  deletePortfolio,
  getPortfoliosAdmin,
  patchPortfolios,
  removeAssetFromPortfolios,
  setPortfolioCashView,
  updatePortfolio,
} from '@/lib/server/portfolios';
import { portfolioInputSchema, portfoliosPatchSchema, assignPortfolioSharesSchema } from '@/lib/server/validation';
import type { PortfolioInput } from '@/types/portfolios';

const OWNER = 'owner';
const input = (name: string): PortfolioInput => ({ name, lines: [{ assetClass: 'equity', percent: 90 }, { assetClass: 'commodity', subCategory: 'Gold', percent: 10 }] });
const asset = (id: string, over = {}) => fake.set(`assets/${id}`, { userId: OWNER, type: 'etf', assetClass: 'equity', name: id, ticker: id, currency: 'EUR', quantity: 0, currentPrice: 100, ...over });
const buy = (quantity: number, portfolioShares?: Array<{ portfolioId: string; percent: number }>) =>
  createAssetTransaction(OWNER, { assetId: 'etf', type: 'buy', date: new Date(2026, 0, 5, 12), quantity, pricePerUnit: 100, ...(portfolioShares ? { portfolioShares } : {}) });
const stored = (id: string) => fake.get(`assetTransactions/${id}`)!;

beforeEach(() => {
  fake.reset();
  fake.set(`${ASSET_TRANSACTIONS_META_COLLECTION}/${OWNER}`, { migrated: true });
  asset('etf');
});

describe('the server reader of the trades', () => {
  // The emails, the assistant and the Panoramica read the ledger here: without the split everything would read as outside.
  it('gives back the division of a trade', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    await buy(20, [{ portfolioId: portfolio.id, percent: 30 }]);
    const [trade] = await getAssetTransactionsAdmin(OWNER);
    expect(trade.portfolioShares).toEqual([{ portfolioId: portfolio.id, percent: 30 }]);
    expect(portfolioQuantities([trade], new Set([portfolio.id])).units).toMatchObject({ [portfolio.id]: 6 });
  });
});

describe('the portfolios document', () => {
  it('is empty for an account that never made one', async () => {
    expect(await getPortfoliosAdmin(OWNER)).toEqual({ portfolios: [], assignments: [] });
  });

  it('creates, renames and refuses a second with the same name', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    await expect(createPortfolio(OWNER, input('medio'))).rejects.toMatchObject({ status: 422 });
    await setPortfolioCashView(OWNER, portfolio.id, 'included');
    const { portfolios } = await updatePortfolio(OWNER, portfolio.id, input('Medio termine'));
    // The form does not carry the liquidity view: saving the target must not lose the last choice.
    expect(portfolios).toMatchObject([{ id: portfolio.id, name: 'Medio termine', cashView: 'included', createdAt: portfolio.createdAt }]);
    await expect(updatePortfolio(OWNER, 'missing', input('X'))).rejects.toMatchObject({ status: 404 });
  });

  it('replaces the split of the assets it names and leaves the others', async () => {
    asset('conto', { type: 'cash', assetClass: 'cash' });
    asset('casa', { type: 'realestate' });
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    const give = (assetId: string, percent: number) => ({ assetId, slices: percent > 0 ? [{ portfolioId: portfolio.id, slice: { percent } }] : [] });
    await patchPortfolios(OWNER, { assignments: [give('conto', 50), give('casa', 20)] });
    const { assignments } = await patchPortfolios(OWNER, { assignments: [give('conto', 80)], totalCashView: 'included' });
    expect(assignments).toEqual([
      { assetId: 'casa', portfolioId: portfolio.id, slice: { percent: 20 } },
      { assetId: 'conto', portfolioId: portfolio.id, slice: { percent: 80 } },
    ]);
    expect((await patchPortfolios(OWNER, { assignments: [give('casa', 0)] })).assignments).toHaveLength(1);
    expect((await getPortfoliosAdmin(OWNER)).totalCashView).toBe('included');
    expect(await removeAssetFromPortfolios(OWNER, 'conto')).toBe(true);
    expect((await getPortfoliosAdmin(OWNER)).assignments).toEqual([]);
  });

  it('never divides an asset of somebody else', async () => {
    asset('altrui', { userId: 'other' });
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    await expect(patchPortfolios(OWNER, { assignments: [{ assetId: 'altrui', slices: [{ portfolioId: portfolio.id, slice: { percent: 100 } }] }] })).rejects.toMatchObject({ status: 404 });
  });

  it('goes with its direct assignments and touches no trade', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    const { transactionId } = await buy(10, [{ portfolioId: portfolio.id, percent: 100 }]);
    const before = stored(transactionId);
    expect((await deletePortfolio(OWNER, portfolio.id)).portfolios).toEqual([]);
    expect(stored(transactionId)).toEqual(before);
    // A later edit of its note still works, with the split that names a portfolio gone since.
    await updateAssetTransaction(OWNER, transactionId, { note: 'ok' });
    expect(stored(transactionId).portfolioShares).toHaveLength(1);
  });

  it('stops at an open accumulation plan that gives it a part, not at a closed one', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    const plan = { userId: OWNER, status: 'active', split: [{ portfolioId: portfolio.id, percent: 100 }] };
    fake.set('accumulationPlans/p', plan);
    await expect(deletePortfolio(OWNER, portfolio.id)).rejects.toMatchObject({ status: 409 });
    fake.set('accumulationPlans/p', { ...plan, status: 'completed' });
    expect((await deletePortfolio(OWNER, portfolio.id)).portfolios).toEqual([]);
  });
});

describe('the split on a trade', () => {
  it('is stored, survives an edit that says nothing of it, and is cleared by an empty one', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    const { transactionId } = await buy(20, [{ portfolioId: portfolio.id, percent: 30 }]);
    expect(stored(transactionId).portfolioShares).toEqual([{ portfolioId: portfolio.id, percent: 30 }]);
    await updateAssetTransaction(OWNER, transactionId, { quantity: 21 });
    expect(stored(transactionId).portfolioShares).toHaveLength(1);
    await updateAssetTransaction(OWNER, transactionId, { portfolioShares: [] });
    expect(stored(transactionId)).not.toHaveProperty('portfolioShares');
  });

  it('is refused when the portfolio does not exist', async () => {
    await expect(buy(20, [{ portfolioId: 'nope', percent: 30 }])).rejects.toMatchObject({ status: 422 });
    expect(fake.get('assets/etf')!.quantity).toBe(0);
  });

  it('refuses a sale past what the portfolio holds, and writes nothing', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    await buy(20, [{ portfolioId: portfolio.id, percent: 30 }]);
    const sell = (percent: number) =>
      createAssetTransaction(OWNER, { assetId: 'etf', type: 'sell', date: new Date(2026, 1, 5, 12), quantity: 10, pricePerUnit: 100, portfolioShares: [{ portfolioId: portfolio.id, percent }] });
    await expect(sell(100)).rejects.toMatchObject({ status: 422 });
    expect(fake.get('assets/etf')!.quantity).toBe(20);
    await sell(60);
    expect(fake.get('assets/etf')!.quantity).toBe(10);
  });

  it('is given to many purchases at once, never to a sale nor to somebody else’s trade', async () => {
    const { portfolio } = await createPortfolio(OWNER, input('Medio'));
    const shares = [{ portfolioId: portfolio.id, percent: 100 }];
    const [first, second] = [await buy(10), await buy(5)];
    const position = fake.get('assets/etf');
    expect(await assignPortfolioShares(OWNER, [first.transactionId, second.transactionId], shares)).toEqual({ assigned: 2 });
    expect(stored(second.transactionId).portfolioShares).toEqual(shares);
    expect(fake.get('assets/etf')).toEqual(position);

    const sale = await createAssetTransaction(OWNER, { assetId: 'etf', type: 'sell', date: new Date(2026, 1, 5, 12), quantity: 1, pricePerUnit: 100 });
    await expect(assignPortfolioShares(OWNER, [first.transactionId, sale.transactionId], [])).rejects.toMatchObject({ status: 422 });
    expect(stored(first.transactionId).portfolioShares).toEqual(shares);
    fake.set('assetTransactions/altrui', { ...stored(first.transactionId), userId: 'other' });
    await expect(assignPortfolioShares(OWNER, ['altrui'], shares)).rejects.toMatchObject({ status: 404 });
  });
});

describe('what the server accepts', () => {
  it('a target that adds up to 100, and nothing it does not know', () => {
    expect(portfolioInputSchema.safeParse(input('Medio')).success).toBe(true);
    expect(portfolioInputSchema.safeParse({ ...input('Medio'), lines: [{ assetClass: 'equity', percent: 90 }] }).success).toBe(false);
    expect(portfolioInputSchema.safeParse({ ...input('Medio'), id: 'mine' }).success).toBe(false);
    expect(portfolioInputSchema.safeParse(input('  ')).success).toBe(false);
  });

  it('a split up to 100, each portfolio once', () => {
    const parse = (portfolioShares: unknown) => assignPortfolioSharesSchema.safeParse({ transactionIds: ['t'], portfolioShares }).success;
    expect(parse([{ portfolioId: 'a', percent: 30 }, { portfolioId: 'b', percent: 70 }])).toBe(true);
    expect(parse([])).toBe(true);
    expect(parse([{ portfolioId: 'a', percent: 30 }, { portfolioId: 'b', percent: 71 }])).toBe(false);
    expect(parse([{ portfolioId: 'a', percent: 30 }, { portfolioId: 'a', percent: 30 }])).toBe(false);
    expect(portfoliosPatchSchema.safeParse({ totalCashView: 'maybe' }).success).toBe(false);
  });
});
