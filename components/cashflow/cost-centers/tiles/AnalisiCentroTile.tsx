'use client';

/**
 * «Le tue analisi» of one center (owner, 2026-12-24): the standard charts the reader adds, kept on the center. Every
 * figure is lib/utils/costCenterCharts.ts's; a new kind is a line in its list and a branch here.
 */

import { Plus, X } from 'lucide-react';
import type { CostCenterChartKind } from '@/types/costCenters';
import type { Expense } from '@/types/expenses';
import {
  COST_CENTER_CHARTS,
  buildCenterPie,
  buildIncomeExpenses,
  describeIncomeExpenses,
  describePieForScreenReader,
  type IncomeExpensesFigures,
  type PieFigures,
} from '@/lib/utils/costCenterCharts';
import { cachedFormatCurrencyEUR, formatEuroMinus, formatPercentage } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface AnalisiCentroTileProps {
  charts: readonly CostCenterChartKind[];
  spending: readonly Expense[];
  income: readonly Expense[];
  now: Date;
  palette: readonly string[];
  onToggle: (kind: CostCenterChartKind) => void;
  disabled?: boolean;
  collapse?: TileCollapse;
  asideWhenClosed?: string;
}

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);

export function AnalisiCentroTile({ charts, spending, income, now, palette, onToggle, disabled = false, collapse, asideWhenClosed }: AnalisiCentroTileProps) {
  const available = COST_CENTER_CHARTS.filter((chart) => !charts.includes(chart.kind));
  return (
    <Tile
      eyebrow="Le tue analisi"
      reading={charts.length === 0 ? [{ text: 'Aggiungi i grafici che ti servono per questo centro: restano salvati qui.' }] : undefined}
      collapse={collapse}
      asideWhenClosed={asideWhenClosed}
    >
      {charts.length > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-6 tablet:grid-cols-2">
          {charts.map((kind) => {
            const chart = COST_CENTER_CHARTS.find((c) => c.kind === kind)!;
            return (
              <section key={kind} aria-label={chart.label} data-center-chart={kind} className="min-w-0 rounded-xl border border-border p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold">{chart.label}</h4>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-my-2 -mr-2 h-11 w-11 text-muted-foreground desktop:h-8 desktop:w-8"
                    aria-label={`Togli ${chart.label}`}
                    disabled={disabled}
                    onClick={() => onToggle(kind)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
                {kind === 'income-expenses' ? (
                  <IncomeExpensesColumns figures={buildIncomeExpenses(spending, income, now)} />
                ) : (
                  <Pie
                    label={chart.label}
                    pie={buildCenterPie(kind, spending, income, now)}
                    palette={palette}
                    empty={kind === 'income-categories' ? 'Nessuna entrata collegata: aggiungile con «Collega voci…».' : 'Nessuna uscita collegata ancora.'}
                  />
                )}
              </section>
            );
          })}
        </div>
      )}
      {available.length > 0 && (
        <div className="mt-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-11 desktop:h-8" disabled={disabled}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Aggiungi un grafico
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {available.map((chart) => (
                <DropdownMenuItem key={chart.kind} onSelect={() => onToggle(chart.kind)} className="flex-col items-start gap-0 [@media(pointer:coarse)]:min-h-11">
                  <span className="text-[13px] font-medium">{chart.label}</span>
                  <span className="text-[11px] text-muted-foreground">{chart.hint}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </Tile>
  );
}

const PLOT_HEIGHT = 150;

/** Income, spending, and the difference standing between the two levels (a waterfall of three columns). */
function IncomeExpensesColumns({ figures }: { figures: IncomeExpensesFigures }) {
  const { income, expenses, difference } = figures;
  const max = Math.max(income, expenses);
  const px = (value: number) => (max > 0 ? (value / max) * PLOT_HEIGHT : 0);
  const columns = [
    { label: 'Entrate', value: euro(income), bottom: 0, height: px(income), color: 'var(--flow-in)', text: 'text-feed-income-figure' },
    { label: 'Uscite', value: euro(expenses), bottom: 0, height: px(expenses), color: 'var(--flow-out)', text: 'text-expense-figure' },
    {
      label: 'Differenza',
      value: difference > 0 ? `+${euro(difference)}` : formatEuroMinus(difference),
      bottom: px(Math.min(income, expenses)),
      height: px(Math.abs(difference)),
      color: difference < 0 ? 'var(--destructive)' : 'var(--positive)',
      text: difference < 0 ? 'text-destructive' : difference > 0 ? 'text-positive' : 'text-foreground',
    },
  ];
  return (
    <>
      <NarrativeText segments={describeIncomeExpenses(figures)} className="mt-2 text-[13px] leading-[1.45] text-muted-foreground" />
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {columns.map((column) => (
          <div key={column.label} className="flex min-w-0 flex-col-reverse items-center">
            <dt className="mt-1.5 text-[12px] text-muted-foreground">{column.label}</dt>
            <dd className="relative w-full border-b border-border" style={{ height: PLOT_HEIGHT + 22 }}>
              <span
                aria-hidden="true"
                className="absolute left-1/2 w-[62%] max-w-[88px] -translate-x-1/2 rounded-t-[4px]"
                style={{ bottom: column.bottom, height: Math.max(column.height, max > 0 ? 2 : 0), background: column.color, opacity: 0.8 }}
              />
              <span
                className={cn('absolute inset-x-0 text-center font-mono text-[14px] leading-[18px] font-semibold whitespace-nowrap tabular-nums', column.text)}
                style={{ bottom: column.bottom + column.height + 3 }}
              >
                {column.value}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const RADIUS = 42;
const RING = 16;
const LENGTH = 2 * Math.PI * RADIUS;

/** A ring with the total in its hole and every slice named beside it, amount and share. */
function Pie({ label, pie, palette, empty }: { label: string; pie: PieFigures; palette: readonly string[]; empty: string }) {
  if (pie.total <= 0) return <p className="mt-2 text-[13px] leading-[1.45] text-muted-foreground">{empty}</p>;
  const colorOf = (index: number, rest: boolean) => (rest ? 'var(--muted-foreground)' : palette[index % palette.length]);
  const arcs = pie.slices.map((slice, i) => ({ ...slice, start: pie.slices.slice(0, i).reduce((sum, s) => sum + s.share, 0) }));
  const gap = pie.slices.length > 1 ? 1.2 : 0;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-4">
      <div className="relative h-[160px] w-[160px] shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label={describePieForScreenReader(label, pie)}>
          {arcs.map((slice, i) => (
            <circle
              key={slice.key}
              cx={50}
              cy={50}
              r={RADIUS - RING / 2 + 4}
              fill="none"
              stroke={colorOf(i, slice.rest)}
              strokeWidth={RING}
              pathLength={LENGTH}
              strokeDasharray={`${Math.max((slice.share / 100) * LENGTH - gap, 0.6)} ${LENGTH}`}
              strokeDashoffset={-(slice.start / 100) * LENGTH}
            >
              <title>{`${slice.label}: ${euro(slice.value)}`}</title>
            </circle>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
          <span className="text-[11px] text-muted-foreground">Totale</span>
          <span className="font-mono text-[15px] font-semibold tabular-nums">{euro(pie.total)}</span>
        </div>
      </div>
      <ul className="flex min-w-[180px] flex-1 flex-col gap-1.5">
        {arcs.map((slice, i) => (
          <li key={slice.key} className="flex items-baseline gap-2 text-[13px]">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(i, slice.rest) }} />
            <span className="min-w-0 flex-1 truncate">{slice.label}</span>
            <span className="font-mono tabular-nums">{euro(slice.value)}</span>
            <span className="w-10 text-right font-mono text-[12px] text-muted-foreground tabular-nums">{formatPercentage(slice.share, 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
