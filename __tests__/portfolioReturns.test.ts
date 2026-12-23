import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: {}, db: {} }));

import { answerPortfolioReturns, describePortfolioReturns, describeReturnCoverage, namePortfolioReturns } from '@/lib/utils/portfolioReturnsNarrative';
import { measurePortfolioReturns, type PortfolioReturnsInput } from '@/lib/utils/portfolioReturns';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import type { MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';

const NOW = new Date(2026, 11, 20, 12);
const M = [{ portfolioId: 'm', percent: 100 }];

let serial = 0;
const trade = (type: AssetTransaction['type'], month: number, day: number, quantity: number, priceEur: number, over: Partial<AssetTransaction> = {}): AssetTransaction => {
  serial += 1;
  const date = new Date(2026, month - 1, day, 12);
  return { id: `t${serial}`, userId: 'u', assetId: 'x', type, date, quantity, pricePerUnit: priceEur, priceEur, portfolioShares: M, createdAt: date, updatedAt: date, ...over };
};
/** One snapshot: euro price per asset. The quantity saved is irrelevant to the measure, so it is always 1. */
const snap = (month: number, prices: Record<string, number>, over: Partial<MonthlySnapshot> = {}): MonthlySnapshot =>
  ({
    userId: 'u', year: 2026, month, createdAt: new Date(2026, month, 0, 18),
    byAsset: Object.entries(prices).map(([assetId, price]) => ({ assetId, ticker: assetId, name: assetId, quantity: 1, price, totalValue: price })),
    ...over,
  }) as MonthlySnapshot;
const measure = (input: Partial<PortfolioReturnsInput>) =>
  measurePortfolioReturns({
    portfolioIds: ['m', 'l'], assetIds: new Set(['x', 'y']), snapshots: [], transactions: [], dividends: [],
    from: { year: 2026, month: 1 }, to: { year: 2026, month: 12 }, now: NOW, ...input,
  });
const only = (input: Partial<PortfolioReturnsInput>) => {
  const rows = measure(input);
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe('measurePortfolioReturns', () => {
  it('opens with the first purchase and chains the months', () => {
    // 10 × 100 = 1.000 → 1.100 (+10%) → 1.210 (+10%): +21%, 210 €.
    const row = only({ transactions: [trade('buy', 3, 5, 10, 100)], snapshots: [snap(2, { x: 90 }), snap(3, { x: 110 }), snap(4, { x: 121 })] });
    expect(row.returnPct).toBeCloseTo(21, 9);
    expect(row.gain).toBeCloseTo(210, 9);
    expect(row).toMatchObject({ portfolioId: 'm', from: { year: 2026, month: 3 }, to: { year: 2026, month: 4 }, joinedMonths: 0, startsLate: false, endsEarly: false });
    expect(row.series.map((point) => Math.round(point.index))).toEqual([100, 110, 121]);
  });

  it('gives a divided purchase to each by its share, same return', () => {
    // 20 × 100, 30/70: 6 and 14 units, +10 € each.
    const rows = measure({
      transactions: [trade('buy', 3, 5, 20, 100, { portfolioShares: [{ portfolioId: 'm', percent: 30 }, { portfolioId: 'l', percent: 70 }] })],
      snapshots: [snap(3, { x: 110 })],
    });
    expect(rows.map((row) => [row.portfolioId, Math.round(row.gain), Math.round(row.returnPct!)])).toEqual([['m', 60, 10], ['l', 140, 10]]);
  });

  it('does not read a purchase as a return', () => {
    // 1.000 € held, 1.000 € bought at the same price: 0%.
    const row = only({ transactions: [trade('buy', 1, 5, 10, 100), trade('buy', 2, 5, 10, 100)], snapshots: [snap(1, { x: 100 }), snap(2, { x: 100 })] });
    expect(row.returnPct).toBeCloseTo(0, 9);
    expect(row.gain).toBeCloseTo(0, 9);
  });

  it('weighs money in for half the period, as Rendimenti does', () => {
    // 1.000 held at 100, 10 more bought at 100, then 110: gain 200 on 1.000 + 500.
    const row = only({ from: { year: 2026, month: 2 }, transactions: [trade('buy', 1, 5, 10, 100), trade('buy', 2, 5, 10, 100)], snapshots: [snap(1, { x: 100 }), snap(2, { x: 110 })] });
    expect(row.returnPct).toBeCloseTo((200 / 1500) * 100, 9);
  });

  it('measures a portfolio sold entirely on what it held', () => {
    // 1.000 € sold for 1.050 € net of 10 € of fees: 5%, not 10%.
    const row = only({ from: { year: 2026, month: 2 }, transactions: [trade('buy', 1, 5, 10, 100), trade('sell', 2, 10, 10, 106, { fees: 10 })], snapshots: [snap(1, { x: 100 }), snap(2, { y: 1 }), snap(3, { y: 1 })] });
    expect(row.returnPct).toBeCloseTo(5, 9);
    expect(row.gain).toBeCloseTo(50, 9);
    expect(row.endsEarly).toBe(false);
  });

  it('counts the fee of a purchase as a cost', () => {
    const row = only({ transactions: [trade('buy', 1, 5, 10, 100, { fees: 10 })], snapshots: [snap(1, { x: 101 })] });
    expect(row.gain).toBeCloseTo(0, 9);
  });

  it('counts a gross dividend for whoever held the instrument before the ex-date', () => {
    const dividend: DividendReceipt = { assetId: 'x', exDate: new Date(2026, 1, 10, 12), paymentDate: new Date(2026, 1, 20, 12), netAmount: 14.8, grossAmount: 20 };
    const rows = measure({
      from: { year: 2026, month: 2 },
      // The long-term one buys between the ex-date and the payment: nothing of it is its own.
      transactions: [trade('buy', 1, 5, 10, 100), trade('buy', 2, 15, 10, 100, { portfolioShares: [{ portfolioId: 'l', percent: 100 }] })],
      snapshots: [snap(1, { x: 100 }), snap(2, { x: 100 })],
      dividends: [dividend],
    });
    expect(rows.map((row) => [row.portfolioId, Math.round(row.gain)])).toEqual([['m', 20], ['l', 0]]);
    expect(rows[0].returnPct).toBeCloseTo(2, 9);
  });

  it('leaves out a dividend not yet paid', () => {
    const dividend: DividendReceipt = { assetId: 'x', exDate: new Date(2026, 1, 10, 12), paymentDate: new Date(2026, 2, 5, 12), netAmount: 20, grossAmount: 20 };
    expect(only({ transactions: [trade('buy', 1, 5, 10, 100)], snapshots: [snap(1, { x: 100 }), snap(2, { x: 100 })], dividends: [dividend] }).gain).toBeCloseTo(0, 9);
  });

  it('joins a month where a price is missing to the next one that has them all', () => {
    const row = only({
      transactions: [trade('buy', 1, 5, 10, 100), trade('buy', 1, 5, 10, 100, { assetId: 'y' })],
      snapshots: [snap(1, { x: 100, y: 100 }), snap(2, { x: 500 }), snap(3, { x: 110, y: 110 })],
    });
    expect(row.returnPct).toBeCloseTo(10, 9);
    expect(row.gain).toBeCloseTo(200, 9);
    expect(row.joinedMonths).toBe(1);
  });

  it('says where the measure stops when the last price is missing', () => {
    const row = only({ transactions: [trade('buy', 1, 5, 10, 100)], snapshots: [snap(1, { x: 100 }), snap(2, { x: 110 }), snap(3, { y: 5 })] });
    expect(row).toMatchObject({ endsEarly: true, to: { year: 2026, month: 2 } });
    expect(row.returnPct).toBeCloseTo(10, 9);
  });

  it('starts from the first month with every price when the period opens without', () => {
    const row = only({ from: { year: 2026, month: 3 }, transactions: [trade('buy', 1, 5, 10, 100)], snapshots: [snap(3, { x: 200 }), snap(4, { x: 220 })] });
    expect(row).toMatchObject({ startsLate: true, from: { year: 2026, month: 4 } });
    // Never the 100 → 200 of before the period.
    expect(row.returnPct).toBeCloseTo(10, 9);
  });

  it('brings in an opening position at the closing price, and never moves money for a correction', () => {
    const row = only({
      transactions: [trade('buy', 1, 5, 10, 40, { isBaseline: true }), trade('adjustment', 2, 5, 20, 0)],
      // A 2:1 split in February: twice the units at half the price.
      snapshots: [snap(1, { x: 100 }), snap(2, { x: 50 }), snap(3, { x: 55 })],
    });
    expect(row.returnPct).toBeCloseTo(10, 9);
    expect(row.gain).toBeCloseTo(100, 9);
  });

  it('lets a deleted instrument leave at its last price', () => {
    const row = only({
      assetIds: new Set(['y']),
      transactions: [trade('buy', 1, 5, 10, 100), trade('buy', 1, 5, 10, 100, { assetId: 'y' })],
      snapshots: [snap(1, { x: 100, y: 100 }), snap(2, { x: 110, y: 100 }), snap(3, { y: 110 })],
    });
    // February +100 on 2.000; March +100 on the 1.000 left.
    expect(row.gain).toBeCloseTo(200, 9);
    expect(row.endsEarly).toBe(false);
    expect(row.returnPct).toBeCloseTo((1.05 * (1 + 100 / 2100) - 1) * 100, 9);
  });

  it('stops the running month at the day it was photographed', () => {
    // Snapshot of December written on the 10th; the purchase of the 15th is not in it yet.
    const row = only({
      transactions: [trade('buy', 11, 5, 10, 100), trade('buy', 12, 15, 10, 100)],
      snapshots: [snap(11, { x: 100 }), snap(12, { x: 110 }, { createdAt: new Date(2026, 11, 10, 18) })],
    });
    expect(row.gain).toBeCloseTo(100, 9);
  });

  it('adds up: portfolios and outside make the whole gain; an assignment moves the past, not the total', () => {
    const snapshots = [snap(1, { x: 100 }), snap(2, { x: 130 })];
    const gains = (shares?: AssetTransaction['portfolioShares']) => measure({ transactions: [trade('buy', 1, 5, 10, 100, { portfolioShares: shares })], snapshots });
    expect(gains(undefined).map((row) => [row.portfolioId, Math.round(row.gain)])).toEqual([[OUTSIDE, 300]]);
    expect(gains([{ portfolioId: 'm', percent: 40 }]).map((row) => [row.portfolioId, Math.round(row.gain)])).toEqual([['m', 120], [OUTSIDE, 180]]);
  });

  it('ignores test snapshots, and has nothing to say without trades or prices', () => {
    expect(measure({ transactions: [], snapshots: [snap(1, { x: 1 })] })).toEqual([]);
    expect(measure({ transactions: [trade('buy', 1, 5, 1, 1)], snapshots: [snap(1, { x: 1 }, { isDummy: true })] })).toEqual([]);
  });
});

describe('the words', () => {
  const text = (parts: Array<{ text: string }>) => parts.map((part) => part.text).join('');
  const row = (portfolioId: string, returnPct: number | null) => ({ portfolioId, returnPct, gain: 0, from: { year: 2026, month: 3 }, to: { year: 2026, month: 5 }, startsLate: false, endsEarly: false, joinedMonths: 0, series: [] });
  const names = [{ id: 'm', name: 'Medio' }, { id: 'l', name: 'Lungo' }, { id: 'z', name: 'Terzo' }];
  const say = (...rows: Array<ReturnType<typeof row>>) => text(describePortfolioReturns(namePortfolioReturns(rows, names)));

  it('compare the portfolios, never what is outside', () => {
    expect(say(row('m', 2.1), row('l', 5.2), row(OUTSIDE, 90))).toBe('Lungo ha reso di più: +5,2%, contro +2,1% di Medio.');
    expect(say(row('m', -1), row(OUTSIDE, 3))).toBe('Medio ha reso −1,0%.');
    expect(say(row('m', 1.01), row('l', 1.02))).toBe('Entrambi hanno reso +1,0%.');
    expect(say(row('m', 1), row('l', 3), row('z', -2))).toBe('Da +3,0% di Lungo a −2,0% di Terzo.');
    expect(say(row('m', null))).toBe('Nessun portafoglio ha un rendimento misurabile nel periodo.');
  });

  it('answer with the best one when it fits', () => {
    const answer = (name: string) => answerPortfolioReturns([{ ...row('m', 5.2), name }, { ...row('l', 1), name: 'Lungo' }])?.map((part) => part.text).join(' ') ?? null;
    expect(answer('Medio termine')).toBe('Medio termine +5,2%');
    expect(answer('Pensione integrativa dei figli')).toBeNull();
  });

  it('say what a figure does not cover', () => {
    const start = { year: 2026, month: 1 };
    expect(describeReturnCoverage(row('m', 1), { year: 2026, month: 3 })).toBeNull();
    expect(describeReturnCoverage(row('m', 1), start)).toBe('da mar 2026');
    expect(describeReturnCoverage({ ...row('m', 1), startsLate: true, joinedMonths: 2, endsEarly: true }, start)).toBe(
      'misurato da mar 2026, prima manca un prezzo · 2 mesi senza prezzi, uniti al successivo · fino a mag 2026, poi manca un prezzo'
    );
  });
});
