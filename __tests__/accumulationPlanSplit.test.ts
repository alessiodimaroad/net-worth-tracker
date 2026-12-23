/**
 * The accumulation plan divided among the portfolios (doc/portafogli/README.md § Fase 3). Invented
 * figures, worked by hand: every price is 10 € unless said, so a share is a tenth of a hundred.
 *
 *   Medio   (30%): Large 50 · Oro 50        holds Large 400 €, Oro 200 €
 *   Lungo   (70%): Azioni 90 · Oro 10       holds Large 900 €, Oro 100 €
 */
import { describe, expect, it } from 'vitest';
import type { Asset } from '@/types/assets';
import type { AccumulationPlan, AccumulationPlanDraft } from '@/types/accumulationPlan';
import type { Portfolio } from '@/types/portfolios';
import {
  buildRevisedPlan,
  canRecalibrate,
  computeTotalPurchases,
  recalibrateInstallment,
  resolvePositionStates,
  schedulePlan,
  scheduleInstallments,
  unitPriceEur,
  type PlanDeps,
} from '@/lib/utils/accumulationPlanUtils';
import {
  buildDividedPositions,
  buyCandidates,
  changedTargets,
  chooseBuyer,
  equalSplit,
  furthestLine,
  portionShares,
  readDividedPlan,
  shareInLine,
} from '@/lib/utils/accumulationPlanSplit';
import { accumulationPlanDraftSchema, validateDraftAgainstAssets } from '@/lib/utils/accumulationPlanSchema';
import { installmentLineKey, matchPlanExecutions } from '@/lib/utils/accumulationPlanMatching';

const asset = (over: Partial<Asset>): Asset =>
  ({
    id: 'x', userId: 'u', ticker: 'X', name: 'X', type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 0, currentPrice: 10,
    lastPriceUpdate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0), ...over,
  }) as Asset;

const large = asset({ id: 'large', name: 'Large', subCategory: 'Large cap', quantity: 130 });
const gold = asset({ id: 'gold', name: 'Oro', assetClass: 'commodity', subCategory: 'Oro', quantity: 30 });
const conto = asset({ id: 'conto', name: 'Conto', type: 'cash', assetClass: 'cash', quantity: 0, currentPrice: 1 });
const ASSETS = [large, gold, conto];
const byId = new Map(ASSETS.map((entry) => [entry.id, entry]));

const FRACTIONS: Record<string, Record<string, number>> = {
  large: { medio: 40 / 130, lungo: 90 / 130 },
  gold: { medio: 20 / 30, lungo: 10 / 30 },
};
const deps: PlanDeps = {
  valueOf: (entry) => entry.quantity * unitPriceEur(entry),
  priceOf: (entry) => unitPriceEur(entry),
  fractionOf: (assetId, portfolioId) => FRACTIONS[assetId]?.[portfolioId] ?? 0,
};
const medio: Pick<Portfolio, 'id' | 'lines'> = {
  id: 'medio',
  lines: [{ assetClass: 'equity', subCategory: 'Large cap', percent: 50 }, { assetClass: 'commodity', subCategory: 'Oro', percent: 50 }],
};
const lungo: Pick<Portfolio, 'id' | 'lines'> = { id: 'lungo', lines: [{ assetClass: 'equity', percent: 90 }, { assetClass: 'commodity', percent: 10 }] };
const split = [{ portfolioId: 'medio', percent: 30 }, { portfolioId: 'lungo', percent: 70 }];
const positions = buildDividedPositions({ portfolios: [medio, lungo], split, assets: ASSETS, valueOf: deps.valueOf, fractionOf: deps.fractionOf! });
const states = resolvePositionStates(positions, byId, deps);

const draft = (over: Partial<AccumulationPlanDraft> = {}): AccumulationPlanDraft => ({
  name: 'PAC', startMonth: '2026-12', months: 1, liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 1000 },
  positions, split, disposals: [], ...over,
});
const activePlan = (over: Partial<AccumulationPlan> = {}): AccumulationPlan => {
  const months = over.months ?? 1;
  const schedule = schedulePlan(computeTotalPurchases(states, 1000 * months, split), states, months, '2026-12', 1, split);
  return { id: 'p', userId: 'u', status: 'active', ...draft(), ...schedule, createdAt: new Date(0), updatedAt: new Date(0), activatedAt: new Date(0), ...over };
};

describe('the positions of a divided plan', () => {
  it('are one per target line, on the fraction each portfolio holds', () => {
    expect(positions.map((position) => [position.id, position.buyAssetId, position.targetPercentage])).toEqual([
      ['medio:equity:large cap', 'large', 50],
      ['medio:commodity:oro', 'gold', 50],
      ['lungo:equity:', 'large', 90],
      ['lungo:commodity:', 'gold', 10],
    ]);
    expect(states.map((state) => Math.round(state.currentValueEur))).toEqual([400, 200, 900, 100]);
  });

  it('keep the instrument chosen before, and ask when there is nothing or more than one to propose', () => {
    const other = asset({ id: 'other', name: 'Altra', subCategory: 'Large cap' });
    const build = (assets: Asset[], previous = positions) =>
      buildDividedPositions({ portfolios: [medio], split: [{ portfolioId: 'medio', percent: 100 }], assets, valueOf: deps.valueOf, fractionOf: deps.fractionOf!, previous });
    expect(build([...ASSETS, other], chooseBuyer(positions, 'medio:equity:large cap', 'other'))[0]).toMatchObject({ buyAssetId: 'other', memberAssetIds: ['other', 'large'] });
    expect(build([gold])[0]).toMatchObject({ buyAssetId: '', memberAssetIds: [] });
    expect(build([gold, other, { ...other, id: 'third' }])[0].buyAssetId).toBe('');
    expect(build([gold, other])[0].buyAssetId).toBe('other');
  });

  it('read a composite instrument leg by leg and never propose it', () => {
    const mixed = asset({ id: 'mixed', composition: [{ assetClass: 'equity', subCategory: 'Large cap', percentage: 60 }, { assetClass: 'bonds', percentage: 40 }] as Asset['composition'] });
    expect(shareInLine(mixed, medio.lines[0])).toBeCloseTo(0.6);
    expect(buyCandidates([mixed, large], medio.lines[0]).map((entry) => entry.id)).toEqual(['large']);
  });
});

describe('1.000 € divided 30/70', () => {
  // Medio: 300 € on 600 → base 900, each line wants 450: large lacks 50, gold 250.
  // Lungo: 700 € on 1.000 → base 1.700: equity wants 1.530 (lacks 630), gold 170 (lacks 70).
  const totals = computeTotalPurchases(states, 1000, split);

  it('gives 300 € and 700 €, each to what is behind in its own portfolio', () => {
    expect(Object.values(totals).map(Math.round)).toEqual([50, 250, 630, 70]);
  });

  it('is one purchase per instrument, already divided', () => {
    const { installments, residualEur } = schedulePlan(totals, states, 1, '2026-12', 1, split);
    expect(installments[0].lines).toHaveLength(2);
    expect(installments[0].lines[0]).toMatchObject({ positionId: 'buy:large', assetId: 'large', plannedQuantity: 68, plannedAmountEur: 680 });
    expect(installments[0].lines[0].portions!.map((part) => [part.portfolioId, part.quantity])).toEqual([['medio', 5], ['lungo', 63]]);
    expect(installments[0].lines[1].portions!.map((part) => [part.portfolioId, part.quantity])).toEqual([['medio', 25], ['lungo', 7]]);
    expect(residualEur).toBeCloseTo(0);
  });

  it('never lets one portfolio spend the crumbs of the other', () => {
    // A share costs 400 €: Medio's 300 € buy nothing and stay, Lungo's 700 € buy one.
    const dear = new Map(ASSETS.map((entry) => [entry.id, entry.id === 'conto' ? entry : { ...entry, currentPrice: 400, quantity: entry.quantity / 40 }]));
    const dearStates = resolvePositionStates(positions, dear, deps);
    const { installments, residualEur } = schedulePlan(computeTotalPurchases(dearStates, 1000, split), dearStates, 1, '2026-12', 1, split);
    expect(installments[0].lines.flatMap((line) => line.portions!.map((part) => [part.portfolioId, part.quantity]))).toEqual([['lungo', 1]]);
    expect(residualEur).toBeCloseTo(600);
  });

  it('fills the division of the operation, adding up to 100', () => {
    const part = (portfolioId: string, quantity: number) => ({ portfolioId, positionId: 'p', quantity, amountEur: 0 });
    expect(portionShares([part('medio', 3), part('lungo', 7)])).toEqual([{ portfolioId: 'medio', percent: 30 }, { portfolioId: 'lungo', percent: 70 }]);
    const thirds = portionShares([part('a', 1), part('b', 1), part('c', 1)]);
    expect(thirds.reduce((sum, share) => sum + share.percent, 0)).toBeCloseTo(100, 6);
    expect(portionShares([part('a', 0)])).toEqual([]);
  });
});

describe('reading and changing a divided plan', () => {
  it('says each portfolio today and at the end; a purchase made is not counted twice', () => {
    const plan = activePlan();
    const [first, second] = readDividedPlan(plan, states);
    expect(first).toMatchObject({ percent: 30, toBuyEur: 300 });
    expect(first.lines.map((line) => [Math.round(line.currentPct), Math.round(line.finalPct)])).toEqual([[67, 50], [33, 50]]);
    expect(second.lines.map((line) => Math.round(line.finalPct))).toEqual([90, 10]);
    expect(furthestLine([first, second])).toBeNull();
    const done = { ...plan, installments: plan.installments.map((entry) => ({ ...entry, lines: entry.lines.map((line) => ({ ...line, status: 'executed' as const })) })) };
    expect(readDividedPlan(done, states)[0].toBuyEur).toBe(0);
    expect(furthestLine(readDividedPlan(done, states))).toMatchObject({ portfolioId: 'medio' });
  });

  it('proposes the same calendar while nothing moves, and keeps the parts when it changes', () => {
    // The money is on the account here: a month never proposes more than what is already there.
    const funded = new Map(byId).set('conto', { ...conto, quantity: 1000 });
    const plan = activePlan({ liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 } });
    const same = recalibrateInstallment(plan, 1, funded, deps);
    expect(same.lines.map((line) => [line.plannedQuantity, line.suggestedQuantity])).toEqual([[68, 68], [32, 32]]);
    const cheaper = new Map(funded).set('gold', { ...gold, currentPrice: 5, quantity: 60 });
    const moved = recalibrateInstallment(plan, 1, cheaper, deps);
    expect(moved.lines[1]).toMatchObject({ positionId: 'buy:gold', suggestedQuantity: 64 });
    expect(moved.lines[1].portions!.map((part) => part.quantity)).toEqual([50, 14]);
  });

  it('recognises the one purchase in the ledger', () => {
    const plan = activePlan();
    const trade = { id: 't1', userId: 'u', assetId: 'large', type: 'buy', date: new Date('2026-12-10T12:00:00'), quantity: 68, pricePerUnit: 10, priceEur: 10, currency: 'EUR' };
    const { matches, lineStates } = matchPlanExecutions(plan, [trade as never], new Date('2026-12-15T12:00:00'));
    expect(matches).toHaveLength(1);
    expect(lineStates[installmentLineKey(1, 'buy:large')]).toBe('toConfirm');
    expect(lineStates[installmentLineKey(1, 'buy:gold')]).toBe('todo');
  });

  it('divides a plan already running from its first month still untouched', () => {
    const single = [{ id: 'one', label: 'Large', targetPercentage: 100, memberAssetIds: ['large'], buyAssetId: 'large' }];
    const before = resolvePositionStates(single, byId, deps);
    const calendar = scheduleInstallments(computeTotalPurchases(before, 2000), before, 2, '2026-11');
    calendar.installments[0].lines[0].status = 'executed';
    const plan = activePlan({ positions: single, split: undefined, months: 2, startMonth: '2026-11', installments: calendar.installments });
    const result = buildRevisedPlan(plan, { monthlyInflowEur: 1000, reserveEur: 0, remainingMonths: 1, positions, split, disposals: [] }, byId, deps, new Date(0));
    if (!result.ok) throw new Error(result.issue);
    expect(result.plan.split).toEqual(split);
    expect(result.plan.installments[0]).toBe(calendar.installments[0]);
    expect(result.plan.installments[1].lines.map((line) => line.plannedQuantity)).toEqual([68, 32]);
  });

  it('notices a portfolio whose target changed, or that is gone', () => {
    const plan = activePlan();
    expect(changedTargets(plan, [medio, lungo])).toEqual([]);
    const moved = { ...medio, lines: [{ ...medio.lines[0], percent: 60 }, { ...medio.lines[1], percent: 40 }] };
    expect(changedTargets(plan, [moved, lungo])).toEqual(['medio']);
    expect(changedTargets(plan, [medio])).toEqual(['lungo']);
  });
});

describe('after the plan is running', () => {
  it('goes back to one plan: the division leaves with its positions', () => {
    const single = [{ id: 'large', label: 'Large', memberAssetIds: ['large'], buyAssetId: 'large', targetPercentage: 100 }];
    const result = buildRevisedPlan(activePlan(), { monthlyInflowEur: 1000, reserveEur: 0, remainingMonths: 1, positions: single, disposals: [] }, byId, deps, new Date(0));
    if (!result.ok) throw new Error(result.issue);
    expect(result.plan.split).toBeUndefined();
    expect(result.plan.installments.at(-1)!.lines.some((line) => line.portions)).toBe(false);
  });

  it('is not recalculated once a purchase of the month is registered; an undivided plan is as before', () => {
    const plan = activePlan();
    const [first] = plan.installments;
    const registered = { lines: first.lines.map((line, i) => (i === 0 ? { ...line, status: 'executed' as const } : line)) };
    expect(canRecalibrate(plan, first)).toBe(true);
    expect(canRecalibrate(plan, registered)).toBe(false);
    expect(canRecalibrate({ split: undefined }, registered)).toBe(true);
  });
});

describe('what cannot be saved', () => {
  const codes = (over: Partial<AccumulationPlanDraft>) => validateDraftAgainstAssets(draft(over), byId).map((issue) => issue.code);

  it('accepts one instrument in two portfolios and one that no portfolio holds', () => {
    expect(accumulationPlanDraftSchema.safeParse(draft()).success).toBe(true);
    expect(codes({})).toEqual([]);
    const loose = new Map(byId).set('loose', asset({ id: 'loose', assetClass: 'bonds', quantity: 5 }));
    expect(validateDraftAgainstAssets(draft(), loose)).toEqual([]);
  });

  it('refuses a division that is not 100, a line with nothing to buy, an instrument of another line', () => {
    expect(codes({ split: [{ portfolioId: 'medio', percent: 30 }, { portfolioId: 'lungo', percent: 60 }] })).toContain('split_sum');
    expect(codes({ positions: chooseBuyer(positions, 'medio:commodity:oro', '') })).toContain('line_without_buyer');
    expect(codes({ positions: chooseBuyer(positions, 'medio:commodity:oro', 'large') })).toContain('buyer_of_another_line');
    expect(codes({ disposals: [{ assetId: 'gold', estimatedProceedsEur: 300, status: 'planned' }] })).toContain('disposal_full_on_position');
  });

  it('starts from equal parts in whole percents', () => {
    expect(equalSplit(['a', 'b']).map((share) => share.percent)).toEqual([50, 50]);
    expect(equalSplit(['a', 'b', 'c']).map((share) => share.percent)).toEqual([34, 33, 33]);
  });
});

it('without a division the engine is the one of before', () => {
  const single = resolvePositionStates([{ id: 'one', label: 'L', targetPercentage: 60, memberAssetIds: ['large'], buyAssetId: 'large' }, { id: 'two', label: 'O', targetPercentage: 40, memberAssetIds: ['gold'], buyAssetId: 'gold' }], byId, deps);
  const totals = computeTotalPurchases(single, 1000);
  expect(schedulePlan(totals, single, 3, '2026-12')).toEqual(scheduleInstallments(totals, single, 3, '2026-12'));
  expect(single.map((state) => state.currentValueEur)).toEqual([1300, 300]);
});
