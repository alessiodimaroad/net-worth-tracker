'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { getProvisionRows } from '@/lib/services/expenseService';
import { summarizeProvisions, type ProvisionSummary } from '@/lib/utils/provisions';

const NONE: ProvisionSummary[] = [];

export interface Provisions {
  items: ProvisionSummary[];
  /** The rows were read. While false the list is empty because it is unknown, not because there is none. */
  ready: boolean;
}

/**
 * The accantonamenti with what is left of each (lib/utils/provisions.ts): ONE read of the few rows that carry
 * `provision`, whatever their year, under `queryKeys.expenses.all` so every expense write refreshes it.
 */
export function useProvisions(ownerId: string | undefined, now: Date, options?: { enabled?: boolean }): Provisions {
  const { data } = useQuery({
    queryKey: queryKeys.expenses.provisions(ownerId ?? ''),
    queryFn: () => getProvisionRows(ownerId!),
    enabled: !!ownerId && (options?.enabled ?? true),
  });
  return useMemo(() => ({ items: data ? summarizeProvisions(data, now) : NONE, ready: !!data }), [data, now]);
}
