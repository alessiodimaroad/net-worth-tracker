import { describe, expect, it } from 'vitest';
import {
  assetsForPortfolio,
  buildPortfolioSplit,
  findOversold,
  OUTSIDE,
  portfolioQuantities,
  proposeSellShares,
} from '@/lib/utils/portfolioSlices';
import type { Asset } from '@/types/assets';
import type { AssetTransaction, AssetTransactionType } from '@/types/assetTransactions';
import type { PortfolioShare } from '@/types/portfolios';

const IDS = new Set(['medio', 'lungo']);
const split = (medio: number, lungo: number): PortfolioShare[] => [
  { portfolioId: 'medio', percent: medio },
  { portfolioId: 'lungo', percent: lungo },
];

let sequence = 0;
function trade(type: AssetTransactionType, quantity: number, day: number, portfolioShares?: PortfolioShare[], assetId = 'etf'): AssetTransaction {
  const date = new Date(2026, 0, day, 12);
  return { id: `t${++sequence}`, userId: 'u', assetId, type, date, quantity, pricePerUnit: 100, priceEur: 100, createdAt: date, updatedAt: date, ...(portfolioShares ? { portfolioShares } : {}) };
}
const asset = (over: Partial<Asset> = {}): Asset => ({ id: 'etf', userId: 'u', type: 'etf', assetClass: 'equity', name: 'ETF', ticker: 'ETF', currency: 'EUR', quantity: 20, currentPrice: 100, averageCost: 80, ...over }) as Asset;

describe('portfolioQuantities', () => {
  it('splits a purchase 30/70', () => {
    const { units, total } = portfolioQuantities([trade('buy', 20, 1, split(30, 70))], IDS);
    expect(units).toEqual({ medio: 6, lungo: 14, [OUTSIDE]: 0 });
    expect(total).toBe(20);
  });

  it('leaves outside what nobody claims, and a portfolio that no longer exists', () => {
    const { units } = portfolioQuantities([trade('buy', 10, 1, [{ portfolioId: 'medio', percent: 40 }]), trade('buy', 10, 2, [{ portfolioId: 'deleted', percent: 100 }])], IDS);
    expect(units).toEqual({ medio: 4, [OUTSIDE]: 16 });
  });

  it('takes an assigned sale from the portfolios it names', () => {
    // 6 and 14; sells 5: 40% = 2 from medio, 60% = 3 from lungo.
    const { units } = portfolioQuantities([trade('buy', 20, 1, split(30, 70)), trade('sell', 5, 2, split(40, 60))], IDS);
    expect(units.medio).toBeCloseTo(4);
    expect(units.lungo).toBeCloseTo(11);
  });

  it('takes an unassigned sale from everyone in proportion', () => {
    const { units } = portfolioQuantities([trade('buy', 20, 1, split(30, 70)), trade('sell', 10, 2)], IDS);
    expect(units.medio).toBeCloseTo(3);
    expect(units.lungo).toBeCloseTo(7);
  });

  it('rescales every quota on a correction', () => {
    const { units } = portfolioQuantities([trade('buy', 20, 1, split(30, 70)), trade('adjustment', 40, 2)], IDS);
    expect(units.medio).toBeCloseTo(12);
    expect(units.lungo).toBeCloseTo(28);
  });

  it('keeps the total right and says it when a sale takes more than a portfolio has', () => {
    const sale = trade('sell', 10, 2, split(100, 0));
    const result = portfolioQuantities([trade('buy', 20, 1, split(30, 70)), sale], IDS);
    expect(result.total).toBeCloseTo(10);
    expect(result.units.medio).toBeCloseTo(0);
    expect(result.units.lungo).toBeCloseTo(10);
    expect(result.oversoldTransactionIds).toEqual([sale.id]);
  });

  it('reads the ledger in date order, whatever order it arrives in', () => {
    const buy = trade('buy', 20, 1, split(30, 70));
    const sell = trade('sell', 5, 2, split(40, 60));
    expect(portfolioQuantities([sell, buy], IDS).units.medio).toBeCloseTo(4);
  });
});

describe('a new sale', () => {
  const held = portfolioQuantities([trade('buy', 20, 1, split(30, 70))], IDS);

  it('proposes the quotas held', () => {
    expect(proposeSellShares(held)).toEqual(split(30, 70));
  });

  it('is refused past what the portfolio holds', () => {
    expect(findOversold(held, 10, split(100, 0))).toEqual({ portfolioId: 'medio', wanted: 10, held: 6 });
    expect(findOversold(held, 6, split(100, 0))).toBeNull();
    // Half assigned to lungo, half to nobody: outside holds nothing.
    expect(findOversold(held, 4, [{ portfolioId: 'lungo', percent: 50 }])).toEqual({ portfolioId: OUTSIDE, wanted: 2, held: 0 });
    // Without a split the sale follows the quotas: never refused.
    expect(findOversold(held, 20, [])).toBeNull();
  });
});

describe('buildPortfolioSplit', () => {
  const portfolioIds = ['medio', 'lungo'];

  it('cuts quantity and debt, keeps the whole instrument’s average cost, and always adds up', () => {
    const assets = [asset(), asset({ id: 'casa', type: 'realestate', assetClass: 'realestate', quantity: 1, currentPrice: 200000, outstandingDebt: 50000 })];
    const result = buildPortfolioSplit({
      assets,
      transactions: [trade('buy', 20, 1, split(30, 70))],
      assignments: [{ assetId: 'casa', portfolioId: 'lungo', slice: { percent: 40 } }],
      portfolioIds,
    });
    const medio = assetsForPortfolio(assets, result, 'medio');
    expect(medio).toHaveLength(1);
    expect(medio[0]).toMatchObject({ quantity: 6, averageCost: 80 });
    const lungo = assetsForPortfolio(assets, result, 'lungo');
    expect(lungo.map((a) => a.quantity)).toEqual([14, 0.4]);
    expect(lungo[1].outstandingDebt).toBe(20000);
    for (const item of assets) {
      const parts = Object.values(result.fractions.get(item.id)!).reduce((sum, value) => sum + value, 0);
      expect(parts).toBeCloseTo(1, 12);
    }
  });

  it('assigns part of an account in euro, and rescales when the balance falls below it', () => {
    const account = asset({ id: 'conto', type: 'cash', assetClass: 'cash', quantity: 10000, currentPrice: 1 });
    const assignments = [
      { assetId: 'conto', portfolioId: 'medio', slice: { units: 4000 } },
      { assetId: 'conto', portfolioId: 'lungo', slice: { units: 4000 } },
    ];
    const full = buildPortfolioSplit({ assets: [account], transactions: [], assignments, portfolioIds });
    expect(full.fractions.get('conto')).toEqual({ medio: 0.4, lungo: 0.4, [OUTSIDE]: expect.closeTo(0.2) });
    const low = buildPortfolioSplit({ assets: [{ ...account, quantity: 6000 }], transactions: [], assignments, portfolioIds });
    expect(low.fractions.get('conto')).toEqual({ medio: 0.5, lungo: 0.5, [OUTSIDE]: 0 });
  });

  it('lists the purchases still to assign, never the sales nor a closed position', () => {
    const open = trade('buy', 5, 1);
    const result = buildPortfolioSplit({
      assets: [asset(), asset({ id: 'chiuso', quantity: 0 })],
      transactions: [open, trade('buy', 20, 2, split(30, 70)), trade('sell', 1, 3), trade('buy', 3, 1, undefined, 'chiuso'), trade('sell', 3, 2, undefined, 'chiuso')],
      assignments: [],
      portfolioIds,
    });
    expect(result.unassignedTrades.map((t) => t.id)).toEqual([open.id]);
  });

  it('puts a loan where the house it pays for is', () => {
    const assets = [
      asset({ id: 'casa', type: 'realestate', assetClass: 'realestate', quantity: 1 }),
      asset({ id: 'mutuo', type: 'loan', assetClass: 'realestate', quantity: 50000, financedAssetId: 'casa' }),
    ];
    const result = buildPortfolioSplit({ assets, transactions: [], assignments: [{ assetId: 'casa', portfolioId: 'lungo', slice: { percent: 100 } }], portfolioIds });
    expect(assetsForPortfolio(assets, result, 'lungo').map((a) => a.id)).toEqual(['casa', 'mutuo']);
  });
});
