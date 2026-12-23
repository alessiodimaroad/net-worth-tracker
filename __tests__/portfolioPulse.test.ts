import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: {}, db: {} }));

import { narrativeToText } from '@/lib/utils/narrative';
import { buildPortfolioPulse, type PortfolioPulseRow } from '@/lib/utils/portfolioPulse';
import { answerPortfolioPulse, describePortfolioPulse, describePulseRow } from '@/lib/utils/portfolioPulseNarrative';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfoliosDocument } from '@/types/portfolios';

const NOW = new Date(2026, 11, 20, 12);
const etf = (quantity: number, currentPrice: number): Asset =>
  ({ id: 'x', userId: 'u', ticker: 'X', name: 'X', type: 'etf', assetClass: 'equity', currency: 'EUR', quantity, currentPrice }) as Asset;
const cash = (amount: number): Asset =>
  ({ id: 'c', userId: 'u', ticker: '', name: 'Conto', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: amount, currentPrice: 1 }) as Asset;
const snap = (month: number, price: number): MonthlySnapshot =>
  ({ userId: 'u', year: 2026, month, createdAt: new Date(2026, month, 0, 18), byAsset: [{ assetId: 'x', ticker: 'X', name: 'X', quantity: 1, price, totalValue: price }] }) as MonthlySnapshot;
const SPLIT = [{ portfolioId: 'm', percent: 30 }, { portfolioId: 'l', percent: 70 }];
const buy = (month: number, quantity: number, priceEur: number, portfolioShares: AssetTransaction['portfolioShares'] = SPLIT): AssetTransaction => {
  const date = new Date(2026, month - 1, 5, 12);
  return { id: `t${month}`, userId: 'u', assetId: 'x', type: 'buy', date, quantity, pricePerUnit: priceEur, priceEur, portfolioShares, createdAt: date, updatedAt: date };
};
const portfolio = (id: string, name: string) => ({ id, name, createdAt: '', lines: [{ assetClass: 'equity' as const, percent: 100 }] });
const DOCUMENT = { portfolios: [portfolio('m', 'Medio'), portfolio('l', 'Lungo')], assignments: [] } as unknown as PortfoliosDocument;
const build = (over: Partial<Parameters<typeof buildPortfolioPulse>[0]> = {}) =>
  buildPortfolioPulse({ document: DOCUMENT, assets: [etf(20, 110)], snapshots: [snap(9, 90), snap(10, 100), snap(11, 105)], transactions: [buy(10, 20, 100)], dividends: [], now: NOW, ...over });

describe('buildPortfolioPulse', () => {
  it('does not exist without portfolios', () => {
    expect(build({ document: { portfolios: [], assignments: [] } })).toBeNull();
  });

  it('gives each its value and its gain at the price of today, not of the last snapshot', () => {
    // 20 × 100 € split 30/70, today 110 €: 660 and 1.540, +60 and +140, +10% each.
    const { rows } = build()!;
    expect(rows.map((row) => [row.id, Math.round(row.value), Math.round(row.gain!), row.returnPct!.toFixed(6)])).toEqual([['m', 660, 60, '10.000000'], ['l', 1540, 140, '10.000000']]);
    expect(rows[0]).toMatchObject({ status: 'in linea', from: { year: 2026, month: 10 }, until: null });
  });

  it('ignores the running month\'s snapshot: today replaces it', () => {
    expect(build({ snapshots: [snap(9, 90), snap(10, 100), snap(11, 105), snap(12, 500)] })).toEqual(build());
  });

  it('measures from the first purchase when no month was ever saved', () => {
    const { rows } = build({ snapshots: [], transactions: [buy(12, 20, 100)] })!;
    expect(rows.map((row) => Math.round(row.gain!))).toEqual([60, 140]);
  });

  it('measures old purchases on their cost, with no month saved or only one after them', () => {
    // 10 × 100 € in March and 10 × 104 € in July = 2.040 €, today 2.200 €: +160 €, 48 and 112.
    const transactions = [buy(3, 10, 100), buy(7, 10, 104)];
    for (const snapshots of [[], [snap(12, 108)], [snap(11, 108)]]) {
      const { rows } = build({ snapshots, transactions })!;
      expect(rows.map((row) => Math.round(row.gain!))).toEqual([48, 112]);
      expect(rows[0].from).toEqual({ year: 2026, month: 3 });
    }
    expect(build({ snapshots: [], transactions })!.rows[0].returnPct).toBeCloseTo((160 / 2040) * 100, 9);
  });

  it('claims no gain without a price today and with none saved', () => {
    expect(build({ assets: [etf(20, 0), cash(1)], snapshots: [] })!.rows[0]).toMatchObject({ gain: null, returnPct: null, from: null });
  });

  it('counts a gross dividend, and says nothing when the dividends were not read', () => {
    const dividend = { assetId: 'x', paymentDate: new Date(2026, 10, 20, 12), exDate: new Date(2026, 10, 15, 12), grossAmount: 100, netAmount: 74 } as DividendReceipt;
    expect(build({ dividends: [dividend] })!.rows.map((row) => Math.round(row.gain!))).toEqual([90, 210]);
    expect(build({ dividends: null })!.rows.map((row) => row.gain)).toEqual([null, null]);
  });

  it('says until when, with no price today', () => {
    const { rows } = build({ assets: [etf(20, 0), cash(1)] })!;
    expect(rows[0].until).toEqual({ year: 2026, month: 11 });
  });

  it('puts what nobody claims last, without a status, and only when it is worth something', () => {
    const { rows } = build({ assets: [etf(20, 110), cash(500)] })!;
    expect(rows.map((row) => row.id)).toEqual(['m', 'l', OUTSIDE]);
    expect(rows[2]).toMatchObject({ value: 500, status: null, gain: null });
  });

  it('stores no undefined: Firestore would refuse the summary', () => {
    expect(JSON.stringify(build())).toBe(JSON.stringify(build(), (_key, value) => { if (value === undefined) throw new Error('undefined'); return value; }));
  });
});

describe('the words', () => {
  const row = (name: string, gain: number | null, over: Partial<PortfolioPulseRow> = {}): PortfolioPulseRow =>
    ({ id: name, name, value: 1000, status: 'in linea', gain, returnPct: gain === null ? null : gain / 10, from: { year: 2026, month: 3 }, until: null, ...over });
  const say = (...rows: PortfolioPulseRow[]) => narrativeToText(describePortfolioPulse({ rows })).replace(/\u00a0/g, ' ');

  it('names who gains and who loses', () => {
    expect(say(row('Medio', 1728), row('Lungo', -320))).toBe('Medio guadagna 1.728 €, Lungo perde 320 €.');
    expect(say(row('Medio', 0.3))).toBe('Medio è in pari.');
    expect(say(row('Medio', 0.3), row('Lungo', 50))).toBe('Medio è in pari, Lungo guadagna 50 €.');
    expect(say(row('Medio', null))).toContain('almeno un acquisto');
  });

  it('counts them past two, what is outside left out', () => {
    expect(say(row('A', 100), row('B', -40), row('C', 10), row('Fuori', 900, { status: null }))).toBe('2 portafogli su 3 in guadagno, +70 € in tutto.');
  });

  it('answers the closed row and describes each row', () => {
    expect(narrativeToText(answerPortfolioPulse({ rows: [row('A', 100), row('B', -40)] })!).replace(/\u00a0/g, ' ')).toBe('+60 €');
    expect(answerPortfolioPulse({ rows: [row('A', null)] })).toBeNull();
    expect(describePulseRow(row('A', 1))).toBe('in linea · da mar 2026');
    expect(describePulseRow(row('A', 1, { until: { year: 2026, month: 11 } }))).toBe('in linea · da mar 2026 · fino a nov 2026, poi manca un prezzo');
  });
});
