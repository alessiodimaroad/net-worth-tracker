'use client';

/** «Fuori dal tuo patrimonio» at the foot of Allocazione: one row per plan followed for somebody else. Nothing without one. */

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { ErrorNotice } from '@/components/ui/error-notice';
import { Tile } from '@/components/ui/tile';
import { useExternalPortfolios } from '@/lib/hooks/useExternalPortfolios';
import { externalPortfolioHref, summarizeExternalPortfolio } from '@/lib/utils/externalPortfolio';
import { signedEuro } from '@/lib/utils/externalPortfolioNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { describePortfolioStatus } from '@/lib/utils/portfolioNarrative';
import { describeReadFailure } from '@/lib/utils/statesNarrative';

export function ExternalPortfoliosTile({ ownerId }: { ownerId: string }) {
  const query = useExternalPortfolios(ownerId);
  if (query.isError && !query.data) {
    return (
      <ErrorNotice
        onRetry={() => void query.refetch()}
        notice={describeReadFailure({
          subject: 'Fuori dal tuo patrimonio',
          consequence: 'I portafogli che segui per altri non sono stati letti: se ne hai, qui non si vedono.',
          untouched: 'Il tuo patrimonio non c’entra e non è cambiato.',
          canRetry: true,
        })}
      />
    );
  }
  const state = query.data;
  if (!state || state.portfolios.length === 0) return null;

  return (
    <Tile eyebrow="Fuori dal tuo patrimonio" reading={[{ text: 'Piani che segui per altri: non contano in nessuna cifra di questa pagina.' }]}>
      <ul className="mt-2 divide-y divide-border">
        {state.portfolios.map((portfolio) => {
          const summary = summarizeExternalPortfolio(portfolio, state.trades, state.prices);
          return (
            <li key={portfolio.id}>
              <Link href={externalPortfolioHref(portfolio.id)} className="flex min-h-11 items-center gap-3 rounded-md py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{portfolio.name}</span>
                  <span className="block text-[11px] text-muted-foreground">{describePortfolioStatus(summary.row.balance)}</span>
                </span>
                <span className="shrink-0 text-right font-mono text-[13px] tabular-nums">
                  {cachedFormatCurrencyEUR(summary.value, true)}
                  <span className="block text-[11px] text-muted-foreground">{signedEuro(summary.gain)}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Tile>
  );
}
