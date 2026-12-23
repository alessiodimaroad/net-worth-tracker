/**
 * The portfolios that count for the FIRE (`lib/utils/firePortfolios.ts`, doc/portafogli/README.md § Fase 4).
 * Every expected figure is worked out by hand on the account below; every price is 100 €.
 *
 *   Medio 40.000 €: USA 9.600 · Small 9.000 · Lunghe 5.600 · Brevi 8.800 · Oro 7.000 — target 50/40/10
 *   Lungo 60.000 €: USA 54.000 · Oro 6.000 — target 90/10
 *   Senza portafoglio: ETF Emergenti 10.000 · Conto 20.000 — no target of its own
 *   Casa 200.000 (excluded, real estate) · Fondo pensione 15.000
 */
import { describe, expect, it, vi } from 'vitest';
import { resolveFireAssumptions } from '@/lib/utils/fireAssumptions';
import { describeCapitalBreakdown, describeEmergencyFund, describeFireHeader, describeReturnsChip, listFireOutside } from '@/lib/utils/fireAssumptionsNarrative';
import { resolveFireSelection, type FirePortfolioScopeInput } from '@/lib/utils/firePortfolios';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';
import type { Asset, AssetClass } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Portfolio } from '@/types/portfolios';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));

const etf = (id: string, assetClass: AssetClass, quantity: number, extra: Partial<Asset> = {}): Asset =>
  ({ id, name: id, type: 'etf', assetClass, currentPrice: 100, quantity, ...extra }) as Asset;
const cash = (id: string, value: number, extra: Partial<Asset> = {}): Asset => etf(id, 'cash', value, { type: 'cash', currentPrice: 1, ...extra });
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const valueOf = (a: Asset) => a.currentPrice * a.quantity;

const ASSETS: Asset[] = [
  etf('usa', 'equity', 636, { averageCost: 80, averageCostEur: 80 }),
  etf('small', 'equity', 90),
  etf('lunghe', 'bonds', 56),
  etf('brevi', 'bonds', 88),
  etf('oro', 'commodity', 130, { subCategory: 'Oro' }),
  etf('emergenti', 'equity', 100),
  cash('conto', 20_000),
  etf('casa', 'realestate', 2_000, { type: 'realestate', allocationRole: 'excluded' }),
];
const buy = (assetId: string, quantity: number, portfolioId?: string): AssetTransaction =>
  ({ id: `${assetId}-${portfolioId}`, assetId, type: 'buy', quantity, date: new Date(2026, 0, 10, 12), createdAt: new Date(2026, 0, 10, 12), ...(portfolioId ? { portfolioShares: [{ portfolioId, percent: 100 }] } : {}) }) as unknown as AssetTransaction;
const TRADES = [buy('usa', 96, 'medio'), buy('usa', 540, 'lungo'), buy('small', 90, 'medio'), buy('lunghe', 56, 'medio'), buy('brevi', 88, 'medio'), buy('oro', 70, 'medio'), buy('oro', 60, 'lungo'), buy('emergenti', 100)];
const portfolio = (id: string, name: string, lines: Portfolio['lines'], extra: Partial<Portfolio> = {}): Portfolio => ({ id, name, lines, createdAt: '', updatedAt: '', ...extra });
const MEDIO = portfolio('medio', 'Medio termine', [
  { assetClass: 'equity', subCategory: 'Large cap', percent: 30 },
  { assetClass: 'equity', subCategory: 'Small cap value', percent: 20 },
  { assetClass: 'bonds', subCategory: 'Lunghe', percent: 20 },
  { assetClass: 'bonds', subCategory: 'Brevi', percent: 20 },
  { assetClass: 'commodity', subCategory: 'Oro', percent: 10 },
]);
const LUNGO = portfolio('lungo', 'Lungo termine', [{ assetClass: 'equity', percent: 90 }, { assetClass: 'commodity', subCategory: 'Oro', percent: 10 }]);
const SETTINGS = { targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } } } as never;

const scopeOf = (selection: string[], portfolios = [MEDIO, LUNGO], assignments: FirePortfolioScopeInput['document']['assignments'] = []): FirePortfolioScopeInput => ({
  selection,
  document: { portfolios, assignments },
  transactions: TRADES,
});
const resolve = (selection: string[] | null, { assets = ASSETS, settings = SETTINGS, portfolios = [MEDIO, LUNGO], assignments = [] as never[], lockedAssetIds = undefined as ReadonlySet<string> | undefined } = {}) =>
  resolveFireAssumptions({ settings, assets, assetValue: valueOf, lockedAssetIds, portfolioScope: selection ? scopeOf(selection, portfolios, assignments) : null });

describe('firePortfolios — la scelta', () => {
  it('senza scelta, o con portafogli che non esistono più, ogni cifra resta quella di prima', () => {
    const before = resolveFireAssumptions({ settings: SETTINGS, assets: ASSETS, assetValue: valueOf });
    for (const result of [resolve(null), resolve(['eliminato']), resolve(['medio'], { portfolios: [] })]) {
      expect(result.capital).toEqual(before.capital);
      expect(result.weights).toEqual(before.weights);
      expect(result.scenarios).toEqual(before.scenarios);
      expect(result.portfolioParts).toBeUndefined();
    }
  });

  it('tiene solo gli id che dicono ancora qualcosa', () => {
    expect(resolveFireSelection(['lungo', 'eliminato', OUTSIDE], [MEDIO, LUNGO])).toEqual(['lungo', OUTSIDE]);
    expect(resolveFireSelection([OUTSIDE], [])).toBeNull();
    expect(resolveFireSelection(undefined, [LUNGO])).toBeNull();
  });
});

describe('firePortfolios — capitale e pesi', () => {
  it('solo il lungo termine: 60.000 € e pesi 90/10', () => {
    const { capital, weights, weightsOrigin } = resolve(['lungo']);
    expect(capital!.total).toBeCloseTo(60_000, 6);
    expect(weights).toMatchObject({ equity: 90, gold: 10, bonds: 0, commodity: 0, cash: 0 });
    expect(weightsOrigin).toBe('targets');
    // 63.600 + 9.000 + 5.600 + 8.800 + 13.000 + 10.000 + 20.000 + 200.000
    expect(capital!.netWorth).toBeCloseTo(330_000, 6);
  });

  it('due portafogli: i target pesano per il valore — 40.000 a 50/40/10 e 60.000 a 90/10', () => {
    const { capital, weights } = resolve(['medio', 'lungo']);
    expect(capital!.total).toBeCloseTo(100_000, 6);
    // azioni (20.000 + 54.000) / 100.000 = 74 · obbligazioni 16.000 / 100.000 = 16 · oro (4.000 + 6.000) / 100.000 = 10
    expect(weights).toMatchObject({ equity: 74, bonds: 16, gold: 10, cash: 0 });
  });

  it('ciò che è senza portafoglio pesa com’è composto oggi, e la sua liquidità segue il fondo di emergenza', () => {
    const { capital, weights } = resolve(['lungo', OUTSIDE]);
    // 60.000 a 90/10 + 10.000 di ETF azionario: azioni 64.000 / 70.000 = 91,4 · oro 6.000 / 70.000 = 8,6 (interi: 91 / 9)
    expect(capital!.total).toBeCloseTo(70_000, 6);
    expect(weights).toMatchObject({ equity: 91, gold: 9 });
    expect(capital!.outside.cash).toBeCloseTo(20_000, 6);
    const withFund = resolve(['lungo', OUTSIDE], { settings: { ...(SETTINGS as object), fireEmergencyFund: 5_000 } as never });
    expect(withFund.capital!.total).toBeCloseTo(85_000, 6); // 70.000 + (20.000 − 5.000)
  });

  it('un portafoglio con la sua liquidità e un target del 10%: la liquidità entra fino al target', () => {
    const withCash = portfolio('lungo', 'Lungo termine', LUNGO.lines, { cashTargetPct: 10 });
    const assignments = [{ assetId: 'conto', portfolioId: 'lungo', slice: { mode: 'percent', percent: 50 } }] as never[];
    const { capital, weights } = resolve(['lungo'], { portfolios: [MEDIO, withCash], assignments });
    // 10.000 € assegnati; il target ne vuole 10/90 di 60.000 = 6.666,67
    expect(capital!.total).toBeCloseTo(66_666.67, 1);
    expect(weights).toMatchObject({ equity: 81, gold: 9, cash: 10 });
  });

  it('«Materie prime» senza sottocategoria è oro quanto ne tiene il portafoglio', () => {
    const whole = portfolio('lungo', 'Lungo termine', [{ assetClass: 'equity', percent: 90 }, { assetClass: 'commodity', percent: 10 }]);
    expect(resolve(['lungo'], { portfolios: [MEDIO, whole] }).weights).toMatchObject({ equity: 90, gold: 10, commodity: 0 });
  });

  it('un portafoglio ancora vuoto dà il suo target e nessun capitale', () => {
    const vuoto = portfolio('vuoto', 'Nuovo', LUNGO.lines);
    const { capital, weights } = resolve(['lungo', 'vuoto'], { portfolios: [MEDIO, LUNGO, vuoto] });
    expect(capital!.total).toBeCloseTo(60_000, 6);
    expect(weights).toMatchObject({ equity: 90, gold: 10 });
    expect(resolve(['vuoto'], { portfolios: [LUNGO, vuoto] }).capital!.total).toBe(0);
  });

  it('il fondo pensione segue il suo interruttore, non la scelta', () => {
    const assets = [...ASSETS, etf('fondo', 'bonds', 150, { type: 'pensionFund' })];
    const free = resolve(['lungo'], { assets });
    expect(free.capital!.total).toBeCloseTo(75_000, 6);
    expect(free.weights).toMatchObject({ equity: 90, gold: 10 }); // come oggi: i target valgono su tutto il capitale
    expect(resolve(['lungo'], { assets, lockedAssetIds: new Set(['fondo']) }).capital!.total).toBeCloseTo(60_000, 6);
  });

  it('la quota di uno strumento dentro il capitale è quella del portafoglio scelto', () => {
    const { legShare } = resolve(['lungo']);
    expect(legShare!(ASSETS[0], 0)).toBeCloseTo(540 / 636, 9);
    expect(legShare!(ASSETS[1], 0)).toBe(0);
  });

  it('la base di costo è quella delle quote scelte: 540 × 80 €', () => {
    const { capital } = resolve(['lungo'], { assets: ASSETS.map((a) => (a.id === 'oro' ? { ...a, averageCost: 100, averageCostEur: 100 } : a)) });
    // 540 × 80 + 60 × 100
    expect(capital!.taxProfile!.basisToday).toBeCloseTo(49_200, 6);
  });
});

describe('firePortfolios — parole e fondo di emergenza', () => {
  it('l’intestazione nomina ciò che la scelta lascia fuori, sul patrimonio intero', () => {
    const { capital } = resolve(['lungo']);
    expect(plain(describeFireHeader({ capital: capital!.total, netWorth: capital!.netWorth, outside: listFireOutside(capital!, 0) })!)).toBe(
      'Capitale 60.000 € su 330.000 € di patrimonio · fuori: Casa, Medio termine e un altro',
    );
    expect(plain(describeCapitalBreakdown(capital!))).toBe('(portafoglio; fuori: Medio termine 40.000 €, Senza portafoglio 30.000 €, Immobili 200.000 €)');
  });

  it('il rendimento dice di chi è il target', () => {
    expect(describeReturnsChip(resolve(['lungo'])).lines[0]).toBe('Target di Lungo termine');
    expect(describeReturnsChip(resolve(['medio', 'lungo'])).lines[0]).toBe('Target di Medio termine e Lungo termine, pesati per il loro valore');
    expect(describeReturnsChip(resolve(['lungo', OUTSIDE])).lines[0]).toBe('Target di Lungo termine; fuori dai portafogli, la composizione di oggi');
    expect(describeReturnsChip(resolve([OUTSIDE])).lines[0]).toBe('Composizione di oggi di ciò che è fuori dai portafogli');
    expect(describeReturnsChip(resolve(null)).lines[0]).toBe('Portafoglio target');
  });

  it('la liquidità che non conta copre il fondo di emergenza prima del piano', () => {
    const settings = { ...(SETTINGS as object), fireEmergencyFund: 12_000 } as never;
    const { capital } = resolve(['lungo'], { settings });
    expect(capital!.total).toBeCloseTo(60_000, 6);
    expect(capital!.cashToInvest).toMatchObject({ fundShortfall: 0, fundCoveredLeftOut: 12_000 });
    expect(plain(describeEmergencyFund(capital!.cashToInvest, 24_000))).toBe('12.000 € del fondo sono già nella liquidità che non conti nel FIRE.');
    const more = resolve(['lungo'], { settings: { ...(SETTINGS as object), fireEmergencyFund: 25_000 } as never });
    expect(more.capital!.cashToInvest.fundShortfall).toBeCloseTo(5_000, 6); // 25.000 − 20.000 del conto
  });
});
