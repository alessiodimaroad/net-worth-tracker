'use client';

/**
 * PortafogliDelPianoTile — «dove porta ogni portafoglio il piano?» (doc/portafogli/README.md § Fase 3).
 * It takes the place of Classi del piano when the plan is divided: the account's one target would judge
 * what nobody asked. One block per portfolio on its OWN target: fill = today, hairline = target, ring =
 * end of the plan, at today's prices.
 */

import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { DividedPortfolio } from '@/lib/utils/accumulationPlanSplit';
import { furthestLine } from '@/lib/utils/accumulationPlanSplit';
import { ACCUMULO_CLASS_STRIP_LEGEND } from '@/lib/utils/accumulationNarrative';
import { describeFurthestLine, describePortfolioShare, PLAN_PORTFOLIOS_EYEBROW, type PortfolioNamer } from '@/lib/utils/accumulationSplitNarrative';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { getAssetClassCssVar } from '@/lib/constants/colors';
import { TargetTick } from '@/components/allocation/TargetTick';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Tile, type TileCollapse } from '@/components/ui/tile';

interface PortafogliDelPianoTileProps {
  plan: Pick<AccumulationPlan, 'positions'>;
  portfolios: readonly DividedPortfolio[];
  nameOf: PortfolioNamer;
  collapse?: TileCollapse;
  asideWhenClosed?: string;
}

export function PortafogliDelPianoTile({ plan, portfolios, nameOf, collapse, asideWhenClosed }: PortafogliDelPianoTileProps) {
  const classOf = new Map(plan.positions.map((position) => [position.id, position.assetClass ?? 'equity']));
  return (
    <Tile eyebrow={PLAN_PORTFOLIOS_EYEBROW} aside="oggi e a fine piano" asideWhenClosed={asideWhenClosed} collapse={collapse}>
      <p className="mt-2 text-[11px] text-muted-foreground">{ACCUMULO_CLASS_STRIP_LEGEND}</p>
      <div className="mt-3 space-y-4">
        {portfolios.map((portfolio) => (
          <section key={portfolio.portfolioId} aria-label={nameOf(portfolio.portfolioId)} className="border-t border-border pt-3 first:border-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h4 className="min-w-0 text-[13px] font-semibold text-foreground">{nameOf(portfolio.portfolioId)}</h4>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{describePortfolioShare(portfolio.percent, portfolio.toBuyEur)}</span>
            </div>
            <ul className="mt-2 space-y-2.5">
              {portfolio.lines.map((line) => (
                <li key={line.positionId}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-[13px] text-foreground">{line.label}</span>
                    <span className="shrink-0 font-mono text-[12px] tabular-nums">
                      <span className="text-muted-foreground">{formatPercentageIt(line.currentPct, 1)}</span>
                      <span className="font-semibold text-foreground"> → {formatPercentageIt(line.finalPct, 1)}</span>
                      <span className="ml-1.5 text-muted-foreground">target {formatPercentageIt(line.targetPct, 1)}</span>
                    </span>
                  </div>
                  <TargetTick
                    className="mt-1"
                    color={`var(--allocation-row-bar, var(${getAssetClassCssVar(classOf.get(line.positionId) ?? 'equity')}))`}
                    currentPercentage={line.currentPct}
                    targetPercentage={line.targetPct}
                    projectedPercentage={line.finalPct}
                  />
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {line.toBuyEur > 0 ? `${cachedFormatCurrencyEUR(line.toBuyEur, true)} da comprare` : 'niente da comprare'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="mt-4 border-t border-border pt-3.5">
        <NarrativeText segments={describeFurthestLine(furthestLine(portfolios), nameOf)} className="text-[11px] leading-[1.5] text-muted-foreground" />
      </div>
    </Tile>
  );
}
