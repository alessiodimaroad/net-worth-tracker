/**
 * The separate portfolios on the Panoramica: what each is worth today, what it gained since it is
 * measured, and whether it is on its own target. Nothing is computed anew: the value and the status are
 * Allocazione's (`summarizePortfolios`), the gain is Rendimenti's (`measurePortfolioReturns`) with TWO
 * differences. It starts at the first trade and not at the first snapshot: what a purchase cost is in
 * the ledger, so an account that has just begun saving its months has a gain too. And the running month
 * is priced now and not at its last snapshot, so gain and value on one row speak of the same moment.
 *
 * A portfolio outside the wealth never enters: it lives in collections of its own.
 */

import { calculateAssetValue } from '@/lib/services/assetService';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { summarizePortfolios } from '@/lib/utils/portfolioBalance';
import { describePortfolioStatus } from '@/lib/utils/portfolioNarrative';
import { measurePortfolioReturns, type PortfolioReturnMonth } from '@/lib/utils/portfolioReturns';
import { buildPortfolioSplit, OUTSIDE } from '@/lib/utils/portfolioSlices';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfoliosDocument } from '@/types/portfolios';

export interface PortfolioPulseRow {
  /** A portfolio's id, or `OUTSIDE`. */
  id: string;
  name: string;
  /** Today, liquidity included. */
  value: number;
  /** «in linea», «2 voci fuori soglia»…; null for what is outside: it has no target. */
  status: string | null;
  /** Euro and percent earned by the instruments since `from`; null when nothing could be measured. */
  gain: number | null;
  returnPct: number | null;
  from: PortfolioReturnMonth | null;
  /** The last month measured, only when an instrument has no price today. */
  until: PortfolioReturnMonth | null;
}

export interface PortfolioPulse {
  rows: PortfolioPulseRow[];
}

const monthIndex = ({ year, month }: PortfolioReturnMonth) => year * 12 + month - 1;

/** Today's prices as the running month's snapshot; an instrument with no price stays unpriced. */
function liveSnapshot(assets: readonly Asset[], now: Date): MonthlySnapshot {
  const byAsset = assets.flatMap((asset) => {
    const totalValue = calculateAssetValue(asset);
    return asset.quantity > 0 && totalValue > 0
      ? [{ assetId: asset.id, ticker: asset.ticker, name: asset.name, quantity: asset.quantity, price: asset.currentPrice, totalValue }]
      : [];
  });
  return { ...getItalyMonthYear(now), byAsset, createdAt: now } as unknown as MonthlySnapshot;
}

/** Null without portfolios: the tile then does not exist. `dividends` null = not read, so no gain is claimed. */
export function buildPortfolioPulse(input: {
  document: PortfoliosDocument;
  assets: Asset[];
  snapshots: readonly MonthlySnapshot[];
  transactions: readonly AssetTransaction[];
  dividends: readonly DividendReceipt[] | null;
  now: Date;
}): PortfolioPulse | null {
  const { document, assets, transactions, dividends, now } = input;
  if (document.portfolios.length === 0) return null;
  const portfolioIds = document.portfolios.map((portfolio) => portfolio.id);
  const split = buildPortfolioSplit({ assets, transactions, assignments: document.assignments, portfolioIds });
  const summary = summarizePortfolios(document.portfolios, assets, split, calculateAssetValue);

  const running = getItalyMonthYear(now);
  const saved = input.snapshots.filter((snapshot) => !snapshot.isDummy && monthIndex(snapshot) < monthIndex(running));
  const first = transactions.reduce((earliest, trade) => Math.min(earliest, monthIndex(getItalyMonthYear(trade.date))), monthIndex(running));
  const returns = dividends === null ? [] : measurePortfolioReturns({
    portfolioIds,
    assetIds: new Set(assets.map((asset) => asset.id)),
    snapshots: [...saved, liveSnapshot(assets, now)],
    transactions,
    dividends,
    from: { year: Math.floor(first / 12), month: (first % 12) + 1 },
    to: running,
    now,
  });
  const returnById = new Map(returns.map((row) => [row.portfolioId, row]));

  const toRow = (id: string, name: string, value: number, status: string | null): PortfolioPulseRow => {
    const measured = returnById.get(id);
    return {
      id,
      name,
      value,
      status,
      gain: measured?.gain ?? null,
      returnPct: measured?.returnPct ?? null,
      from: measured?.from ?? null,
      until: measured?.endsEarly ? measured.to : null,
    };
  };
  return {
    rows: [
      ...summary.rows.map(({ portfolio, balance, value }) => toRow(portfolio.id, portfolio.name, value, describePortfolioStatus(balance))),
      ...(Math.abs(summary.outside.value) >= 0.5 ? [toRow(OUTSIDE, OUTSIDE_LABEL, summary.outside.value, null)] : []),
    ],
  };
}
