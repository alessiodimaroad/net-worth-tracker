'use client';

/** React Query hooks for the portfolios outside the wealth (doc/portafogli/README.md § Fase 2). */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  createExternalPortfolio,
  deleteExternalPortfolio,
  deleteExternalTrade,
  getLinkableExpenses,
  linkExternalExpenses,
  loadExternalPortfolios,
  movePortfolio,
  patchExternalPortfolio,
  saveExternalTrade,
  type ExternalLinkBody,
  type ExternalPortfolioPatch,
} from '@/lib/services/externalPortfolioService';
import type { ExternalPortfolioInput, ExternalPortfoliosState } from '@/types/externalPortfolios';

/**
 * Reading IS bringing the operations in step with the expenses, so a page that shows them reads again
 * at every visit (`staleTime` 0): the expenses change from many places that know nothing of this.
 */
export function useExternalPortfolios(ownerId: string | null | undefined, options?: { enabled?: boolean; staleTime?: number }) {
  const isDemo = useDemoMode();
  return useQuery<ExternalPortfoliosState>({
    queryKey: queryKeys.externalPortfolios.byOwner(ownerId || ''),
    queryFn: () => loadExternalPortfolios(ownerId!, isDemo),
    enabled: !!ownerId && (options?.enabled ?? true),
    staleTime: options?.staleTime ?? 0,
  });
}

function useStateMutation<V>(ownerId: string, mutationFn: (variables: V) => Promise<ExternalPortfoliosState>) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.externalPortfolios.byOwner(ownerId);
  return useMutation({
    mutationFn,
    // A read already on its way would land after the write with the picture of before.
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (state) => queryClient.setQueryData(queryKey, state),
  });
}

/** Create (`id` null) or replace; resolves with the id. */
export function useSaveExternalPortfolio(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string | null; input: ExternalPortfolioInput }) =>
      id ? { id, state: await patchExternalPortfolio(ownerId, id, { portfolio: input }) } : createExternalPortfolio(ownerId, input),
    onSuccess: ({ state }) => queryClient.setQueryData(queryKeys.externalPortfolios.byOwner(ownerId), state),
  });
}

export const usePatchExternalPortfolio = (ownerId: string, portfolioId: string) =>
  useStateMutation(ownerId, (patch: ExternalPortfolioPatch) => patchExternalPortfolio(ownerId, portfolioId, patch));

export const useDeleteExternalPortfolio = (ownerId: string) => useStateMutation(ownerId, (portfolioId: string) => deleteExternalPortfolio(ownerId, portfolioId));

export const useSaveExternalTrade = (ownerId: string, portfolioId: string) =>
  useStateMutation(ownerId, ({ id, trade }: { id: string | null; trade: Parameters<typeof saveExternalTrade>[3] }) => saveExternalTrade(ownerId, portfolioId, id, trade));

export const useDeleteExternalTrade = (ownerId: string, portfolioId: string) => useStateMutation(ownerId, (tradeId: string) => deleteExternalTrade(ownerId, portfolioId, tradeId));

export function useLinkExpenses(ownerId: string, portfolioId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (link: ExternalLinkBody) => linkExternalExpenses(ownerId, portfolioId, link),
    onSuccess: (state) => {
      queryClient.setQueryData(queryKeys.externalPortfolios.byOwner(ownerId), state);
      // The rows carry the link: the form opens on it.
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId) });
    },
  });
}

export function useLinkableExpenses(ownerId: string, portfolioId: string, categoryId: string | null, subCategoryId?: string) {
  return useQuery({
    queryKey: [...queryKeys.externalPortfolios.byOwner(ownerId), 'linkable', portfolioId, categoryId, subCategoryId ?? null],
    queryFn: () => getLinkableExpenses(ownerId, portfolioId, categoryId!, subCategoryId),
    enabled: !!ownerId && !!categoryId,
    staleTime: 0,
  });
}

export function useMovePortfolio(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ portfolioId, inNetWorth }: { portfolioId: string; inNetWorth: boolean }) => movePortfolio(ownerId, portfolioId, inNetWorth),
    onSuccess: () =>
      Promise.all([queryKeys.externalPortfolios.byOwner(ownerId), queryKeys.portfolios.byOwner(ownerId), queryKeys.dashboard.overview(ownerId)].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
