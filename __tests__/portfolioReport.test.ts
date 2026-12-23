import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: {}, db: {} }));

import { buildPortfolioReport } from '@/lib/utils/portfolioReport';
import { formatPortfolioReport } from '@/lib/utils/portfolioReportText';
import { buildPortfolioVerdict, buildTotalVerdict, describeOrders } from '@/lib/utils/portfolioNarrative';
import { describeShares } from '@/lib/utils/portfolioShareNarrative';
import { buildPortfolioBalance } from '@/lib/utils/portfolioBalance';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Portfolio, PortfoliosDocument } from '@/types/portfolios';

const asset = (id: string, over: Partial<Asset>): Asset => ({ id, userId: 'u', name: id, ticker: id, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 0, currentPrice: 100, ...over }) as Asset;
const portfolio = (id: string, name: string, over: Partial<Portfolio> = {}): Portfolio =>
  ({ id, name, horizon: 'long', inNetWorth: true, lines: [{ assetClass: 'equity', percent: 90 }, { assetClass: 'commodity', percent: 10 }], ...over }) as Portfolio;
const buy = (id: string, assetId: string, quantity: number, month: number, shares?: Array<{ portfolioId: string; percent: number }>): AssetTransaction =>
  ({ id, assetId, type: 'buy', date: new Date(2026, month, 5, 12), quantity, pricePerUnit: 100, priceEur: 100, portfolioShares: shares, createdAt: new Date(2026, month, 5) }) as unknown as AssetTransaction;

const assets = [asset('azioni', { quantity: 10 }), asset('oro', { quantity: 10, assetClass: 'commodity' }), asset('conto', { type: 'cash', assetClass: 'cash', quantity: 500, currentPrice: 1 })];
const document: PortfoliosDocument = { portfolios: [portfolio('l', 'Lungo termine', { cashView: 'included' })], assignments: [] };
const all = [{ portfolioId: 'l', percent: 100 }];

describe('buildPortfolioReport', () => {
  it('is null without portfolios, so every reader keeps what it said', () => {
    expect(buildPortfolioReport({ document: { portfolios: [], assignments: [] }, assets, transactions: [] })).toBeNull();
  });

  it('says one row per portfolio on its own target, and what is outside', () => {
    const report = buildPortfolioReport({ document, assets, transactions: [buy('a', 'azioni', 10, 0, all), buy('b', 'oro', 10, 0)] })!;
    // All the 1.000 € of equities are in it, the gold and the account are not: 100% against 90%.
    expect(report).toMatchObject({ outsideValue: 1500, rows: [{ name: 'Lungo termine', value: 1000, status: '2 voci fuori soglia' }] });
    expect(report.rows[0].lines[0]).toMatchObject({ currentPct: 100, targetPct: 90, offTarget: true });
    const text = formatPortfolioReport(report).join('\n');
    expect(text).toContain('NON ha un target');
    expect(text).toContain('Fuori dai portafogli: 1.500');
    // The name is not said twice when it is the horizon's own.
    expect(text).not.toContain('(Lungo termine)');
  });

  it('reads the ledger up to the end of its period', () => {
    const report = buildPortfolioReport({ document, assets, transactions: [buy('a', 'azioni', 5, 0), buy('b', 'azioni', 5, 5, all)], until: new Date(2026, 1, 28) })!;
    expect(report.rows[0].status).toBe('vuoto');
  });
});

describe('the words', () => {
  it('judge a portfolio, never the total', () => {
    const only = portfolio('l', 'Lungo termine');
    const balance = buildPortfolioBalance({ assets: [assets[0]], portfolio: only, cashView: 'separate', valueOf: (a) => a.quantity * a.currentPrice });
    expect(buildPortfolioVerdict(only, balance, { absolutePp: 5, relativePct: 25 } as never).tone).toBe('warning');
    const total = buildTotalVerdict({ rows: [{ name: 'Lungo termine', value: 1000 }], outsideValue: 500, unassignedCount: 1 });
    expect(total.tone).toBe('neutral');
    expect(total.headline).toBe('1.500 € in 1 portafoglio'.replace(' €', '\u00a0€'));
  });

  it('say what the orders need or leave, since only what is past its band moves', () => {
    const orders = (buy: number, sell: number) => ({ orders: [{ action: 'COMPRA', amount: buy }, { action: 'VENDI', amount: sell }], saleTax: null }) as never;
    const text = (buy: number, sell: number) => describeOrders(orders(buy, sell), 'rebalance', true, 0, 5000).map((part) => part.text).join('').replaceAll('\u00a0', ' ');
    expect(text(4800, 3000)).toContain('Servono 1.800 € oltre a ciò che vendi: qui hai 5.000 € di liquidità.');
    expect(text(1000, 3000)).toContain('Avanzano 2.000 €, che restano in liquidità.');
    expect(text(3000, 3000)).toBe('Per riportare al target le voci fuori soglia.');
  });

  it('say where a trade went', () => {
    const two = [{ id: 'm', name: 'Medio' }, { id: 'l', name: 'Lungo' }];
    expect(describeShares([{ portfolioId: 'm', percent: 30 }, { portfolioId: 'l', percent: 70 }], two)).toBe('Medio 30% · Lungo 70%');
    expect(describeShares([{ portfolioId: 'm', percent: 30 }], two)).toBe('Medio 30% · fuori 70%');
    expect(describeShares([{ portfolioId: 'm', percent: 100 }], two)).toBe('Medio');
    expect(describeShares(undefined, two)).toBe('Fuori dai portafogli');
    expect(describeShares([{ portfolioId: 'gone', percent: 100 }], two)).toBe('Fuori dai portafogli');
  });
});
