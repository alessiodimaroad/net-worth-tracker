/**
 * «Investito nel {anno}»: how much went into securities this year, in how many operations, and into
 * which classes — for the whole wealth and for each separate portfolio (doc/guide/patrimonio.md
 * § Investito nell'anno). Pure and Firebase-free: the Panoramica's payload and the Patrimonio page
 * build it from the same trades, so the two tiles cannot disagree.
 */
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Portfolio } from '@/types/portfolios';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { ASSET_CLASS_LABELS, assetClassSequenceIndex } from '@/lib/utils/allocationUtils';
import { assetClassLegs } from '@/lib/utils/assetDisplayClass';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { knownShares, OUTSIDE } from '@/lib/utils/portfolioSlices';

/** The purchases of an instrument deleted since, its ledger kept: the money was spent, its class is unknown. */
const UNKNOWN_CLASS = 'unknown';
const UNKNOWN_LABEL = 'Strumenti eliminati';

export interface InvestedClass {
  assetClass: string;
  label: string;
  value: number;
  /** Share of its own group's purchases, 0-100. */
  pct: number;
}

export interface PortfolioInvestments {
  id: string;
  name: string;
  bought: number;
  /** Purchases that went at least in part to this portfolio: a divided one counts in each. */
  buyCount: number;
  classes: InvestedClass[];
}

export interface YearInvestments {
  year: number;
  /** Paid for the purchases, commissions included. */
  bought: number;
  /** Received from the sales, commissions taken out. */
  sold: number;
  buyCount: number;
  sellCount: number;
  classes: InvestedClass[];
  /** One row per portfolio in the reader's order, then what no portfolio took; empty without portfolios. */
  portfolios: PortfolioInvestments[];
}

interface Bucket {
  bought: number;
  buyCount: number;
  byClass: Map<string, number>;
}

const emptyBucket = (): Bucket => ({ bought: 0, buyCount: 0, byClass: new Map() });

function addPurchase(bucket: Bucket, amount: number, legs: ReadonlyArray<{ assetClass: string; weight: number }>): void {
  bucket.bought += amount;
  bucket.buyCount += 1;
  for (const leg of legs) {
    bucket.byClass.set(leg.assetClass, (bucket.byClass.get(leg.assetClass) ?? 0) + (amount * leg.weight) / 100);
  }
}

/** Classes in the app's fixed order, so a class has the same place and hue in every bar. */
function toClasses(bucket: Bucket): InvestedClass[] {
  return [...bucket.byClass]
    .filter(([, value]) => value > 0)
    .sort(([a], [b]) => assetClassSequenceIndex(a) - assetClassSequenceIndex(b))
    .map(([assetClass, value]) => ({
      assetClass,
      label: assetClass === UNKNOWN_CLASS ? UNKNOWN_LABEL : (ASSET_CLASS_LABELS[assetClass] ?? assetClass),
      value,
      pct: (value / bucket.bought) * 100,
    }));
}

/**
 * Null when the account never registered a trade: there is nothing to measure and the tile does not
 * exist. A year without purchases is a measured zero. Opening positions and corrections move no money
 * (as in `summarizeMonthTrades`, whose amounts these are).
 */
export function summarizeYearInvestments(
  transactions: readonly AssetTransaction[],
  assets: readonly Asset[],
  portfolios: readonly Pick<Portfolio, 'id' | 'name'>[],
  year: number,
): YearInvestments | null {
  const trades = transactions.filter((trade) => !trade.isBaseline && trade.type !== 'adjustment');
  if (trades.length === 0) return null;

  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const ids = new Set(portfolios.map((portfolio) => portfolio.id));
  const total = emptyBucket();
  const buckets = new Map<string, Bucket>([...ids, OUTSIDE].map((id) => [id, emptyBucket()]));
  let sold = 0;
  let sellCount = 0;

  for (const trade of trades) {
    if (getItalyMonthYear(trade.date).year !== year) continue;
    const gross = trade.quantity * trade.priceEur;
    if (trade.type === 'sell') {
      sold += gross - (trade.fees ?? 0);
      sellCount += 1;
      continue;
    }
    const amount = gross + (trade.fees ?? 0);
    const asset = assetsById.get(trade.assetId);
    const legs = asset ? assetClassLegs(asset) : [{ assetClass: UNKNOWN_CLASS, weight: 100 }];
    addPurchase(total, amount, legs);

    const shares = knownShares(trade.portfolioShares, ids);
    let assigned = 0;
    for (const share of shares) {
      assigned += share.percent;
      addPurchase(buckets.get(share.portfolioId)!, (amount * share.percent) / 100, legs);
    }
    // Under a hundredth of a point it is the rounding of a division typed in units, not money left out.
    if (assigned < 99.99) addPurchase(buckets.get(OUTSIDE)!, (amount * (100 - assigned)) / 100, legs);
  }

  const toRow = (id: string, name: string): PortfolioInvestments => {
    const bucket = buckets.get(id)!;
    return { id, name, bought: bucket.bought, buyCount: bucket.buyCount, classes: toClasses(bucket) };
  };
  const rows = portfolios.map((portfolio) => toRow(portfolio.id, portfolio.name));
  if (rows.length > 0 && buckets.get(OUTSIDE)!.buyCount > 0) rows.push(toRow(OUTSIDE, OUTSIDE_LABEL));

  return { year, bought: total.bought, sold, buyCount: total.buyCount, sellCount, classes: toClasses(total), portfolios: rows };
}
