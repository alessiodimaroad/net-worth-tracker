'use client';

import { useMemo } from 'react';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Portfolio } from '@/types/portfolios';
import { calculateAssetValue } from '@/lib/services/assetService';
import { useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
import { usePortfolios } from '@/lib/hooks/usePortfolios';
import { unitPriceEur, type PlanDeps } from '@/lib/utils/accumulationPlanUtils';
import { buildPortfolioSplit } from '@/lib/utils/portfolioSlices';

/** What an account with one target reads: value and price, no fractions. */
export const PLAN_DEPS: PlanDeps = { valueOf: calculateAssetValue, priceOf: unitPriceEur };

const NO_PORTFOLIOS: Portfolio[] = [];
const NO_TRADES: AssetTransaction[] = [];

/**
 * What the accumulation plan's engine needs to read a divided plan: how much of every instrument each
 * portfolio holds. Without portfolios nothing is fetched and the deps are the constant ones.
 * `ready` is false until the ledger is in: with fractions at zero every figure of a divided plan would lie.
 */
export function usePlanDeps(ownerId: string, allAssets: Asset[]) {
  const portfoliosQuery = usePortfolios(ownerId);
  const portfolios = portfoliosQuery.data?.portfolios ?? NO_PORTFOLIOS;
  const assignments = portfoliosQuery.data?.assignments;
  const ledgerQuery = useAssetTransactions(ownerId, undefined, { enabled: portfolios.length > 0 });
  const transactions = ledgerQuery.data ?? NO_TRADES;

  const deps = useMemo((): PlanDeps => {
    if (portfolios.length === 0) return PLAN_DEPS;
    const { fractions } = buildPortfolioSplit({
      assets: allAssets,
      transactions,
      assignments: assignments ?? [],
      portfolioIds: portfolios.map((portfolio) => portfolio.id),
    });
    return { ...PLAN_DEPS, fractionOf: (assetId, portfolioId) => fractions.get(assetId)?.[portfolioId] ?? 0 };
  }, [portfolios, assignments, transactions, allAssets]);

  return {
    portfolios,
    transactions,
    deps,
    ready: portfoliosQuery.isSuccess && (portfolios.length === 0 || ledgerQuery.isSuccess),
    failed: portfoliosQuery.isError || ledgerQuery.isError,
    retry: () => {
      void portfoliosQuery.refetch();
      if (portfolios.length > 0) void ledgerQuery.refetch();
    },
  };
}
