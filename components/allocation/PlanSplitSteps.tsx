'use client';

/**
 * The parts of the plan's editor that exist only when the money is divided among the portfolios
 * (doc/portafogli/README.md § Fase 3): the choice and the percents in step 1, the instrument that buys
 * for each target line in step 2, where each portfolio lands in step 3. The state is the dialog's.
 */

import type { Asset } from '@/types/assets';
import type { AccumulationPlanDraft } from '@/types/accumulationPlan';
import type { Portfolio, PortfolioShare } from '@/types/portfolios';
import { buyCandidates, splitTotal, type DividedPortfolio } from '@/lib/utils/accumulationPlanSplit';
import { formatSignedPp } from '@/lib/utils/accumulationNarrative';
import { describePortfolioShare, type PortfolioNamer } from '@/lib/utils/accumulationSplitNarrative';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from '@/lib/utils/formatters';
import { DraftNumberInput } from '@/components/allocation/DraftNumberInput';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { cn } from '@/lib/utils';

interface PlanSplitFieldProps {
  portfolios: readonly Pick<Portfolio, 'id' | 'name'>[];
  split: readonly PortfolioShare[] | undefined;
  /** The average installment, so a percent also reads in euro. */
  monthlyEur: number;
  onDivide: (divided: boolean) => void;
  onPercent: (portfolioId: string, percent: number) => void;
}

/** Step 1: one target for the whole plan, or a part of the money to each portfolio. */
export function PlanSplitField({ portfolios, split, monthlyEur, onDivide, onPercent }: PlanSplitFieldProps) {
  const total = split ? splitTotal(split) : 0;
  const complete = Math.abs(total - 100) <= 0.01;
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-border p-3.5" data-plan-split="">
      <legend className="sr-only">Come si divide la rata</legend>
      <p className={TILE_SUB_EYEBROW_CLASS}>Come si divide la rata</p>
      <SegmentedPill<'divided' | 'single'>
        size="sm"
        semantics="radio"
        layoutId="plan-split-mode"
        ariaLabel="Come si divide la rata"
        options={[
          { value: 'divided', label: 'Tra i portafogli' },
          { value: 'single', label: 'Un piano solo' },
        ]}
        value={split ? 'divided' : 'single'}
        onChange={(next) => onDivide(next === 'divided')}
      />
      <p className="text-xs leading-[1.45] text-muted-foreground">
        {split
          ? 'La rata si divide, e in ogni portafoglio va a ciò che è più indietro sul suo target. I portafogli fuori dal patrimonio si alimentano dalle spese, non da qui.'
          : 'Un solo piano, con i pesi che scegli al passo 2, senza guardare i portafogli.'}
      </p>
      {split && (
        <>
          <ul className="space-y-2">
            {portfolios.map((portfolio) => {
              const percent = split.find((share) => share.portfolioId === portfolio.id)?.percent ?? 0;
              return (
                <li key={portfolio.id} className="flex items-center justify-between gap-3">
                  <label htmlFor={`plan-split-${portfolio.id}`} className="min-w-0 text-[13px] text-foreground">
                    <span className="block truncate">{portfolio.name}</span>
                    {monthlyEur > 0 && percent > 0 && (
                      <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">{cachedFormatCurrencyEUR((monthlyEur * percent) / 100, true)} al mese</span>
                    )}
                  </label>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <DraftNumberInput
                      id={`plan-split-${portfolio.id}`}
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step="any"
                      value={percent}
                      fallback={0}
                      onValue={(value) => onPercent(portfolio.id, Math.max(0, value))}
                      className="h-11 w-20 text-right font-mono desktop:h-9"
                    />
                    <span className="w-4 text-xs text-muted-foreground">%</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t border-border pt-2.5 text-[13px]">
            <span className="font-medium text-foreground">Totale</span>
            <span className={cn('pr-[22px] font-mono tabular-nums', complete ? 'text-foreground' : 'text-destructive')}>{formatPercentageIt(total, Number.isInteger(total) ? 0 : 2)}</span>
          </div>
        </>
      )}
    </fieldset>
  );
}

interface DividedTargetsProps {
  ready: boolean;
  draft: AccumulationPlanDraft;
  nameOf: PortfolioNamer;
  assets: readonly Asset[];
  figures: ReadonlyMap<string, { todayPct: number; buyEur: number; buyShares: number; monthlyEur: number }>;
  onBuyer: (positionId: string, assetId: string) => void;
}

/** Step 2: one row per target line. The weight is the portfolio's own; the only choice is what buys it. */
export function DividedTargets({ ready, draft, nameOf, assets, figures, onBuyer }: DividedTargetsProps) {
  if (!ready) return <Skeleton className="h-64" />;
  const sold = new Set(draft.disposals.filter((disposal) => disposal.quantity === undefined).map((disposal) => disposal.assetId));
  return (
    <div className="grid grid-cols-1 gap-3 desktop:grid-cols-2">
      {(draft.split ?? []).map(({ portfolioId, percent }) => (
        <section key={portfolioId} aria-label={nameOf(portfolioId)} className="min-w-0 rounded-xl border border-border p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 truncate text-[13px] font-semibold text-foreground">{nameOf(portfolioId)}</h3>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{describePortfolioShare(percent, 0)}</span>
          </div>
          <ul className="mt-2 divide-y divide-border">
            {draft.positions
              .filter((position) => position.portfolioId === portfolioId)
              .map((position) => {
                const figure = figures.get(position.id);
                const candidates = buyCandidates(assets, position, sold);
                return (
                  <li key={position.id} className="space-y-1.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="min-w-0 text-foreground">{position.label}</span>
                      <span className="shrink-0 font-mono text-[12px] tabular-nums">
                        <span className="text-foreground">{formatPercentageIt(figure?.todayPct ?? 0, 1)}</span>
                        <span className="ml-1.5 text-muted-foreground">target {formatPercentageIt(position.targetPercentage, 1)}</span>
                      </span>
                    </div>
                    {candidates.length === 0 ? (
                      <p className="text-[12px] text-destructive">Nessuno strumento è classificato qui: creane uno, o classificalo in Strategia.</p>
                    ) : (
                      <Select value={position.buyAssetId} onValueChange={(assetId) => onBuyer(position.id, assetId)}>
                        <SelectTrigger className="w-full text-[12px] data-[size=default]:h-11 desktop:data-[size=default]:h-8" aria-label={`Cosa comprare per ${position.label}, ${nameOf(portfolioId)}`}>
                          <SelectValue placeholder="Scegli cosa comprare" />
                        </SelectTrigger>
                        <SelectContent>
                          {candidates.map((asset) => {
                            const ticker = getAssetDisplayTicker(asset);
                            return (
                              <SelectItem key={asset.id} value={asset.id}>
                                {ticker && ticker !== asset.name ? `${asset.name} · ${ticker}` : asset.name}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    )}
                    {position.buyAssetId && figure && (
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {figure.buyEur < 0.5
                          ? 'niente da comprare'
                          : `${cachedFormatCurrencyEUR(figure.buyEur, true)} · ${formatNumberIt(figure.buyShares, 0)} quote · ${cachedFormatCurrencyEUR(figure.monthlyEur, true)} al mese`}
                      </p>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const HEAD_CLASS = 'px-2 py-1.5 text-right text-xs font-medium text-muted-foreground';
const CELL_CLASS = 'whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums';

/** Step 3: where the plan leaves each portfolio, on its own target. */
export function DividedOutcome({ portfolios, nameOf }: { portfolios: readonly DividedPortfolio[]; nameOf: PortfolioNamer }) {
  return (
    <div className="space-y-5">
      {portfolios.map((portfolio) => (
        <div key={portfolio.portfolioId}>
          <p className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[13px] font-semibold text-foreground">{nameOf(portfolio.portfolioId)}</span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{describePortfolioShare(portfolio.percent, portfolio.toBuyEur)}</span>
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border text-left">
                  <th scope="col" className="py-1.5 pr-2 text-xs font-medium text-muted-foreground">Voce</th>
                  <th scope="col" className={HEAD_CLASS}>Oggi → fine</th>
                  <th scope="col" className={HEAD_CLASS}>Target</th>
                  <th scope="col" className={cn(HEAD_CLASS, 'pr-0')}>Scarto</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.lines.map((line) => {
                  const driftPp = line.finalPct - line.targetPct;
                  return (
                    <tr key={line.positionId} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2 pr-2 text-left font-normal text-foreground">{line.label}</th>
                      <td className={CELL_CLASS}>
                        <span className="text-muted-foreground">{formatPercentageIt(line.currentPct, 1)}</span>
                        <span className="text-foreground"> → {formatPercentageIt(line.finalPct, 1)}</span>
                      </td>
                      <td className={cn(CELL_CLASS, 'text-muted-foreground')}>{formatPercentageIt(line.targetPct, 1)}</td>
                      <td className={cn(CELL_CLASS, 'pr-0', Math.abs(driftPp) > 0.5 ? 'text-warning-foreground' : 'text-muted-foreground')}>{formatSignedPp(driftPp)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
