'use client';

import type { ReactNode } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import {
  TRACKING_TRIO_BLOCK,
  type MonthFlow,
  type PeriodCashflowTotals,
  type PeriodDelta,
  type SavingsCell,
} from '@/lib/utils/tracciamentoSummary';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { cachedFormatCurrencyEUR, formatEuroMinus, formatPercentageIt, withTypographicMinus } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { ChartHoverTip, CURRENT_SLOT_LABEL_CLASS, CurrentSlotBand, useChartHover } from '@/components/ui/chart-hover';
import { CashflowKpiTrio, netFigureClass } from './CashflowKpiTrio';
import { FlowBarsChart } from './FlowBarsChart';

/** The one block of this tile a phone's strip lifts: the trio's three values (doc/guide/cashflow-tracciamento.md). */
export type CashflowPeriodoLiftedBlock = typeof TRACKING_TRIO_BLOCK;

export type FlowsView = 'flussi' | 'risparmio';

const VIEW_OPTIONS = [
  { value: 'flussi', label: 'Entrate e spese' },
  { value: 'risparmio', label: 'Risparmio' },
] as const;

interface EntrateSpeseRisparmioTileProps {
  /**
   * The tile's anchor (`trk-periodo`). THE tile when the period is not a month; with a month «Andamento del
   * mese» leads and this is a closed row below `desktop:` (CF10, D-CF17).
   */
  id?: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` when it is THE tile, and at 1440. */
  collapse?: TileCollapse;
  /** The closed row's answer («risparmio ~1.800 €»). */
  asideWhenClosed?: string;
  eyebrow: string;
  /** The calendar's «giorno 14 di 31» beside the pill; absent for any period but a running month. */
  aside?: ReactNode;
  view: FlowsView;
  onViewChange: (view: FlowsView) => void;
  /** The reading of the view shown (`describeFlowsReading` / `describeSavingsViewReading`). */
  reading: Narrative | null;
  totals: PeriodCashflowTotals;
  /** Against the previous period; null when there is none (a custom range). */
  delta: PeriodDelta | null;
  /** The caption of a delta («luglio», «2025»); null when there is no previous period. */
  previousLabel: string | null;
  /** The window's months, oldest first: ONE window for both views (D-CF12). */
  flows: MonthFlow[];
  /** The month the page is about, highlighted; null for a year or a range. */
  highlightKey: string | null;
  /** «Ultimi 12 mesi · Gen–Dic 2026» (`describeFlowsWindow`). */
  windowLabel: string;
  /** The Risparmio view's three figures (`selectSavingsCells`). */
  savingsCells: SavingsCell[];
  /**
   * The blocks the page's head already prints (D-CF46):
   * the trio's three values hide below `desktop:`, its rate and deltas stay (The Lifted-Figure Rule).
   */
  liftedFigures?: readonly CashflowPeriodoLiftedBlock[];
  /** A month clicked in a chart opens that month as the page's period. */
  onSelectMonth?: (month: { year: number; month: number }) => void;
  className?: string;
}

const VIEW_W = 600;
const VIEW_H = 140;
const BAR_SHARE = 0.62;

/** «1.650 €», and «1,7k» where a slot is a phone's: the amount over its bar. */
const compactThousands = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1, useGrouping: 'always' });
function barAmount(net: number, narrow: boolean): string {
  const size = Math.abs(net);
  return withTypographicMinus(net, narrow ? (size >= 1000 ? `${compactThousands.format(size / 1000)}k` : compactThousands.format(Math.round(size))) : cachedFormatCurrencyEUR(size, true));
}

/**
 * The euro put aside per month (owner, 2026-12-24): a surplus above the zero line, a deficit below it (the loss
 * colour), the amount printed at the bar's end, the rate on hover. A month still in the calendar is drawn lighter. NO line for the mean: it is a figure of the tile (D-CF12). Hand-written SVG like `FlowBarsChart`.
 */
function SavingsBars({ months, highlightKey, onSelectMonth }: { months: MonthFlow[]; highlightKey: string | null; onSelectMonth?: EntrateSpeseRisparmioTileProps['onSelectMonth'] }) {
  const amounts = months.map((m) => m.net);
  const top = Math.max(...amounts, 1);
  const bottom = Math.min(...amounts, 0);
  const span = top - bottom;
  const yOf = (value: number) => ((top - value) / span) * VIEW_H;
  const [widthRef, width] = useElementWidth();
  const narrow = width === null || width / months.length < 58;
  const baseline = yOf(0);
  const slot = VIEW_W / months.length;
  const barWidth = slot * BAR_SHARE;
  const rateText = (rate: number) => withTypographicMinus(rate, formatPercentageIt(Math.abs(rate), 0));
  const label = months.map((m) => `${m.label}: ${formatEuroMinus(m.net)}`).join('; ');

  const hover = useChartHover(months.length, 'slot');
  const hovered = hover.index !== null ? months[hover.index] : null;
  const select = (m: MonthFlow) => onSelectMonth?.({ year: m.year, month: m.month });

  return (
    <div className="flex flex-1 flex-col">
      <div
        ref={widthRef}
        className={cn('relative min-h-[112px] flex-1 desktop:min-h-[144px]', onSelectMonth && 'cursor-pointer')}
        onClick={
          onSelectMonth
            ? (event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const fraction = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
                select(months[Math.min(months.length - 1, Math.floor(fraction * months.length))]);
              }
            : undefined
        }
        {...(hover.enabled ? hover.handlers : {})}
      >
        {/* The amounts live in the 16px above the tallest bar and, with a deficit, below the deepest one. Pinned to the
            edges, never `h-full`: a percentage of a min-height is zero where nothing stretches the tile (a phone). */}
        <div data-savings-plot className={cn('absolute inset-x-0 top-4', bottom < 0 ? 'bottom-4' : 'bottom-0')}>
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={`Risparmio per mese. ${label}`}>
          <CurrentSlotBand index={months.findIndex((m) => m.key === highlightKey)} slot={slot} height={VIEW_H} />
          {hover.index !== null && <rect x={hover.index * slot} y={0} width={slot} height={VIEW_H} fill="var(--foreground)" opacity={0.06} />}
          {months.map((month, i) => {
            if (month.net === 0) return null;
            const y = month.net >= 0 ? yOf(month.net) : baseline;
            const height = Math.max(Math.abs(yOf(month.net) - baseline), 1);
            const dim = month.scheduled ? 0.45 : highlightKey !== null && month.key !== highlightKey ? 0.6 : 1;
            return (
              <g key={month.key}>
                <title>{`${month.label}: ${formatEuroMinus(month.net)}`}</title>
                <rect x={i * slot + (slot - barWidth) / 2} y={y} width={barWidth} height={height} fill={month.net < 0 ? 'var(--sign-chart-loss)' : 'var(--flow-in)'} fillOpacity={dim} />
              </g>
            );
          })}
          <line x1={0} y1={baseline} x2={VIEW_W} y2={baseline} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
        </svg>
          {months.map((month, i) => {
            const text = barAmount(month.net, narrow);
            if (Math.abs(month.net) < 0.5) return null;
            const edge = (yOf(month.net) / VIEW_H) * 100;
            return (
              <span
                key={month.key}
                aria-hidden="true"
                data-savings-amount
                className={cn(
                  'pointer-events-none absolute -translate-x-1/2 whitespace-nowrap font-mono font-semibold leading-none tabular-nums',
                  narrow ? 'text-[10px]' : 'text-[12px]',
                  month.net < 0 ? 'text-destructive' : 'text-positive',
                  month.scheduled && 'opacity-70',
                )}
                style={{ left: `${((i + 0.5) / months.length) * 100}%`, ...(month.net < 0 ? { top: `calc(${edge}% + 4px)` } : { bottom: `calc(${100 - edge}% + 4px)` }) }}
              >
                {text}
              </span>
            );
          })}
        </div>
        {hovered && hover.index !== null && (
          <ChartHoverTip x={(hover.index + 0.5) / months.length} label={`${hovered.label} ${hovered.year}${hovered.scheduled ? ' · in calendario' : ''}`}>
            <span className={cn('font-mono text-[13px] font-semibold tabular-nums', hovered.savingsRate === null ? 'text-muted-foreground' : hovered.savingsRate < 0 ? 'text-destructive' : 'text-positive')}>
              {hovered.savingsRate === null ? 'nessuna entrata' : rateText(hovered.savingsRate)}
            </span>
            <span className="font-mono tabular-nums text-muted-foreground">
              entrate {cachedFormatCurrencyEUR(hovered.income)} · spese {cachedFormatCurrencyEUR(hovered.expenses)}
            </span>
          </ChartHoverTip>
        )}
      </div>
      <div className="mt-1.5 grid" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
        {months.map((month) => {
          const labelClass = cn('text-center font-mono text-[11px] tabular-nums', month.key === highlightKey ? CURRENT_SLOT_LABEL_CLASS : 'text-muted-foreground', month.scheduled && 'opacity-60');
          return onSelectMonth ? (
            <button key={month.key} type="button" onClick={() => select(month)} aria-label={`Apri ${month.label} ${month.year}`} className={cn(labelClass, 'rounded-sm py-1 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring')}>
              {month.label}
            </button>
          ) : (
            <span key={month.key} className={labelClass} aria-hidden="true">{month.label}</span>
          );
        })}
      </div>
    </div>
  );
}

const CELL_VALUE_CLASS = 'font-mono text-[clamp(15px,5.8cqw,22px)] font-bold leading-none tracking-[0.01em] tabular-nums';

/** The Risparmio view's three figures: the period's rate, the mean (or the best month) and the deficit months. */
function SavingsFigures({ cells }: { cells: SavingsCell[] }) {
  return (
    <div className="@container grid grid-cols-3 gap-3.5">
      {cells.map((cell, index) => {
        const value = cell.value ?? (cell.rate === null ? '—' : `${cell.approximate ? '~' : ''}${withTypographicMinus(cell.rate, formatPercentageIt(Math.abs(cell.rate), 0))}`);
        const tone = cell.value !== undefined ? 'text-foreground' : cell.rate === null ? 'text-muted-foreground' : index === 0 ? netFigureClass(cell.rate) : 'text-foreground';
        return (
          <div key={cell.label} className="flex min-w-0 flex-col gap-1.5">
            <p className={TILE_SUB_EYEBROW_CLASS}>{cell.label}</p>
            <p className={cn(CELL_VALUE_CLASS, tone)}>{value}</p>
            {cell.caption && <p className="text-[11px] text-muted-foreground">{cell.caption}</p>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * «Quanto entra, quanto esce e quanto resta, questo mese e mese dopo mese?» — the dominant tile of Tracciamento
 * (D-CF12): `CashflowPeriodoTile` and `RisparmioTile` in one, a pill in the head choosing between the bars of
 * entrate (green) and spese (blue) with the period's trio, and the savings rate per month with its three figures.
 * ONE window of months serves both; a click on a column opens that month. The rules are in
 * doc/cashflow-revisione/README.md § 5.6.
 */
export function EntrateSpeseRisparmioTile({
  id,
  eyebrow,
  aside,
  view,
  onViewChange,
  reading,
  totals,
  delta,
  previousLabel,
  flows,
  highlightKey,
  windowLabel,
  savingsCells,
  liftedFigures = [],
  onSelectMonth,
  className,
  collapse,
  asideWhenClosed,
}: EntrateSpeseRisparmioTileProps) {
  const head = (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
      {aside}
      <SegmentedPill size="sm" options={VIEW_OPTIONS} value={view} onChange={onViewChange} layoutId="cashflow-periodo-vista" ariaLabel="Vista del riquadro" semantics="radio" />
    </div>
  );
  const hasChart = flows.length >= 2;

  return (
    <Tile {...(collapse ? { collapse } : { id })} eyebrow={eyebrow} aside={head} reading={reading} className={className} ariaLabel="Entrate, spese e risparmio" asideWhenClosed={asideWhenClosed}>
      {view === 'flussi' ? (
        <CashflowKpiTrio
          totals={totals}
          incomeDelta={delta?.income ?? null}
          expensesDelta={delta?.expenses ?? null}
          previousLabel={previousLabel}
          lifted={liftedFigures.includes(TRACKING_TRIO_BLOCK)}
          showCoverage={false}
          className="mt-4"
        />
      ) : (
        <div className="mt-4">
          <SavingsFigures cells={savingsCells} />
        </div>
      )}

      {hasChart && (
        <>
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className={TILE_SUB_EYEBROW_CLASS}>{windowLabel}</p>
            <div className="flex gap-3 text-[11px] text-muted-foreground" aria-hidden="true">
              {view === 'flussi' ? (
                <>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-in)' }} />Entrate</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-out)' }} />Spese</span>
                </>
              ) : (
                <>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-in)' }} />risparmio</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--sign-chart-loss)' }} />deficit</span>
                </>
              )}
            </div>
          </div>
          {view === 'flussi' ? (
            <FlowBarsChart flows={flows} highlightKey={highlightKey} onSelectMonth={onSelectMonth} className="mt-2.5 flex-1" />
          ) : (
            <div className="mt-2.5 flex flex-1 flex-col">
              <SavingsBars months={flows} highlightKey={highlightKey} onSelectMonth={onSelectMonth} />
            </div>
          )}
        </>
      )}
    </Tile>
  );
}
