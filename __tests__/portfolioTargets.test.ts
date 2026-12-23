import { describe, expect, it } from 'vitest';
import { BENCHMARK_MAP } from '@/lib/constants/benchmarks';
import { PORTFOLIO_MODELS } from '@/lib/constants/portfolioModels';
import {
  accountGoldName,
  findLinesProblem,
  findModel,
  lineLabel,
  linesFromTargets,
  modelDrift,
  resolveModelLines,
  subCategoryOptions,
  sumLines,
  withPortfolioSubCategories,
} from '@/lib/utils/portfolioTargets';
import type { Asset } from '@/types/assets';
import type { PortfolioTargetLine } from '@/types/portfolios';

const golden = () => resolveModelLines(findModel('golden-butterfly')!);
/** The owner's example: large cap 30, small 20, long 20, short 20, gold 10. */
const edited = (): PortfolioTargetLine[] => golden().map((line, index) => ({ ...line, percent: [30, 20, 20, 20, 10][index] }));

describe('the templates', () => {
  it('all add up to 100 and can be saved', () => {
    for (const model of PORTFOLIO_MODELS) expect(findLinesProblem(resolveModelLines(model)), model.id).toBeNull();
  });

  it('carry the same weights Rendimenti compares against', () => {
    for (const [model, benchmark] of [['golden-butterfly', 'golden-butterfly'], ['permanent', 'permanent-portfolio']] as const) {
      expect(findModel(model)!.lines.map((line) => line.percent)).toEqual(BENCHMARK_MAP[benchmark].components.map((c) => c.weight * 100));
    }
  });

  it('call gold as the account does', () => {
    const asset = { assetClass: 'commodity', subCategory: 'Oro' } as Asset;
    expect(accountGoldName([asset])).toBe('Oro');
    expect(accountGoldName([])).toBe('Gold');
    expect(resolveModelLines(findModel('golden-butterfly')!, 'Oro')[4].subCategory).toBe('Oro');
  });
});

describe('an edited target', () => {
  it('is measured against its template in points', () => {
    expect(sumLines(edited())).toBe(100);
    expect(edited().map((line) => modelDrift(line, golden()))).toEqual([10, 0, 0, 0, -10]);
  });

  it('is refused when it is not 100', () => {
    const short = edited().map((line, i) => (i === 0 ? { ...line, percent: 25 } : line));
    expect(findLinesProblem(short)).toBe('Manca il 5% per arrivare a 100%.');
    const over = edited().map((line, i) => (i === 0 ? { ...line, percent: 32.5 } : line));
    expect(findLinesProblem(over)).toContain('2,5% di troppo');
  });

  it('is refused with a repeated line, a class both whole and split, or liquidity', () => {
    expect(findLinesProblem([{ assetClass: 'equity', percent: 50 }, { assetClass: 'equity', percent: 50 }])).toContain('due volte');
    expect(findLinesProblem([{ assetClass: 'equity', percent: 50 }, { assetClass: 'equity', subCategory: 'Large cap', percent: 50 }])).toContain('sia intera sia divisa');
    expect(findLinesProblem([{ assetClass: 'cash', percent: 100 }])).toContain('liquidità');
    expect(findLinesProblem([])).toContain('almeno una voce');
  });

  it('accepts thirds', () => {
    expect(findLinesProblem([{ assetClass: 'equity', percent: 33.33 }, { assetClass: 'bonds', percent: 33.33 }, { assetClass: 'commodity', percent: 33.34 }])).toBeNull();
  });
});

describe('the words', () => {
  it('say each line once', () => {
    expect(golden().map(lineLabel)).toEqual(['Azioni · Large cap', 'Azioni · Small cap value', 'Obbligazioni lunghe', 'Obbligazioni brevi', 'Oro']);
    expect(lineLabel({ assetClass: 'equity' })).toBe('Azioni');
  });
});

describe('«Copia il target di oggi»', () => {
  it('turns percent-of-class into percent of the portfolio, liquidity apart', () => {
    // Equity 48 split 50/50 → 24 + 24; bonds 32; liquidity 20. On the instruments (80): 30, 30, 40.
    const { lines, cashTargetPct } = linesFromTargets({
      equity: { targetPercentage: 48, subCategoryConfig: { enabled: true, categories: ['A', 'B'] }, subTargets: { A: 50, B: { targetPercentage: 50 } } },
      bonds: { targetPercentage: 32 },
      cash: { targetPercentage: 20 },
    });
    expect(lines).toEqual([
      { assetClass: 'equity', subCategory: 'A', percent: 30 },
      { assetClass: 'equity', subCategory: 'B', percent: 30 },
      { assetClass: 'bonds', percent: 40 },
    ]);
    expect(cashTargetPct).toBe(20);
  });

  it('has no liquidity target when that one is an amount in euro', () => {
    expect(linesFromTargets({ equity: { targetPercentage: 100 }, cash: { targetPercentage: 10, useFixedAmount: true, fixedAmount: 5000 } }).cashTargetPct).toBeUndefined();
  });
});

describe('the sub-categories an instrument can pick', () => {
  it('add the portfolios’ ones to the account’s, without a second gold', () => {
    const portfolio = { lines: [...edited(), { assetClass: 'equity', subCategory: 'Mid cap', percent: 0 } as const] };
    expect(subCategoryOptions('equity', [portfolio], ['World'])).toEqual(['Large cap', 'Small cap value', 'Mid cap', 'World']);
    expect(subCategoryOptions('commodity', [], ['Oro'])).toEqual(['Oro']);
  });

  it('switch on in the asset form, and change nothing without portfolios', () => {
    const targets = { equity: { targetPercentage: 60, subCategoryConfig: { enabled: false, categories: [] } } };
    expect(withPortfolioSubCategories(targets, [])).toBe(targets);
    const merged = withPortfolioSubCategories(targets, [{ lines: golden() }])!;
    expect(merged.equity.targetPercentage).toBe(60);
    expect(merged.equity.subCategoryConfig).toEqual({ enabled: true, categories: ['Large cap', 'Small cap value'] });
    expect(merged.bonds.subCategoryConfig!.enabled).toBe(true);
  });
});
