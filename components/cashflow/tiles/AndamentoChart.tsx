'use client';

/**
 * The plot of «Andamento del mese» (AndamentoTile.tsx), a chunk of its own: recharts is the heavy part of the
 * tile and Tracciamento draws it only for a month, so the tab's first load never carries it
 * (`lazyComponent`, doc/guide/velocita.md). Fed by `buildTrendData`; the words and the pill stay in the tile.
 */

import { useId } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from '@/components/ui/charts/recharts';
import { useChartMotion } from '@/lib/hooks/useChartMotion';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { type SpendingTrend, type TrendComparison } from '@/lib/utils/spendingTrend';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import { CHART_TICK_STYLE } from '@/components/cashflow/costCenterStyles';

interface TrendDatum {
  day: number;
  spent: number | null;
  calendar: number | null;
  comparison: number | null;
}

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  padding: '8px 10px',
  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
  maxWidth: 260,
} as const;

/**
 * The ordinate's tick: thousands keep one decimal when the step is not whole («0,5k €», «1,5k €»). The shared
 * `formatCurrencyCompact` rounds to the thousand, so a month under ~3.000 € whose ticks sit at 500 € steps read
 * «1k € · 1k € · 2k €» — repeated and wrong labels on the axis.
 */
export function formatTrendTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 1 })} Mln\u00A0€`;
  if (abs >= 1_000) return `${(value / 1_000).toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 1 })}k\u00A0€`;
  return `${Math.round(value)}\u00A0€`;
}

/** The days the axis names: the first, the 8th, 15th, 22nd and the last of the month. */
export function trendAxisTicks(daysInMonth: number): number[] {
  return [...new Set([1, 8, 15, 22, daysInMonth])];
}

/**
 * The chart's rows (module-level and pure so the tile stays a layout): the spent area runs to today,
 * the calendar line starts AT today's value (so the two touch) and runs to the month's last day, the
 * comparison covers the whole axis. A past month has no calendar, a future one has no area.
 */
export function buildTrendData(trend: SpendingTrend, chosen: TrendComparison | null): TrendDatum[] {
  const spentDays = trend.spent.length;
  const showCalendar = trend.scheduledTotal > 0;
  return Array.from({ length: trend.daysInMonth }, (_, i) => {
    const day = i + 1;
    return {
      day,
      spent: day <= spentDays ? trend.spent[i] : null,
      calendar: showCalendar && day >= Math.max(spentDays, 1) ? trend.withCalendar[i] : null,
      comparison: chosen?.series?.[i] ?? null,
    };
  });
}

/**
 * The y domain's top: the highest value drawn, and always the ceiling with a margin above it so the «oltre il tetto»
 * zone has room (D-CF8). `null` = let the chart decide (no ceiling to keep in view).
 */
export function trendYMax(data: readonly TrendDatum[], cap: number | null): number | null {
  if (!cap) return null;
  let max = cap;
  for (const d of data) {
    for (const v of [d.spent, d.calendar, d.comparison]) if (v !== null && v > max) max = v;
  }
  const withRoom = max === cap ? cap * 1.25 : max * 1.08;
  return Math.ceil(withRoom / 100) * 100;
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: TrendDatum }>;
  monthShort: string;
  comparisonLabel: string | null;
}

function TrendTooltip({ active, payload, monthShort, comparisonLabel }: TrendTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const mine = point.spent ?? point.calendar;
  return (
    <div style={TOOLTIP_STYLE} className="flex flex-col gap-1 text-[11px]">
      <span className="font-mono text-xs font-medium text-muted-foreground">
        {point.day} {monthShort}
      </span>
      {mine !== null && (
        <span className="text-muted-foreground">
          {point.spent !== null ? 'Speso' : 'Con il calendario'}{' '}
          <span className="font-mono text-[13px] font-semibold tabular-nums text-card-foreground">{cachedFormatCurrencyEUR(mine, true)}</span>
        </span>
      )}
      {comparisonLabel && point.comparison !== null && (
        <span className="text-muted-foreground">
          {comparisonLabel} <span className="font-mono font-semibold tabular-nums text-card-foreground">{cachedFormatCurrencyEUR(point.comparison, true)}</span>
        </span>
      )}
    </div>
  );
}


interface AndamentoChartProps {
  trend: SpendingTrend;
  chosen: TrendComparison | null;
  comparisonColor: string;
  ariaLabel: string;
  /** The monthly ceiling for a running or future month; null draws no zone. */
  cap?: number | null;
}

export function AndamentoChart({ trend, chosen, comparisonColor, ariaLabel, cap = null }: AndamentoChartProps) {
  const chartMotion = useChartMotion();
  const gradientId = useId().replace(/:/g, '');
  const finePointer = useMediaQuery('(pointer: fine)');
  const data = buildTrendData(trend, chosen);
  const monthName = MONTH_NAMES[trend.month - 1];
  const monthShort = MONTH_NAMES_SHORT[trend.month - 1];
  const showCalendar = trend.scheduledTotal > 0;
  const hasArea = trend.spent.length > 0;
  const yMax = trendYMax(data, cap);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
        role="img"
        aria-label={ariaLabel}
        accessibilityLayer={false}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--hero-series)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--hero-series)" stopOpacity={0.02} />
          </linearGradient>
          {/* The zone above the ceiling: the theme's third colour, stronger at the line and fading upward (D-CF8). */}
          <linearGradient id={`${gradientId}-cap`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.24} />
            <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.06} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="day" ticks={trendAxisTicks(trend.daysInMonth)} tick={CHART_TICK_STYLE} axisLine={false} tickLine={false} interval={0} />
        <YAxis tickFormatter={formatTrendTick} tick={CHART_TICK_STYLE} axisLine={false} tickLine={false} width={52} domain={[0, yMax ?? 'auto']} allowDataOverflow={false} />
        {finePointer && (
          <Tooltip
            content={<TrendTooltip monthShort={monthShort} comparisonLabel={chosen?.label ?? null} />}
            cursor={{ stroke: 'var(--foreground)', strokeOpacity: 0.25, strokeWidth: 1 }}
          />
        )}
        {cap !== null && yMax !== null && (
          <ReferenceArea
            y1={cap}
            y2={yMax}
            fill={`url(#${gradientId}-cap)`}
            stroke="none"
            ifOverflow="hidden"
            label={{ value: `oltre il tetto di ${cachedFormatCurrencyEUR(cap, true)}`, position: 'insideBottomLeft', fontSize: 10, fill: 'var(--muted-foreground)' }}
          />
        )}
        {trend.today !== null && <ReferenceLine x={trend.today} stroke="var(--muted-foreground)" strokeOpacity={0.6} strokeDasharray="2 3" />}
        {chosen && (
          <Line
            {...chartMotion}
            type="monotone"
            dataKey="comparison"
            name={chosen.label}
            stroke={comparisonColor}
            strokeWidth={1.75}
            strokeDasharray="5 4"
            dot={false}
            activeDot={false}
          />
        )}
        {showCalendar && (
          <Line
            {...chartMotion}
            type="stepAfter"
            dataKey="calendar"
            name="Già in calendario"
            stroke="var(--hero-series)"
            strokeOpacity={0.7}
            strokeWidth={2}
            strokeDasharray="3 3"
            dot={false}
            activeDot={false}
          />
        )}
        {hasArea && (
          <Area
            {...chartMotion}
            type="monotone"
            dataKey="spent"
            name={`${monthName} ${trend.year}`}
            stroke="var(--hero-series)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 1.5, stroke: 'var(--foreground)', fill: 'var(--hero-series)' }}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
