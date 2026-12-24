'use client';

import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { queryKeys } from '@/lib/query/queryKeys';
import { getUserPreferences, setUserPreferences } from '@/lib/services/userPreferencesService';
import { toggleExcludedMonth } from '@/lib/utils/spendingTrend';

const NONE: readonly string[] = [];

/**
 * The months the viewer took out of the mean of «Andamento del mese», on their account: the phone and
 * the computer read the same mean. An unread document is «none taken out». In demo mode nothing is written.
 */
export function useTrendExcludedMonths() {
  const { user } = useAuth();
  const isDemo = useDemoMode();
  const queryClient = useQueryClient();
  const uid = user?.uid ?? '';
  const options = queryOptions({
    queryKey: queryKeys.trendExcludedMonths.all(uid),
    queryFn: async () => (await getUserPreferences(uid)).trendExcludedMonths ?? [],
  });
  const { data } = useQuery({ ...options, enabled: uid !== '' });
  const excluded = data ?? NONE;

  const toggle = async (key: string) => {
    if (uid === '') return;
    try {
      // A tap before the list is read waits for it: writing from nothing would erase the stored months.
      const current = await queryClient.ensureQueryData(options);
      // A reread already on its way would land the old list over this tap.
      await queryClient.cancelQueries({ queryKey: options.queryKey });
      const next = toggleExcludedMonth(current, key);
      queryClient.setQueryData(options.queryKey, next);
      if (!isDemo) await setUserPreferences(uid, { trendExcludedMonths: next });
    } catch (error) {
      console.error('Error saving the months of the mean:', error);
      toast.error('I mesi della media non sono stati salvati. Riprova.');
      void queryClient.invalidateQueries({ queryKey: options.queryKey });
    }
  };

  return { excluded, toggle };
}
