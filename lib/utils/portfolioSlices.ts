/**
 * Which part of every asset belongs to which portfolio (doc/portafogli/README.md § Quote).
 *
 * An asset WITH trades is split by its trades: each one says in percent where it goes, and the
 * quantities are replayed in the ledger's own order. An asset without trades (an account, a property)
 * is split by a direct assignment. Whatever nobody claims is OUTSIDE, so the parts always add up to
 * the whole asset. Pure and SDK-free.
 */

import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfolioAssignment, PortfolioShare } from '@/types/portfolios';
import { resolveAllocationRole } from '@/lib/utils/allocationUtils';
import { sliceFraction } from '@/lib/utils/assetSlice';
import { sortTransactionsForReplay } from '@/lib/utils/assetTransactionUtils';
import { isLoanAsset } from '@/types/assets';

/** The key of what no portfolio claims. Never a portfolio id (those are UUIDs). */
export const OUTSIDE = '__outside__';

const EPSILON = 1e-9;

export interface PortfolioQuantities {
  /** Units per portfolio id, plus `OUTSIDE`. Adds up to the asset's replayed quantity. */
  units: Record<string, number>;
  total: number;
  /**
   * Trades whose split takes from a portfolio more than it holds: a purchase was reassigned after
   * the sale. The missing part is taken from the others so the total stays right, and it is said.
   */
  oversoldTransactionIds: string[];
  /** Units that entered with no portfolio: a purchase, or the correction that opened the position. A sale never waits for one. */
  unassignedTransactionIds: string[];
}

/** The shares that count: known portfolios only, never above 100 in all. */
export function knownShares(shares: readonly PortfolioShare[] | undefined, portfolioIds: ReadonlySet<string>): PortfolioShare[] {
  return (shares ?? []).filter((share) => portfolioIds.has(share.portfolioId) && share.percent > 0);
}

function takeProportionally(units: Record<string, number>, amount: number): void {
  const total = Object.values(units).reduce((sum, value) => sum + value, 0);
  if (total <= EPSILON || amount <= 0) return;
  const keep = Math.max(0, total - amount) / total;
  for (const key of Object.keys(units)) units[key] *= keep;
}

/**
 * Replay the trades of ONE asset into units per portfolio.
 *
 * - buy (and an adjustment that opens the position): split by its shares, the rest outside;
 * - sell with shares: taken from the named portfolios, the rest from outside;
 * - sell without shares: taken from everyone in proportion to what each holds;
 * - adjustment (a split, a correction): everyone's units are rescaled to the new quantity.
 */
export function portfolioQuantities(
  transactions: readonly AssetTransaction[],
  portfolioIds: ReadonlySet<string>,
  /** After every trade, in replay order: the units before and after it, for whoever needs the history (portfolioReturns.ts). */
  onTrade?: (trade: AssetTransaction, before: Record<string, number>, after: Record<string, number>) => void
): PortfolioQuantities {
  const units: Record<string, number> = { [OUTSIDE]: 0 };
  const oversoldTransactionIds: string[] = [];
  const unassignedTransactionIds: string[] = [];
  const sum = () => Object.values(units).reduce((total, value) => total + value, 0);
  const add = (trade: AssetTransaction, shares: PortfolioShare[]) => {
    if (shares.length === 0) unassignedTransactionIds.push(trade.id);
    const { quantity } = trade;
    let left = quantity;
    for (const share of shares) {
      const part = (quantity * share.percent) / 100;
      units[share.portfolioId] = (units[share.portfolioId] ?? 0) + part;
      left -= part;
    }
    units[OUTSIDE] += Math.max(0, left);
  };

  const apply = (trade: AssetTransaction) => {
    const shares = knownShares(trade.portfolioShares, portfolioIds);
    if (trade.type === 'buy') {
      add(trade, shares);
    } else if (trade.type === 'sell') {
      if (shares.length === 0) {
        takeProportionally(units, trade.quantity);
        return;
      }
      let missing = 0;
      let left = trade.quantity;
      for (const share of shares) {
        const wanted = (trade.quantity * share.percent) / 100;
        const held = units[share.portfolioId] ?? 0;
        const taken = Math.min(wanted, held);
        units[share.portfolioId] = held - taken;
        missing += wanted - taken;
        left -= wanted;
      }
      const fromOutside = Math.max(0, left);
      const takenOutside = Math.min(fromOutside, units[OUTSIDE]);
      units[OUTSIDE] -= takenOutside;
      missing += fromOutside - takenOutside;
      // Rounded percents (33,33% of a large quantity) leave crumbs that are not an oversale.
      if (missing > Math.max(1e-6, trade.quantity * 1e-4)) oversoldTransactionIds.push(trade.id);
      takeProportionally(units, missing);
    } else {
      const before = sum();
      if (before <= EPSILON) add(trade, shares);
      else for (const key of Object.keys(units)) units[key] *= trade.quantity / before;
    }
  };

  for (const trade of sortTransactionsForReplay([...transactions])) {
    const before = onTrade && { ...units };
    apply(trade);
    if (onTrade && before) onTrade(trade, before, { ...units });
  }

  return { units, total: sum(), oversoldTransactionIds, unassignedTransactionIds };
}

export interface PortfolioSplit {
  /** Fraction (0-1) of each asset per portfolio id, plus `OUTSIDE`. Every asset adds up to 1. */
  fractions: Map<string, Record<string, number>>;
  /** Purchases no portfolio has yet, and that still count (the position is open). */
  unassignedTrades: AssetTransaction[];
  /** Names of the assets where a sale took more than its portfolio had. */
  oversoldAssetIds: string[];
}

export interface PortfolioSplitInput {
  assets: readonly Asset[];
  transactions: readonly AssetTransaction[];
  assignments: readonly PortfolioAssignment[];
  portfolioIds: readonly string[];
}

/** The fraction of every asset in every portfolio. A loan follows what it finances. */
export function buildPortfolioSplit({ assets, transactions, assignments, portfolioIds }: PortfolioSplitInput): PortfolioSplit {
  const ids = new Set(portfolioIds);
  const byAsset = new Map<string, AssetTransaction[]>();
  for (const trade of transactions) {
    const list = byAsset.get(trade.assetId);
    if (list) list.push(trade);
    else byAsset.set(trade.assetId, [trade]);
  }

  const fractions = new Map<string, Record<string, number>>();
  const unassignedTrades: AssetTransaction[] = [];
  const oversoldAssetIds: string[] = [];

  for (const asset of assets) {
    if (isLoanAsset(asset)) continue;
    const trades = byAsset.get(asset.id) ?? [];
    if (trades.length > 0) {
      const { units, total, oversoldTransactionIds, unassignedTransactionIds } = portfolioQuantities(trades, ids);
      if (oversoldTransactionIds.length > 0) oversoldAssetIds.push(asset.id);
      if (total <= EPSILON) {
        fractions.set(asset.id, { [OUTSIDE]: 1 });
        continue;
      }
      fractions.set(asset.id, Object.fromEntries(Object.entries(units).map(([key, value]) => [key, value / total])));
      unassignedTrades.push(...trades.filter((trade) => unassignedTransactionIds.includes(trade.id)));
      continue;
    }
    fractions.set(asset.id, directFractions(asset, assignments, ids));
  }

  for (const asset of assets) {
    if (!isLoanAsset(asset)) continue;
    const financed = asset.financedAssetId ? fractions.get(asset.financedAssetId) : undefined;
    fractions.set(asset.id, financed ?? { [OUTSIDE]: 1 });
  }

  return { fractions, unassignedTrades, oversoldAssetIds };
}

function directFractions(asset: Asset, assignments: readonly PortfolioAssignment[], ids: ReadonlySet<string>): Record<string, number> {
  const result: Record<string, number> = {};
  let assigned = 0;
  for (const assignment of assignments) {
    if (assignment.assetId !== asset.id || !ids.has(assignment.portfolioId)) continue;
    const fraction = Math.max(0, sliceFraction(assignment.slice, asset.quantity));
    result[assignment.portfolioId] = (result[assignment.portfolioId] ?? 0) + fraction;
    assigned += fraction;
  }
  // The balance fell under the euro assigned: everyone is rescaled, never more than the asset.
  if (assigned > 1) {
    for (const key of Object.keys(result)) result[key] /= assigned;
    assigned = 1;
  }
  result[OUTSIDE] = 1 - assigned;
  return result;
}

/**
 * The assets of one portfolio (or `OUTSIDE`): the same documents with the quantity and the debt cut
 * to its fraction. The average cost stays the WHOLE instrument's, because that is what the broker
 * taxes on a sale. Assets it holds nothing of are left out.
 */
export function assetsForPortfolio(assets: readonly Asset[], split: PortfolioSplit, portfolioId: string): Asset[] {
  const result: Asset[] = [];
  for (const asset of assets) {
    const fraction = split.fractions.get(asset.id)?.[portfolioId] ?? 0;
    if (fraction <= EPSILON) continue;
    result.push(
      fraction >= 1 - EPSILON
        ? asset
        : {
            ...asset,
            quantity: asset.quantity * fraction,
            ...(asset.outstandingDebt !== undefined ? { outstandingDebt: asset.outstandingDebt * fraction } : {}),
          }
    );
  }
  return result;
}

/** What each portfolio would sell if a sale followed the quotas: the split a sale starts from, whole percents adding up to 100. */
export function proposeSellShares(quantities: PortfolioQuantities): PortfolioShare[] {
  if (quantities.total <= EPSILON) return [];
  const rows = Object.entries(quantities.units)
    .filter(([, units]) => units > EPSILON)
    .map(([portfolioId, units]) => ({ portfolioId, percent: Math.round((units / quantities.total) * 10000) / 100 }));
  return rows.filter((row) => row.portfolioId !== OUTSIDE && row.percent > 0);
}

/** The portfolio a sale takes too much from, with what it has; null when the sale fits. */
export function findOversold(
  before: PortfolioQuantities,
  quantity: number,
  shares: readonly PortfolioShare[]
): { portfolioId: string; wanted: number; held: number } | null {
  const tolerance = Math.max(1e-6, quantity * 1e-4);
  let left = 100;
  for (const share of shares) {
    left -= share.percent;
    const wanted = (quantity * share.percent) / 100;
    const held = before.units[share.portfolioId] ?? 0;
    if (wanted > held + tolerance) return { portfolioId: share.portfolioId, wanted, held };
  }
  const wanted = (quantity * Math.max(0, left)) / 100;
  const held = before.units[OUTSIDE] ?? 0;
  return shares.length > 0 && wanted > held + tolerance ? { portfolioId: OUTSIDE, wanted, held } : null;
}

/** The operations a split can be given to in one go: never a sale, and only while the position is open. Newest first. */
export function assignableTrades(
  transactions: readonly AssetTransaction[],
  split: PortfolioSplit,
  assetById: ReadonlyMap<string, Asset>,
  includeAssigned: boolean
): AssetTransaction[] {
  const open = new Set(split.unassignedTrades.map((trade) => trade.id));
  return transactions
    .filter((trade) => open.has(trade.id) || (includeAssigned && trade.type === 'buy' && (assetById.get(trade.assetId)?.quantity ?? 0) > EPSILON))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** What is divided directly: in the allocation, worth something, with no trades. A loan follows what it finances. */
export function directAssets(assets: readonly Asset[], transactions: readonly AssetTransaction[]): Asset[] {
  const traded = new Set(transactions.map((trade) => trade.assetId));
  return assets.filter((asset) => !traded.has(asset.id) && !isLoanAsset(asset) && resolveAllocationRole(asset) !== 'excluded' && Math.abs(asset.quantity) > EPSILON);
}
