import { describe, expect, it } from 'vitest';
import { summarizeYearInvestments } from '@/lib/utils/yearInvestments';
import { describeYearNet, describeYearOperations } from '@/lib/utils/yearInvestmentsNarrative';
import { narrativeToText } from '@/lib/utils/narrative';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';

const asset = (id: string, assetClass: string, extra: Partial<Asset> = {}) => ({ id, name: id, assetClass, ...extra }) as Asset;
const trade = (id: string, assetId: string, quantity: number, extra: Partial<AssetTransaction> = {}) =>
  ({ id, assetId, type: 'buy', quantity, priceEur: 100, date: new Date('2026-03-10T12:00:00Z'), ...extra }) as AssetTransaction;

const ASSETS = [asset('azioni', 'equity'), asset('oro', 'commodity'), asset('misto', 'equity', { composition: [{ assetClass: 'equity', percentage: 60 }, { assetClass: 'bonds', percentage: 40 }] } as Partial<Asset>)];
const PORTFOLIOS = [{ id: 'm', name: 'Medio' }, { id: 'l', name: 'Lungo' }];

describe('summarizeYearInvestments', () => {
  it('counts the purchases of the Italian year, fees in, by class in the fixed order', () => {
    const result = summarizeYearInvestments(
      [
        trade('1', 'oro', 5),
        trade('2', 'azioni', 10, { fees: 20 }),
        trade('3', 'misto', 10),
        // 23:30 UTC on 31 December 2025 is already 2026 in Italy; a year later it is already 2027.
        trade('4', 'azioni', 1, { date: new Date('2025-12-31T23:30:00Z') }),
        trade('5', 'azioni', 50, { date: new Date('2026-12-31T23:30:00Z') }),
      ],
      ASSETS, [], 2026,
    )!;
    expect(result.bought).toBe(2620); // 500 + 1.020 + 1.000 + 100
    expect(result.buyCount).toBe(4);
    expect(result.classes.map((c) => [c.label, c.value])).toEqual([['Azioni', 1720], ['Obbligazioni', 400], ['Materie Prime', 500]]);
    expect(result.classes.reduce((sum, c) => sum + c.pct, 0)).toBeCloseTo(100, 9);
    expect(result.portfolios).toEqual([]);
  });

  it('opening positions and corrections are no purchase; an account without trades has no tile', () => {
    const silent = [trade('1', 'oro', 5, { isBaseline: true }), trade('2', 'oro', 9, { type: 'adjustment' })];
    expect(summarizeYearInvestments(silent, ASSETS, [], 2026)).toBeNull();
    const old = summarizeYearInvestments([...silent, trade('3', 'oro', 5, { date: new Date('2025-05-05T12:00:00Z') })], ASSETS, [], 2026)!;
    expect([old.bought, old.buyCount, old.classes]).toEqual([0, 0, []]);
    expect(narrativeToText(describeYearOperations(old))).toBe('Nessuna operazione sui titoli nel 2026, finora.');
  });

  it('divides each purchase among the portfolios, and the rows add up to the total', () => {
    const result = summarizeYearInvestments(
      [
        trade('1', 'azioni', 20, { portfolioShares: [{ portfolioId: 'm', percent: 30 }, { portfolioId: 'l', percent: 70 }] }),
        trade('2', 'oro', 10, { portfolioShares: [{ portfolioId: 'm', percent: 50 }, { portfolioId: 'cancellato', percent: 50 }] }),
      ],
      ASSETS, PORTFOLIOS, 2026,
    )!;
    expect(result.portfolios.map((row) => [row.name, row.bought, row.buyCount])).toEqual([['Medio', 1100, 2], ['Lungo', 1400, 1], ['Fuori dai portafogli', 500, 1]]);
    expect(result.portfolios[0].classes.map((c) => [c.label, c.value])).toEqual([['Azioni', 600], ['Materie Prime', 500]]);
    expect(result.portfolios.reduce((sum, row) => sum + row.bought, 0)).toBe(result.bought);
  });

  it('a portfolio with no purchase stays in the list; nothing outside, no outside row', () => {
    const result = summarizeYearInvestments([trade('1', 'oro', 10, { portfolioShares: [{ portfolioId: 'm', percent: 100 }] })], ASSETS, PORTFOLIOS, 2026)!;
    expect(result.portfolios.map((row) => [row.name, row.bought])).toEqual([['Medio', 1000], ['Lungo', 0]]);
  });

  it('sales are not taken from the purchases: the net is said apart', () => {
    const result = summarizeYearInvestments([trade('1', 'azioni', 20), trade('2', 'oro', 5, { type: 'sell', fees: 10 })], ASSETS, [], 2026)!;
    expect([result.bought, result.sold, result.sellCount]).toEqual([2000, 490, 1]);
    expect(narrativeToText(describeYearOperations(result))).toBe('2 operazioni sui titoli: 1 acquisto e 1 vendita.');
    expect(describeYearNet(result).replace(/\s/g, ' ')).toBe('Acquisti, commissioni comprese. Dalle vendite 490 €: al netto 1.510 € investiti.');
  });

  it('the purchase of an instrument deleted since still counts', () => {
    const result = summarizeYearInvestments([trade('1', 'sparito', 3)], ASSETS, [], 2026)!;
    expect(result.classes.map((c) => [c.label, c.value])).toEqual([['Strumenti eliminati', 300]]);
  });
});
