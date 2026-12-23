'use client';

/**
 * «Tutto»: how much, and how it is spread. No target, no chip, no order (D-PF2): two portfolios can
 * each be off while their sum looks fine, so the sum is never judged. The status word of each row is
 * that portfolio's own.
 */

import { Button } from '@/components/ui/button';
import { CompositionBar } from '@/components/ui/composition-bar';
import { PageVerdict } from '@/components/ui/page-verdict';
import { Tile, TILE_CELL_CLASS } from '@/components/ui/tile';
import { calculateAssetValue } from '@/lib/services/assetService';
import { getAssetClassCssVar } from '@/lib/constants/colors';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { buildDistribution, type PortfoliosSummary } from '@/lib/utils/portfolioBalance';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { buildTotalVerdict, describeDistribution, describePortfolioStatus, HORIZON_LABELS } from '@/lib/utils/portfolioNarrative';
import { cn } from '@/lib/utils';
import type { Asset } from '@/types/assets';
import type { CashView } from '@/types/portfolios';
import { CashViewPill } from './CashViewPill';

interface AllPortfoliosViewProps {
  assets: Asset[];
  summary: PortfoliosSummary;
  unassignedCount: number;
  oversoldNames: string[];
  cashView: CashView;
  onCashViewChange: (view: CashView) => void;
  onOpen: (portfolioId: string) => void;
  onAssign: () => void;
}

export function AllPortfoliosView({ assets, summary, unassignedCount, oversoldNames, cashView, onCashViewChange, onOpen, onAssign }: AllPortfoliosViewProps) {
  const distribution = buildDistribution(assets, cashView, calculateAssetValue);
  const verdict = buildTotalVerdict({
    rows: summary.rows.map((row) => ({ name: row.portfolio.name, value: row.value })),
    outsideValue: summary.outside.value,
    unassignedCount,
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="pt-1">
        <PageVerdict verdict={verdict} ariaLabel="Tutti i portafogli" />
      </div>
      <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
        <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-6')}>
          <Tile eyebrow="Portafogli" reading={[{ text: 'Ognuno si misura sul proprio target: aprine uno per scarti e ordini.' }]}>
            <ul className="mt-2 divide-y divide-border">
              {summary.rows.map((row) => (
                <li key={row.portfolio.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(row.portfolio.id)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md py-2.5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium">{row.portfolio.name}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {[row.portfolio.horizon ? HORIZON_LABELS[row.portfolio.horizon] : null, describePortfolioStatus(row.balance)].filter((part) => part && part !== row.portfolio.name).join(' · ')}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[14px] tabular-nums">{cachedFormatCurrencyEUR(row.value, true)}</span>
                  </button>
                </li>
              ))}
              <li className="flex min-h-11 items-center justify-between gap-3 py-2.5 text-[13px] text-muted-foreground">
                <span>{OUTSIDE_LABEL}</span>
                <span className="font-mono text-[14px] tabular-nums">{cachedFormatCurrencyEUR(summary.outside.value, true)}</span>
              </li>
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button size="sm" variant={unassignedCount > 0 ? 'default' : 'outline'} className="h-11 desktop:h-8" onClick={onAssign}>
                Assegna operazioni e conti
              </Button>
              {unassignedCount > 0 && <span className="text-[11px] text-muted-foreground">{unassignedCount === 1 ? '1 operazione da assegnare' : `${unassignedCount} operazioni da assegnare`}</span>}
            </div>
            {oversoldNames.length > 0 && (
              <p className="mt-3 text-[12px] leading-[1.45] text-warning-foreground">
                {oversoldNames.join(', ')}: una vendita toglie a un portafoglio più quote di quelle che ha. La parte mancante è tolta agli altri; ricontrolla la divisione nei movimenti.
              </p>
            )}
          </Tile>
        </div>
        <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-6')}>
          <Tile eyebrow="Distribuzione" aside={<CashViewPill value={cashView} onChange={onCashViewChange} />} reading={describeDistribution(distribution, cashView === 'included')}>
            <div className="mt-4">
              <CompositionBar
                ariaLabel="Distribuzione per classe"
                legendDecimals={1}
                segments={distribution.classes
                  .filter((item) => item.pct > 0)
                  .map((item) => ({ key: item.assetClass, label: item.label, pct: item.pct, color: `var(${getAssetClassCssVar(item.assetClass)})` }))}
              />
            </div>
            <p className="mt-auto border-t border-border pt-3.5 text-[11px] leading-[1.5] text-muted-foreground">
              Nessun target sul totale: ogni portafoglio ha il suo. Gli strumenti a leva contano per il loro valore.
            </p>
          </Tile>
        </div>
      </div>
    </div>
  );
}
