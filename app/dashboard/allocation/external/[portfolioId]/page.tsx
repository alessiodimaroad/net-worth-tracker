'use client';

/**
 * ONE PORTFOLIO OUTSIDE THE WEALTH (doc/portafogli/README.md § Fase 2) — reached from the tile «Fuori
 * dal tuo patrimonio» in Allocazione, never from the menu: a sub-path, so Allocazione stays the open page.
 */

import { useMemo } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ExternalPortfolioView } from '@/components/external-portfolios/ExternalPortfolioView';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonVariants } from '@/components/ui/button';
import { ErrorNotice } from '@/components/ui/error-notice';
import { PageVerdict } from '@/components/ui/page-verdict';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useExternalPortfolios } from '@/lib/hooks/useExternalPortfolios';
import { summarizeExternalPortfolio } from '@/lib/utils/externalPortfolio';
import { describeReadFailure } from '@/lib/utils/statesNarrative';

export default function ExternalPortfolioPage() {
  const { portfolioId } = useParams<{ portfolioId: string }>();
  const { ownerId } = useActiveAccount();
  const query = useExternalPortfolios(ownerId);
  const state = query.data;
  const portfolio = state?.portfolios.find((candidate) => candidate.id === portfolioId);
  const summary = useMemo(() => (state && portfolio ? summarizeExternalPortfolio(portfolio, state.trades, state.prices) : null), [state, portfolio]);

  const body = () => {
    if (state && summary && ownerId) return <ExternalPortfolioView ownerId={ownerId} state={state} summary={summary} />;
    // «Not there» is said only by an answer just read: one from a visit ago may miss the one just created.
    if (state && !query.isFetching) {
      return <PageVerdict ariaLabel="Portafoglio non trovato" verdict={{ headline: 'Questo portafoglio non c’è più', tone: 'neutral', sentence: [{ text: 'È stato eliminato, oppure ora fa parte del tuo patrimonio.' }] }} />;
    }
    if (query.isError) {
      return (
        <ErrorNotice
          onRetry={() => void query.refetch()}
          notice={describeReadFailure({ consequence: 'Questo portafoglio non è stato letto.', untouched: 'Le spese e le operazioni registrate non sono state toccate.', canRetry: true })}
        />
      );
    }
    return <TileGridSkeleton cells={[{ span: 8, lines: 9 }, { span: 4, lines: 5 }, { span: 7, lines: 6 }, { span: 5, lines: 6 }]} />;
  };

  return (
    <PageContainer>
      <PageHeader
        title={portfolio?.name ?? 'Portafoglio'}
        description="Fuori dal tuo patrimonio"
        actions={
          <Link href="/dashboard/allocation" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Torna ad Allocazione
          </Link>
        }
      />
      {body()}
    </PageContainer>
  );
}
