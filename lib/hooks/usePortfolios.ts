'use client';

/** React Query hooks for the separate portfolios (`portfolios/{ownerId}`, doc/portafogli/README.md). */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { assignPortfolioShares } from '@/lib/services/assetTransactionService';
import {
  createPortfolio,
  deletePortfolio,
  getPortfolios,
  saveAssignments,
  saveCashView,
  saveSubCategories,
  updatePortfolio,
  type SubCategoryChange,
} from '@/lib/services/portfolioService';
import type { CashView, PortfolioInput, PortfolioShare, PortfoliosDocument } from '@/types/portfolios';

/** The owner's portfolios; an empty list = the app with one target, as it was. */
export function usePortfolios(ownerId: string | null | undefined, options?: { enabled?: boolean }) {
  return useQuery<PortfoliosDocument>({
    queryKey: queryKeys.portfolios.byOwner(ownerId || ''),
    queryFn: () => getPortfolios(ownerId!),
    enabled: !!ownerId && (options?.enabled ?? true),
  });
}

/** Create (`id` null) or replace a portfolio; resolves with its id, so an operation can pick it at once. */
export function useSavePortfolio(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string | null; input: PortfolioInput }): Promise<{ id: string; document: PortfoliosDocument }> => {
      if (id) return { id, document: await updatePortfolio(ownerId, id, input) };
      const created = await createPortfolio(ownerId, input);
      return { id: created.portfolio.id, document: created.document };
    },
    onSuccess: ({ document }) => {
      queryClient.setQueryData(queryKeys.portfolios.byOwner(ownerId), document);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}

export function useDeletePortfolio(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (portfolioId: string) => deletePortfolio(ownerId, portfolioId),
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.portfolios.byOwner(ownerId), document);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}

/** The liquidity switch: the page moves at the tap and the choice is saved behind it; a failed save goes back. */
export function useSaveCashView(ownerId: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.portfolios.byOwner(ownerId);
  return useMutation({
    mutationFn: ({ portfolioId, cashView }: { portfolioId: string | null; cashView: CashView }) => saveCashView(ownerId, portfolioId, cashView),
    onMutate: async ({ portfolioId, cashView }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<PortfoliosDocument>(queryKey);
      if (previous) {
        queryClient.setQueryData<PortfoliosDocument>(queryKey, portfolioId
          ? { ...previous, portfolios: previous.portfolios.map((portfolio) => (portfolio.id === portfolioId ? { ...portfolio, cashView } : portfolio)) }
          : { ...previous, totalCashView: cashView });
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

export function useSaveAssignments(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (assignments: Parameters<typeof saveAssignments>[1]) => saveAssignments(ownerId, assignments),
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.portfolios.byOwner(ownerId), document);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}

export function useAssignTrades(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ transactionIds, shares }: { transactionIds: string[]; shares: PortfolioShare[] }) =>
      assignPortfolioShares(ownerId, transactionIds, shares),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assetTransactions.all(ownerId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}

export function useSaveSubCategories(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: SubCategoryChange[]) => saveSubCategories(ownerId, changes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}
