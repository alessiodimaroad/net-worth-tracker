import { describe, expect, it, vi } from 'vitest';
import { buildDistribution, buildPortfolioBalance, buildPortfolioOrders } from '@/lib/utils/portfolioBalance';
import { findModel, resolveModelLines } from '@/lib/utils/portfolioTargets';
import type { Asset } from '@/types/assets';
import type { CashView, Portfolio } from '@/types/portfolios';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));

const valueOf = (asset: Asset) => asset.quantity * asset.currentPrice;
/** One unit = 1 €, so a quantity reads as euro. */
const holding = (id: string, assetClass: string, subCategory: string | undefined, euro: number, over: Partial<Asset> = {}): Asset =>
  ({ id, userId: 'u', name: id, ticker: '', type: 'etf', assetClass, subCategory, currency: 'EUR', quantity: euro, currentPrice: 1, averageCost: 1, taxRate: 26, ...over }) as Asset;

const golden = { lines: resolveModelLines(findModel('golden-butterfly')!) };
/** 40.000 €: large 9.600 (24%), small 8.000, long 5.600 (14%), short 8.800 (22%), gold 8.000. */
const medium = [
  holding('large', 'equity', 'Large cap', 9600),
  holding('small', 'equity', 'Small cap value', 8000),
  holding('long', 'bonds', 'Obbligazioni lunghe', 5600),
  holding('short', 'bonds', 'Obbligazioni brevi', 8800),
  holding('gold', 'commodity', 'Gold', 8000),
];
const account = holding('conto', 'cash', undefined, 5000, { type: 'cash' });

const balanceOf = (assets: Asset[], portfolio: Pick<Portfolio, 'lines' | 'rebalanceRule' | 'cashTargetPct'> = golden, cashView: CashView = 'separate') =>
  buildPortfolioBalance({ assets, portfolio, cashView, valueOf });
const line = (balance: ReturnType<typeof balanceOf>, label: string) => balance.lines.find((item) => item.label === label)!;

describe('a Golden Butterfly', () => {
  it('buys the 2.400 € long bonds are missing', () => {
    const balance = balanceOf(medium);
    expect(line(balance, 'Obbligazioni lunghe')).toMatchObject({ currentPct: expect.closeTo(14), targetPct: 20, action: 'COMPRA', differenceValue: -2400 });
    // 24% and 22% are inside the 5/25 rule (band 5 points on a target of 20).
    expect(balance.offTarget.map((item) => item.label)).toEqual(['Obbligazioni lunghe']);
    const { orders, saleTax } = buildPortfolioOrders(balance, 'rebalance');
    expect(orders).toEqual([{ key: 'bonds:obbligazioni lunghe', label: 'Obbligazioni lunghe', action: 'COMPRA', amount: 2400, limited: false, legs: [{ key: 'long', label: 'long', amount: 2400 }] }]);
    expect(saleTax).toBeNull();
  });

  it('does not let short bonds cover for long ones', () => {
    // Bonds are 40% in all, on target as a class; 13% and 27% are not.
    const assets = medium.map((asset) => ({ long: { ...asset, quantity: 5200 }, short: { ...asset, quantity: 10800 }, large: { ...asset, quantity: 8000 } })[asset.id] ?? asset);
    expect(balanceOf(assets).offTarget.map((item) => [item.label, item.action])).toEqual([
      ['Obbligazioni lunghe', 'COMPRA'],
      ['Obbligazioni brevi', 'VENDI'],
    ]);
  });

  it('sells across the instruments of a line, with the tax', () => {
    // Large 16.000 of 40.000 = 40%, two ETFs 3:1; to 20% sells 8.000: 6.000 + 2.000. Cost is half the price.
    const assets = [
      holding('a', 'equity', 'Large cap', 12000, { averageCost: 0.5 }),
      holding('b', 'equity', 'Large cap', 4000, { averageCost: 0.5 }),
      holding('small', 'equity', 'Small cap value', 6000),
      holding('long', 'bonds', 'Obbligazioni lunghe', 6000),
      holding('short', 'bonds', 'Obbligazioni brevi', 6000),
      holding('gold', 'commodity', 'Gold', 6000),
    ];
    const balance = balanceOf(assets);
    const { orders, saleTax } = buildPortfolioOrders(balance, 'rebalance');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ action: 'VENDI', amount: 8000 });
    expect(orders[0].legs.map((leg) => leg.amount)).toEqual([6000, 2000]);
    // Gain 4.000 at 26%.
    expect(saleTax).toMatchObject({ gross: 8000, tax: 1040, net: 6960 });
  });

  it('never sells what is frozen', () => {
    const assets = medium.map((asset) => (asset.id === 'large' ? { ...asset, quantity: 30000, allocationRole: 'frozen' as const } : asset));
    const order = buildPortfolioOrders(balanceOf(assets), 'rebalance').orders.find((item) => item.action === 'VENDI')!;
    expect(order).toMatchObject({ amount: 0, limited: true });
  });

  it('shows an unclassified instrument and suspends the orders', () => {
    const balance = balanceOf([...medium, holding('mondo', 'equity', 'World', 4000), holding('senza', 'equity', undefined, 1000)]);
    expect(balance.unclassified.value).toBe(5000);
    expect(balance.unclassified.holdings.map((item) => item.label)).toEqual(['mondo', 'senza']);
    expect(balance.canOrder).toBe(false);
    expect(balance.offTarget).toEqual([]);
    expect(buildPortfolioOrders(balance, 'rebalance').orders).toEqual([]);
  });

  it('counts a class the target does not name, with target zero', () => {
    const balance = balanceOf([...medium, holding('btc', 'crypto', undefined, 4000, { type: 'crypto' })]);
    expect(line(balance, 'Criptovalute')).toMatchObject({ kind: 'untargeted', targetPct: 0, action: 'VENDI', differenceValue: 4000 });
  });
});

describe('the band', () => {
  it('keeps a line exactly on its edge inside', () => {
    // 5/25 on a target of 20 = 5 points: 25% and 15% are still in line.
    const assets = medium.map((asset) => ({ ...asset, quantity: { large: 10000, small: 8000, long: 6000, short: 8000, gold: 8000 }[asset.id]! }));
    expect(balanceOf(assets).offTarget).toEqual([]);
    expect(balanceOf(assets, { ...golden, rebalanceRule: { band: { type: 'fixed', pp: 2 }, method: 'trade' } }).offTarget).toHaveLength(2);
  });
});

describe('the liquidity switch', () => {
  it('changes the percentages and never the orders', () => {
    const separate = balanceOf([...medium, account]);
    const included = balanceOf([...medium, account], golden, 'included');
    expect(line(separate, 'Azioni · Large cap')).toMatchObject({ currentPct: 24, targetPct: 20 });
    // 9.600 / 45.000 and 20 × 40 / 45.
    expect(line(included, 'Azioni · Large cap').currentPct).toBeCloseTo(21.333, 3);
    expect(line(included, 'Azioni · Large cap').targetPct).toBeCloseTo(17.778, 3);
    expect(separate.cashValue).toBe(5000);
    expect(buildPortfolioOrders(included, 'rebalance')).toEqual(buildPortfolioOrders(separate, 'rebalance'));
  });

  it('counts the liquidity in the orders of both views once it has a target', () => {
    // 45.000 € with 20% liquidity = 9.000; each line 16% of 45.000 = 7.200.
    const portfolio = { ...golden, cashTargetPct: 20 };
    const separate = balanceOf([...medium, account], portfolio);
    const included = balanceOf([...medium, account], portfolio, 'included');
    expect(line(separate, 'Obbligazioni lunghe')).toMatchObject({ targetPct: 20, targetValue: 7200 });
    expect(line(included, 'Obbligazioni lunghe')).toMatchObject({ targetPct: 16, targetValue: 7200 });
    expect(line(included, 'Liquidità')).toMatchObject({ kind: 'cash', targetValue: 9000, differenceValue: -4000, action: 'COMPRA' });
    const orders = buildPortfolioOrders(separate, 'rebalance');
    expect(orders).toEqual(buildPortfolioOrders(included, 'rebalance'));
    expect(orders.orders.some((order) => order.key === 'cash')).toBe(false);
  });
});

describe('new money and withdrawals', () => {
  it('puts new money where it is missing, without selling', () => {
    // On 50.000: large misses 400, small 2.000, long 4.400, short 1.200, gold 2.000 = 10.000.
    const { orders } = buildPortfolioOrders(balanceOf(medium), 'contribute', 10000);
    expect(orders.map((order) => [order.label, Math.round(order.amount)])).toEqual([
      ['Obbligazioni lunghe', 4400],
      ['Azioni · Small cap value', 2000],
      ['Oro', 2000],
      ['Obbligazioni brevi', 1200],
      ['Azioni · Large cap', 400],
    ]);
  });

  it('splits the first money of an empty portfolio by the target', () => {
    const { orders } = buildPortfolioOrders(balanceOf([]), 'contribute', 1000);
    expect(orders.map((order) => order.amount)).toEqual([200, 200, 200, 200, 200]);
    expect(orders[0].legs).toEqual([]);
  });

  it('withdraws from what is above target first', () => {
    const { orders } = buildPortfolioOrders(balanceOf(medium), 'withdraw', 1000);
    expect(orders.reduce((sum, order) => sum + order.amount, 0)).toBeCloseTo(1000);
    expect(orders[0].label).toBe('Azioni · Large cap');
    expect(orders.some((order) => order.label === 'Obbligazioni lunghe')).toBe(false);
  });
});

describe('«Tutto»', () => {
  it('says how the whole is spread, with or without the liquidity', () => {
    const separate = buildDistribution([...medium, account], 'separate', valueOf);
    expect(separate.classes.map((item) => [item.label, item.pct])).toEqual([['Azioni', 44], ['Obbligazioni', 36], ['Materie Prime', 20]]);
    expect(separate.cashValue).toBe(5000);
    const included = buildDistribution([...medium, account], 'included', valueOf);
    expect(included.classes.map((item) => item.value)).toEqual([17600, 14400, 8000, 5000]);
    expect(included.baseValue).toBe(45000);
  });
});
