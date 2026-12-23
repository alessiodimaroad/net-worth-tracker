'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { getAssetClassCssVar } from '@/lib/constants/colors';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import type { InvestedClass, YearInvestments } from '@/lib/utils/yearInvestments';
import { describeYearNet, describeYearOperations, purchases, yearInvestmentsEyebrow } from '@/lib/utils/yearInvestmentsNarrative';
import { CompositionBar } from '@/components/ui/composition-bar';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import type { TileCollapse } from '@/components/ui/tile';
import { OverviewTile } from './OverviewTile';

type InvestitoView = 'total' | 'portfolios';

const VIEWS: ReadonlyArray<{ value: InvestitoView; label: string }> = [
  { value: 'total', label: 'Totale' },
  { value: 'portfolios', label: 'Portafogli' },
];

/** What the closed row says beside its eyebrow, on both pages. */
export const INVESTITO_ASIDE = 'acquisti per classe';

interface InvestitoTileProps {
  /** `summarizeYearInvestments` — the payload's on the Panoramica, the page's own on Patrimonio. */
  summary: YearInvestments;
  /** Figure and bar side by side at 1440, for a wide cell (the Panoramica's); stacked otherwise. */
  wide?: boolean;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  className?: string;
}

const colorOf = (assetClass: string): string => {
  const token = getAssetClassCssVar(assetClass);
  return token ? `var(${token})` : 'var(--muted-foreground)';
};

function ClassAmounts({ classes, showShare }: { classes: InvestedClass[]; showShare: boolean }) {
  return (
    <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Acquisti per classe">
      {classes.map((item) => (
        <li key={item.assetClass} className="flex items-center gap-1.5 text-[11px]">
          <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: colorOf(item.assetClass) }} aria-hidden="true" />
          <span className="text-muted-foreground">{item.label}</span>
          <span className="font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(item.value, true)}</span>
          {showShare && <span className="font-mono tabular-nums text-muted-foreground">{formatPercentage(item.pct, 0)}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * «Quanto ho messo nei titoli quest'anno?» (owner, 2026-12-23) — the purchases of the running year
 * and their classes, whole or portfolio by portfolio. In the second view the bars share ONE scale:
 * their length says who received more, their colours into what.
 */
export function InvestitoTile({ summary, wide = false, collapse, className }: InvestitoTileProps) {
  const [chosen, setChosen] = useState<InvestitoView>('total');
  const hasPortfolios = summary.portfolios.length > 0;
  const view = hasPortfolios ? chosen : 'total';
  const largest = Math.max(...summary.portfolios.map((row) => row.bought), 0);

  return (
    <OverviewTile
      eyebrow={yearInvestmentsEyebrow(summary.year)}
      aside={
        hasPortfolios ? (
          <SegmentedPill size="sm" semantics="radio" layoutId="investito-view" ariaLabel="Acquisti dell'anno" options={VIEWS} value={view} onChange={setChosen} />
        ) : undefined
      }
      asideWhenClosed={INVESTITO_ASIDE}
      reading={describeYearOperations(summary)}
      collapse={collapse}
      className={className}
    >
      {view === 'total' ? (
        <div className={cn('mt-3 flex flex-col gap-3', wide && 'desktop:flex-row desktop:items-center desktop:gap-8')}>
          <span className="shrink-0 font-mono text-[28px] font-bold leading-none tabular-nums text-foreground">{cachedFormatCurrencyEUR(summary.bought, true)}</span>
          {summary.classes.length > 0 && (
            <div className="min-w-0 flex-1">
              <CompositionBar
                ariaLabel="Acquisti dell'anno per classe"
                showLegend={false}
                segments={summary.classes.map((item) => ({ key: item.assetClass, label: item.label, pct: item.pct, color: colorOf(item.assetClass) }))}
              />
              <ClassAmounts classes={summary.classes} showShare />
            </div>
          )}
        </div>
      ) : (
        <ul className={cn('mt-1.5 divide-y divide-border', wide && 'desktop:grid desktop:grid-cols-2 desktop:gap-x-8 desktop:divide-y-0')}>
          {summary.portfolios.map((row) => (
            <li key={row.id} className="min-w-0 py-2.5">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[13px] text-foreground">{row.name}</span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    <span className="font-mono tabular-nums">{row.buyCount}</span> {purchases(row.buyCount)}
                  </span>
                  <span className="font-mono text-[13px] tabular-nums text-foreground">{cachedFormatCurrencyEUR(row.bought, true)}</span>
                </span>
              </div>
              {row.classes.length > 0 && (
                <>
                  <CompositionBar
                    ariaLabel={`${row.name}: acquisti dell'anno per classe`}
                    showLegend={false}
                    segments={row.classes.map((item) => ({ key: item.assetClass, label: item.label, pct: (item.value / largest) * 100, displayPct: item.pct, color: colorOf(item.assetClass) }))}
                  />
                  <ClassAmounts classes={row.classes} showShare={false} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto pt-3 text-[11px] leading-[1.5] text-muted-foreground">
        {view === 'total' ? describeYearNet(summary) : 'Solo acquisti: uno diviso tra più portafogli conta in ognuno per la sua parte.'}
      </p>
    </OverviewTile>
  );
}
