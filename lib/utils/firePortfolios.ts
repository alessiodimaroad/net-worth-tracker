/**
 * Which portfolios count for the FIRE (doc/portafogli/README.md § Fase 4, D-PF22…): the ONE choice of «Il mio piano»,
 * applied before the capital and the weights are read, so every tab follows it.
 *
 * The choice cuts the INSTRUMENTS and the accounts to the chosen portfolios' parts. It never touches what follows a switch of
 * its own or never enters the capital: the pension funds (the lock), real estate and the loans that finance it.
 * No choice, or a choice whose portfolios are all gone = null: the caller goes on exactly as without portfolios. Pure.
 */
import type { Asset, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Portfolio, PortfoliosDocument } from '@/types/portfolios';
import { isLoanAsset } from '@/types/assets';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { resolveAllocationRole } from '@/lib/utils/allocationUtils';
import { findDefaultGoldSubCategory } from '@/lib/utils/monteCarloMarket';
import { assetsForPortfolio, buildPortfolioSplit, OUTSIDE, type PortfolioSplit } from '@/lib/utils/portfolioSlices';

/** What no portfolio claims, in a list of what the plan leaves out: «fuori: Fuori dai portafogli» would say it twice. */
export const OUTSIDE_FIRE_NAME = 'Senza portafoglio';

export interface FirePortfolioScopeInput {
  /** `firePortfolioIds`: the portfolio ids that count, plus `OUTSIDE`. */
  selection: readonly string[];
  document: Pick<PortfoliosDocument, 'portfolios' | 'assignments'>;
  transactions: readonly AssetTransaction[];
}

export interface FirePortfolioPart {
  id: string;
  name: string;
  /** Market value today, liquidity included; pension funds, real estate and loans are not in it. */
  value: number;
  selected: boolean;
}

export interface FirePortfolioScope {
  /** The assets that count, each cut to the chosen part; same ids. */
  assets: Asset[];
  /** The chosen fraction (0–1) of an asset: a reader that holds the WHOLE asset scales by it. */
  fractionOf: (assetId: string) => number;
  /** The chosen portfolios' targets, weighed by what each holds. No key at all = nothing to weigh, the holdings speak. */
  targets: AssetAllocationTarget;
  parts: FirePortfolioPart[];
  /** Liquidity of the parts that do not count: it covers the emergency fund first. */
  cashLeftOut: number;
}

/** «A», «A e B», «A, B e C». */
export const joinNames = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);

/** The ids of a saved choice that still mean something; null = no choice. */
export function resolveFireSelection(selection: readonly string[] | null | undefined, portfolios: readonly Pick<Portfolio, 'id'>[]): string[] | null {
  if (!selection || portfolios.length === 0) return null;
  const known = selection.filter((id) => id === OUTSIDE || portfolios.some((portfolio) => portfolio.id === id));
  return known.length > 0 ? known : null;
}

/** Counted by a rule of its own (the pension lock) or never in the capital: the choice does not cut it. */
const followsItsOwnRule = (asset: Asset): boolean => asset.type === 'pensionFund' || isLoanAsset(asset) || asset.assetClass === 'realestate';

const legsOf = (asset: Asset) =>
  asset.composition && asset.composition.length > 0
    ? asset.composition.map((leg) => ({ assetClass: leg.assetClass, subCategory: leg.subCategory, share: leg.percentage / 100 }))
    : [{ assetClass: asset.assetClass, subCategory: asset.subCategory, share: 1 }];

interface Holdings {
  /** Market value of the instruments a target weighs: liquidity, real estate and what Allocazione leaves out are not among them. */
  instruments: number;
  cash: number;
  value: number;
  /** Notional per class, the gold apart, of the same instruments. */
  byClass: Map<AssetClass, number>;
  gold: number;
}

function readHoldings(assets: readonly Asset[], valueOf: (asset: Asset) => number, isGold: (name: string | undefined) => boolean): Holdings {
  const out: Holdings = { instruments: 0, cash: 0, value: 0, byClass: new Map(), gold: 0 };
  for (const asset of assets) {
    if (followsItsOwnRule(asset)) continue;
    const value = valueOf(asset);
    out.value += value;
    const counted = resolveAllocationRole(asset) !== 'excluded';
    for (const leg of legsOf(asset)) {
      const market = value * leg.share;
      if (leg.assetClass === 'cash') out.cash += market;
      else if (counted && leg.assetClass !== 'realestate') {
        const notional = market * (asset.leverageRatio ?? 1);
        out.instruments += market;
        out.byClass.set(leg.assetClass, (out.byClass.get(leg.assetClass) ?? 0) + notional);
        if (leg.assetClass === 'commodity' && isGold(leg.subCategory)) out.gold += notional;
      }
    }
  }
  return out;
}

/** Percent per class (and gold) of one portfolio's own target, cash included when it has a target. */
function targetOfPortfolio(portfolio: Portfolio, held: Holdings, isGold: (name: string | undefined) => boolean): { byClass: Map<AssetClass, number>; gold: number; cash: number } {
  const byClass = new Map<AssetClass, number>();
  let gold = 0;
  const heldCommodity = held.byClass.get('commodity') ?? 0;
  for (const line of portfolio.lines) {
    byClass.set(line.assetClass, (byClass.get(line.assetClass) ?? 0) + line.percent);
    if (line.assetClass !== 'commodity') continue;
    // «Materie prime» with no sub-category: gold as much as the portfolio holds of it (RG, the seed's own rule).
    if (line.subCategory) gold += isGold(line.subCategory) ? line.percent : 0;
    else gold += heldCommodity > 0 ? line.percent * (held.gold / heldCommodity) : 0;
  }
  const cashPct = Math.min(99, Math.max(0, portfolio.cashTargetPct ?? 0));
  return { byClass, gold, cash: (cashPct / (100 - cashPct)) * 100 };
}

const COMMODITY_REST = 'Altre materie prime';

/**
 * D-PF23: each chosen portfolio brings its target in euro, `value × percent`; the sum is the target of the plan.
 * What is outside every portfolio has no target: it brings what it is made of today.
 */
function mixTargets(rows: Array<{ portfolio: Portfolio | null; held: Holdings }>, isGold: (name: string | undefined) => boolean, goldName: string | null): AssetAllocationTarget {
  // Nothing bought yet anywhere: the portfolios weigh the same, the empty outside nothing.
  const empty = rows.every((row) => row.held.instruments <= 0);
  const euro = new Map<AssetClass, number>();
  let gold = 0;
  let total = 0;
  const add = (assetClass: AssetClass, amount: number) => euro.set(assetClass, (euro.get(assetClass) ?? 0) + amount);
  for (const { portfolio, held } of rows) {
    if (!portfolio) {
      for (const [assetClass, amount] of held.byClass) add(assetClass, amount);
      gold += held.gold;
      total += held.instruments;
      continue;
    }
    const base = empty ? 1 : Math.max(0, held.instruments);
    const target = targetOfPortfolio(portfolio, held, isGold);
    for (const [assetClass, percent] of target.byClass) add(assetClass, (base * percent) / 100);
    gold += (base * target.gold) / 100;
    const cash = (base * target.cash) / 100;
    if (cash > 0) add('cash', cash);
    total += base + cash;
  }
  if (!(total > 0)) return {};
  const targets: AssetAllocationTarget = {};
  for (const [assetClass, amount] of euro) if (amount > 0) targets[assetClass] = { targetPercentage: (amount / total) * 100 };
  const commodity = euro.get('commodity') ?? 0;
  if (commodity > 0) {
    const goldPct = goldName ? (gold / commodity) * 100 : 0;
    targets.commodity = {
      ...targets.commodity,
      subCategoryConfig: { enabled: true, categories: goldName ? [goldName, COMMODITY_REST] : [COMMODITY_REST] },
      subTargets: { ...(goldName ? { [goldName]: goldPct } : {}), [COMMODITY_REST]: 100 - goldPct },
    };
  }
  return targets;
}

/** The value of every portfolio and of the rest, for the rows of the choice; the order is the reader's own, the rest last. */
export function listFireParts(
  input: { selection: readonly string[] | null; document: FirePortfolioScopeInput['document']; split: PortfolioSplit; assets: readonly Asset[]; valueOf: (asset: Asset) => number },
): FirePortfolioPart[] {
  const { selection, document, split, assets, valueOf } = input;
  return [...document.portfolios.map(({ id, name }) => ({ id, name })), { id: OUTSIDE, name: OUTSIDE_LABEL }].map(({ id, name }) => ({
    id,
    name,
    value: readHoldings(assetsForPortfolio(assets, split, id), valueOf, () => false).value,
    selected: selection?.includes(id) ?? true,
  }));
}

export function splitForFire({ document, transactions, assets }: Pick<FirePortfolioScopeInput, 'document' | 'transactions'> & { assets: readonly Asset[] }): PortfolioSplit {
  return buildPortfolioSplit({ assets, transactions, assignments: document.assignments, portfolioIds: document.portfolios.map((portfolio) => portfolio.id) });
}

/** The choice applied to the account; null without one. `goldSubCategory` is the market's (RG). */
export function resolveFirePortfolioScope(
  input: FirePortfolioScopeInput,
  assets: readonly Asset[],
  valueOf: (asset: Asset) => number,
  goldSubCategory: string | null,
): FirePortfolioScope | null {
  const selection = resolveFireSelection(input.selection, input.document.portfolios);
  if (!selection) return null;
  const isGold = (name: string | undefined) => !!goldSubCategory && !!name && (name === goldSubCategory || findDefaultGoldSubCategory([name]) !== null);
  const split = splitForFire({ ...input, assets });
  const fractions = new Map<string, number>();
  const chosen: Asset[] = [];
  for (const asset of assets) {
    const shares = split.fractions.get(asset.id) ?? { [OUTSIDE]: 1 };
    const sum = followsItsOwnRule(asset) ? 1 : selection.reduce((total, id) => total + (shares[id] ?? 0), 0);
    const fraction = sum >= 1 - 1e-9 ? 1 : sum;
    fractions.set(asset.id, fraction);
    if (fraction <= 1e-9) continue;
    chosen.push(fraction === 1 ? asset : { ...asset, quantity: asset.quantity * fraction, ...(asset.outstandingDebt !== undefined ? { outstandingDebt: asset.outstandingDebt * fraction } : {}) });
  }
  const parts = listFireParts({ selection, document: input.document, split, assets, valueOf });
  const holdingsOf = (id: string) => readHoldings(assetsForPortfolio(assets, split, id), valueOf, isGold);
  const rows = selection.map((id) => ({ portfolio: input.document.portfolios.find((portfolio) => portfolio.id === id) ?? null, held: holdingsOf(id) }));
  return {
    assets: chosen,
    fractionOf: (assetId) => fractions.get(assetId) ?? 1,
    targets: mixTargets(rows, isGold, goldSubCategory),
    parts,
    cashLeftOut: Math.max(0, parts.filter((part) => !part.selected).reduce((sum, part) => sum + holdingsOf(part.id).cash, 0)),
  };
}
