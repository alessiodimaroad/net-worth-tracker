/**
 * The accumulation plan divided among the separate portfolios (doc/portafogli/README.md § Fase 3).
 *
 * Each portfolio gets its percent of the money and spends it on what is furthest behind in its OWN
 * target; the same instrument in two portfolios is then ONE purchase that says who takes what. A plan
 * without `split` never goes through here. Pure; `accumulationPlanUtils.ts` runs the engine.
 */

import type { Asset } from '@/types/assets';
import type { AccumulationPlan, InstallmentLine, LinePortion, PlanPosition } from '@/types/accumulationPlan';
import type { Portfolio, PortfolioShare, PortfolioTargetLine } from '@/types/portfolios';
import { resolveAllocationRole } from '@/lib/utils/allocationUtils';
import { lineKey, lineLabel, sameSubCategory } from '@/lib/utils/portfolioTargets';

type TargetLine = Pick<PortfolioTargetLine, 'assetClass' | 'subCategory'>;
type LineLike = { assetClass?: PortfolioTargetLine['assetClass']; subCategory?: string };

const inLine = (piece: TargetLine, line: LineLike): boolean =>
  piece.assetClass === line.assetClass && (!line.subCategory || sameSubCategory(piece.subCategory, line.subCategory));

/** The part (0-1) of an instrument that belongs to a target line: a composite one is read leg by leg. */
export function shareInLine(asset: Pick<Asset, 'assetClass' | 'subCategory' | 'composition'>, line: LineLike): number {
  if (!asset.composition || asset.composition.length === 0) return inLine(asset, line) ? 1 : 0;
  return asset.composition.filter((leg) => inLine(leg, line)).reduce((sum, leg) => sum + leg.percentage, 0) / 100;
}

/** What can be bought for a line: tradable, classified in it, and wholly of it (a composite one would feed other lines too). */
export function buyCandidates(assets: readonly Asset[], line: LineLike, soldAssetIds: ReadonlySet<string> = new Set()): Asset[] {
  return assets
    .filter(
      (asset) =>
        asset.assetClass !== 'cash' &&
        !asset.composition?.length &&
        !soldAssetIds.has(asset.id) &&
        resolveAllocationRole(asset) === 'tradable' &&
        shareInLine(asset, line) === 1
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'it'));
}

/** Equal parts in whole percents, the crumbs on the first ones: 34 · 33 · 33. */
export function equalSplit(portfolioIds: readonly string[]): PortfolioShare[] {
  const base = Math.floor(100 / Math.max(1, portfolioIds.length));
  const crumbs = 100 - base * portfolioIds.length;
  return portfolioIds.map((portfolioId, index) => ({ portfolioId, percent: base + (index < crumbs ? 1 : 0) }));
}

export const splitTotal = (split: readonly PortfolioShare[]): number => split.reduce((sum, share) => sum + share.percent, 0);

/**
 * One position per target line of each portfolio that takes a part. The instrument to buy stays the one
 * chosen before when it still fits, else the largest one that portfolio holds in the line, else the only
 * one there is; `buyAssetId` is empty when there is nothing to propose, and the form then asks.
 */
export function buildDividedPositions(input: {
  portfolios: readonly Pick<Portfolio, 'id' | 'lines'>[];
  split: readonly PortfolioShare[];
  assets: readonly Asset[];
  valueOf: (asset: Asset) => number;
  fractionOf: (assetId: string, portfolioId: string) => number;
  previous?: readonly PlanPosition[];
  /** Instruments a saved sale of the plan sells whole. */
  soldAssetIds?: ReadonlySet<string>;
}): PlanPosition[] {
  const { portfolios, split, assets, valueOf, fractionOf, previous = [], soldAssetIds = new Set<string>() } = input;
  return split.flatMap(({ portfolioId, percent }): PlanPosition[] => {
    const portfolio = portfolios.find((candidate) => candidate.id === portfolioId);
    if (!portfolio || percent <= 0) return [];
    return portfolio.lines
      .filter((line) => line.percent > 0)
      .map((line) => {
        const id = `${portfolioId}:${lineKey(line)}`;
        const held = assets
          .filter((asset) => !soldAssetIds.has(asset.id) && shareInLine(asset, line) > 0 && fractionOf(asset.id, portfolioId) > 0 && valueOf(asset) > 0)
          .sort((a, b) => valueOf(b) * fractionOf(b.id, portfolioId) - valueOf(a) * fractionOf(a.id, portfolioId));
        const candidates = buyCandidates(assets, line, soldAssetIds);
        const before = previous.find((position) => position.id === id)?.buyAssetId;
        const buyer =
          candidates.find((asset) => asset.id === before) ??
          held.find((asset) => candidates.includes(asset)) ??
          (candidates.length === 1 ? candidates[0] : undefined);
        return {
          id,
          label: lineLabel(line),
          targetPercentage: line.percent,
          buyAssetId: buyer?.id ?? '',
          memberAssetIds: [...new Set([...(buyer ? [buyer.id] : []), ...held.map((asset) => asset.id)])],
          portfolioId,
          assetClass: line.assetClass,
          ...(line.subCategory ? { subCategory: line.subCategory } : {}),
        };
      });
  });
}

/** The same positions with another instrument buying in one of them. */
export function chooseBuyer(positions: readonly PlanPosition[], positionId: string, assetId: string): PlanPosition[] {
  return positions.map((position) =>
    position.id === positionId
      ? { ...position, buyAssetId: assetId, memberAssetIds: [assetId, ...position.memberAssetIds.filter((id) => id !== assetId)] }
      : position
  );
}

// ─── The purchases ────────────────────────────────────────────────────────────

export const purchaseId = (assetId: string): string => `buy:${assetId}`;

/** One line per instrument from the lines of every portfolio, each part kept. Nothing bought = no line. */
export function mergePurchases(items: ReadonlyArray<{ portfolioId: string; line: InstallmentLine }>): InstallmentLine[] {
  const byAsset = new Map<string, InstallmentLine & { portions: LinePortion[] }>();
  for (const { portfolioId, line } of items) {
    if (line.plannedQuantity <= 0) continue;
    const portion = { portfolioId, positionId: line.positionId, quantity: line.plannedQuantity, amountEur: line.plannedAmountEur };
    const merged = byAsset.get(line.assetId);
    if (!merged) {
      byAsset.set(line.assetId, { ...line, positionId: purchaseId(line.assetId), portions: [portion] });
      continue;
    }
    merged.plannedQuantity += line.plannedQuantity;
    merged.plannedAmountEur += line.plannedAmountEur;
    merged.portions.push(portion);
  }
  return [...byAsset.values()];
}

/** The division the ledger records with the purchase, in percent of its shares; the last part takes the rounding, so Σ = 100. */
export function portionShares(portions: readonly LinePortion[]): PortfolioShare[] {
  const byPortfolio = new Map<string, number>();
  for (const { portfolioId, quantity } of portions) byPortfolio.set(portfolioId, (byPortfolio.get(portfolioId) ?? 0) + quantity);
  const total = [...byPortfolio.values()].reduce((sum, quantity) => sum + quantity, 0);
  if (total <= 0) return [];
  let left = 100;
  return [...byPortfolio.entries()].map(([portfolioId, quantity], index) => {
    const percent = index === byPortfolio.size - 1 ? left : (quantity / total) * 100;
    const rounded = Math.round(percent * 1e4) / 1e4;
    left -= rounded;
    return { portfolioId, percent: rounded };
  });
}

// ─── Reading a plan ───────────────────────────────────────────────────────────

export interface DividedLine {
  positionId: string;
  label: string;
  buyAssetId: string;
  currentPct: number;
  targetPct: number;
  /** Where the purchases still to do would leave it, at today's prices. */
  finalPct: number;
  /** Euro still to buy. */
  toBuyEur: number;
}

export interface DividedPortfolio {
  portfolioId: string;
  percent: number;
  valueEur: number;
  toBuyEur: number;
  lines: DividedLine[];
}

/** Each portfolio today and at the end of the plan. Purchases already made are in today's value, so only the planned ones are added. */
export function readDividedPlan(
  plan: Pick<AccumulationPlan, 'positions' | 'split' | 'installments'>,
  states: ReadonlyArray<{ positionId: string; currentValueEur: number }>
): DividedPortfolio[] {
  const current = new Map(states.map((state) => [state.positionId, state.currentValueEur]));
  const planned = new Map<string, number>();
  for (const line of plan.installments.flatMap((installment) => installment.lines)) {
    if (line.status !== 'planned') continue;
    for (const portion of line.portions ?? []) planned.set(portion.positionId, (planned.get(portion.positionId) ?? 0) + portion.amountEur);
  }
  return (plan.split ?? []).map(({ portfolioId, percent }) => {
    const positions = plan.positions.filter((position) => position.portfolioId === portfolioId);
    const valueEur = positions.reduce((sum, position) => sum + (current.get(position.id) ?? 0), 0);
    const toBuyEur = positions.reduce((sum, position) => sum + (planned.get(position.id) ?? 0), 0);
    const share = (value: number, base: number): number => (base > 0 ? (value / base) * 100 : 0);
    return {
      portfolioId,
      percent,
      valueEur,
      toBuyEur,
      lines: positions.map((position) => {
        const value = current.get(position.id) ?? 0;
        const bought = planned.get(position.id) ?? 0;
        return {
          positionId: position.id,
          label: position.label,
          buyAssetId: position.buyAssetId,
          currentPct: share(value, valueEur),
          targetPct: position.targetPercentage,
          finalPct: share(value + bought, valueEur + toBuyEur),
          toBuyEur: bought,
        };
      }),
    };
  });
}

/** The line that ends furthest from its target; null when every one lands within half a point. */
export function furthestLine(portfolios: readonly DividedPortfolio[]): { portfolioId: string; label: string; driftPp: number } | null {
  let furthest: { portfolioId: string; label: string; driftPp: number } | null = null;
  for (const portfolio of portfolios) {
    for (const line of portfolio.lines) {
      const driftPp = line.finalPct - line.targetPct;
      if (Math.abs(driftPp) >= 0.5 && Math.abs(driftPp) > Math.abs(furthest?.driftPp ?? 0)) furthest = { portfolioId: portfolio.portfolioId, label: line.label, driftPp };
    }
  }
  return furthest;
}

/** The portfolios whose target changed after the plan was written: the plan keeps buying toward the old one until it is reviewed. */
export function changedTargets(plan: Pick<AccumulationPlan, 'positions' | 'split'>, portfolios: readonly Pick<Portfolio, 'id' | 'lines'>[]): string[] {
  return (plan.split ?? [])
    .map((share) => share.portfolioId)
    .filter((portfolioId) => {
      const portfolio = portfolios.find((candidate) => candidate.id === portfolioId);
      if (!portfolio) return true;
      const saved = new Map(plan.positions.filter((position) => position.portfolioId === portfolioId).map((position) => [position.id, position.targetPercentage]));
      const wanted = portfolio.lines.filter((line) => line.percent > 0);
      return wanted.length !== saved.size || wanted.some((line) => Math.abs((saved.get(`${portfolioId}:${lineKey(line)}`) ?? -1) - line.percent) > 0.005);
    });
}
