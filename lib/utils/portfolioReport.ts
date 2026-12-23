/**
 * The separate portfolios for whoever writes them down — the periodic email, the PDF, the assistant.
 * With portfolios in use none of the three judges the total any more (D-PF2): each says one row per
 * portfolio, measured on that portfolio's own target, and what stays outside.
 */

import { calculateAssetValue } from '@/lib/services/assetService';
import { summarizePortfolios } from '@/lib/utils/portfolioBalance';
import { describePortfolioStatus, HORIZON_LABELS } from '@/lib/utils/portfolioNarrative';
import type { PortfolioReturn } from '@/lib/utils/portfolioReturns';
import { buildPortfolioSplit } from '@/lib/utils/portfolioSlices';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfolioReport, PortfoliosDocument } from '@/types/portfolios';

/** Null without portfolios: the caller then says what it always said. `until` cuts the ledger at the period's end. */
export function buildPortfolioReport(input: {
  document: PortfoliosDocument;
  assets: Asset[];
  transactions: readonly AssetTransaction[];
  until?: Date;
  /** The returns over the report's period, when its writer says them. */
  returns?: readonly PortfolioReturn[];
}): PortfolioReport | null {
  const { document, assets, until } = input;
  if (document.portfolios.length === 0) return null;
  const transactions = until ? input.transactions.filter((trade) => trade.date <= until) : input.transactions;
  const split = buildPortfolioSplit({ assets, transactions, assignments: document.assignments, portfolioIds: document.portfolios.map((portfolio) => portfolio.id) });
  // Always on the instruments alone: a written report must not change because of a switch on a page.
  const portfolios = document.portfolios.map((portfolio) => ({ ...portfolio, cashView: 'separate' as const }));
  const summary = summarizePortfolios(portfolios, assets, split, calculateAssetValue);
  const returnById = new Map((input.returns ?? []).map((row) => [row.portfolioId, row]));
  return {
    rows: summary.rows.map(({ portfolio, balance, value }) => ({
      name: portfolio.name,
      ...(portfolio.horizon ? { horizonLabel: HORIZON_LABELS[portfolio.horizon] } : {}),
      value,
      cashValue: balance.cashValue,
      status: describePortfolioStatus(balance),
      unclassifiedValue: balance.unclassified.value,
      ...(returnById.has(portfolio.id) ? { returnPct: returnById.get(portfolio.id)!.returnPct, gain: returnById.get(portfolio.id)!.gain } : {}),
      lines: balance.lines.map((line) => ({
        label: line.label,
        currentPct: line.currentPct,
        targetPct: line.targetPct,
        differenceValue: line.differenceValue,
        offTarget: balance.canOrder && line.action !== 'OK',
      })),
    })),
    outsideValue: summary.outside.value,
  };
}
