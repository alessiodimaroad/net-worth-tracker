'use client';

/** The salvadanai of the account (doc/guide/salvadanai.md), through /api/savings-jars only. */

import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { readSavingsJars, writeSavingsJars } from '@/lib/services/savingsJarService';
import type { SavingsJarsChange, SavingsJarsDocument } from '@/types/savingsJars';

const STALE_MS = 5 * 60 * 1000;

/** The read as options, for an imperative `fetchQuery` on the same cache (Rendimenti's «Aggiorna»). */
export function savingsJarsQueryOptions(ownerId: string) {
  return queryOptions<SavingsJarsDocument>({ queryKey: queryKeys.savingsJars.byOwner(ownerId), queryFn: () => readSavingsJars(ownerId), staleTime: STALE_MS });
}

export function useSavingsJars(ownerId: string | null | undefined, options?: { enabled?: boolean }) {
  return useQuery({ ...savingsJarsQueryOptions(ownerId || ''), enabled: !!ownerId && (options?.enabled ?? true) });
}

export function useChangeSavingsJars(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: SavingsJarsChange) => writeSavingsJars(ownerId, change),
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.savingsJars.byOwner(ownerId), document);
      // «Dai risparmi» moves an account.
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
    },
  });
}
