/**
 * DIVIDENDI PAGE
 *
 * «Quanto rendono i miei flussi?» as a page of its own (owner, 2026-12-24), the last entry of «Investimenti». It was a
 * tab of Cashflow until that day: `?tab=dividends` there redirects here. A payment received is still an income row of
 * Cashflow: what moved is the page that reads the registry, not the money.
 *
 * The list and the server's measures are ONE request (`useDividendRegistry`, `useDividendStats`); a write rereads it with
 * the instruments and the expenses, because a payment writes a cashflow row and credits an account.
 *
 * The content is the page, so it is not lazy: it ships with the route's own chunk.
 */

'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Settings } from 'lucide-react';
import { DividendTrackingTab } from '@/components/dividends/DividendTrackingTab';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useAssets } from '@/lib/hooks/useAssets';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { dividendStatsQueryKey, useDividendRegistry } from '@/lib/hooks/useDividendStats';
import { useFreshness } from '@/lib/hooks/useFreshness';
import { queryKeys } from '@/lib/query/queryKeys';
import type { Asset } from '@/types/assets';
import type { Dividend } from '@/types/dividend';

const EMPTY_DIVIDENDS: Dividend[] = [];
const EMPTY_ASSETS: Asset[] = [];

export default function DividendiPage() {
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();
  const isDemo = useDemoMode();
  const assetsQuery = useAssets(ownerId);
  const { data: allAssets = EMPTY_ASSETS, isLoading: assetsLoading, isError: assetsError } = assetsQuery;
  const { data: dividends = EMPTY_DIVIDENDS, isLoading: dividendsLoading, isError: dividendsError } = useDividendRegistry(ownerId);
  const freshness = useFreshness([assetsQuery]);
  // Equity and bonds (a bond's coupons are recorded as dividend entries).
  const assets = useMemo(() => allAssets.filter((a) => a.assetClass === 'equity' || a.assetClass === 'bonds'), [allAssets]);

  const handleRefresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: dividendStatsQueryKey(ownerId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId || '') }),
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId || '') }),
    ]);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Dividendi"
        freshness={freshness}
        actions={
          <div className="flex items-center gap-2">
            {/* The content owns the dialogs, so the header only dispatches. Both are desktop-only: on a phone the add
                button sits beside the period axis. With nothing recorded the empty Pagamenti tile owns both actions. */}
            {dividends.length > 0 && (
              <>
                <Button
                  size="sm"
                  disabled={isDemo}
                  aria-label={isDemo ? 'Aggiungi dividendo — non disponibile in modalità demo' : 'Aggiungi dividendo'}
                  title={isDemo ? 'Non disponibile in modalità demo' : undefined}
                  onClick={() => window.dispatchEvent(new CustomEvent('cashflow:add-dividend'))}
                  className="hidden desktop:flex"
                >
                  <Plus className="h-4 w-4" />
                  Aggiungi dividendo
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={isDemo}
                  aria-label={
                    isDemo ? 'Scarica dividendi storici — non disponibile in modalità demo' : 'Scarica dividendi storici per gli asset con ISIN'
                  }
                  title={isDemo ? 'Non disponibile in modalità demo' : 'Scarica dividendi storici'}
                  onClick={() => window.dispatchEvent(new CustomEvent('cashflow:scrape-dividends'))}
                  className="hidden desktop:flex"
                >
                  <Download className="h-4 w-4" />
                </Button>
              </>
            )}
            <Button size="icon" variant="ghost" asChild aria-label="Impostazioni dei dividendi" title="Impostazioni dei dividendi" className="size-11 desktop:size-9">
              <Link href="/dashboard/settings?tab=cashflow&focus=dividendi">
                <Settings className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        }
      />
      <DividendTrackingTab
        dividends={dividends}
        assets={assets}
        loading={dividendsLoading || assetsLoading}
        loadFailed={dividendsError || assetsError}
        onRefresh={handleRefresh}
      />
    </PageContainer>
  );
}
