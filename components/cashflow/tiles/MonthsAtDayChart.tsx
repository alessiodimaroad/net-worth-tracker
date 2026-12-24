'use client';

/**
 * «Mesi a confronto» of Andamento del mese (D-CF48): one point per month, its spending up to the same day, against the
 * mean, the lowest and the highest of the closed ones. Its scale does not start at zero: a line reads the difference
 * among months, which at zero would be a ripple. A chunk of its own, like the day-by-day plot (recharts).
 */

import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from '@/components/ui/charts/recharts';
import { useChartMotion } from '@/lib/hooks/useChartMotion';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { MONTH_NAMES } from '@/lib/constants/months';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import type { MonthsAtDay } from '@/lib/utils/spendingTrend';
import { CHART_TICK_STYLE } from '@/components/cashflow/costCenterStyles';

const wholeEuro = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });
/** Below this width per point the figures would touch: only the lowest, the highest and the month's own are printed. */
const MIN_LABEL_WIDTH = 40;

interface Datum {
  key: string;
  short: string;
  name: string;
  value: number;
  current: boolean;
  labelled: boolean;
}

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: Datum;
}

/** The point and its figure above it; the month's own point larger and full. */
function MonthDot({ cx, cy, payload, everyLabel }: DotProps & { everyLabel: boolean }) {
  if (cx === undefined || cy === undefined || !payload) return null;
  return (
    <g data-month-point={payload.key}>
      <circle cx={cx} cy={cy} r={payload.current ? 5 : 3.5} fill={payload.current ? 'var(--hero-series)' : 'var(--card)'} stroke="var(--hero-series)" strokeWidth={2} />
      {(everyLabel || payload.labelled) && (
        <text
          x={cx}
          y={cy - 11}
          textAnchor="middle"
          fontSize={11}
          fontWeight={payload.current ? 700 : 500}
          fill="var(--foreground)"
          stroke="var(--card)"
          strokeWidth={3}
          paintOrder="stroke"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {wholeEuro.format(payload.value)}
        </text>
      )}
    </g>
  );
}

function MonthTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Datum }> }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-2.5 py-2 text-[11px] shadow-md">
      <span className="block text-muted-foreground">{point.name}</span>
      <span className="font-mono text-[13px] font-semibold tabular-nums text-card-foreground">{cachedFormatCurrencyEUR(point.value)}</span>
    </div>
  );
}

/** Room for the figures above the highest point and air under the lowest line; never below zero. */
export function monthsDomain(values: readonly number[]): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, high * 0.1, 1);
  const step = 10 ** Math.max(Math.floor(Math.log10(span)) - 1, 0) * 5;
  return [Math.max(Math.floor((low - span * 0.3) / step) * step, 0), Math.ceil((high + span * 0.25) / step) * step];
}

export function MonthsAtDayChart({ view, ariaLabel }: { view: MonthsAtDay; ariaLabel: string }) {
  const chartMotion = useChartMotion();
  const finePointer = useMediaQuery('(pointer: fine)');
  const [width, setWidth] = useState(0);
  const { reference, points } = view;
  const closed = points.filter((point) => !point.current);
  const lowestKey = closed.find((point) => point.value === reference?.min)?.key;
  const highestKey = closed.find((point) => point.value === reference?.max)?.key;
  const data: Datum[] = points.map((point) => ({
    key: point.key,
    short: MONTH_NAMES_SHORT[point.month - 1],
    name: `${MONTH_NAMES[point.month - 1]} ${point.year}`,
    value: point.value,
    current: point.current,
    labelled: point.current || point.key === lowestKey || point.key === highestKey,
  }));
  const shortByKey = new Map(data.map((item) => [item.key, item.short]));
  const everyLabel = width / data.length >= MIN_LABEL_WIDTH;

  return (
    <ResponsiveContainer width="100%" height="100%" onResize={(next) => setWidth(next)}>
      <LineChart data={data} margin={{ top: 8, right: 22, left: 22, bottom: 0 }} role="img" aria-label={ariaLabel} accessibilityLayer={false}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="key" tickFormatter={(key: string) => shortByKey.get(key) ?? ''} tick={CHART_TICK_STYLE} axisLine={false} tickLine={false} interval={0} />
        <YAxis hide domain={monthsDomain(points.map((point) => point.value))} allowDataOverflow />
        {finePointer && <Tooltip content={<MonthTooltip />} cursor={{ stroke: 'var(--foreground)', strokeOpacity: 0.25, strokeWidth: 1 }} />}
        {reference && reference.months > 1 && (
          <>
            <ReferenceLine y={reference.max} stroke="var(--destructive)" strokeWidth={1.75} strokeDasharray="6 5" />
            <ReferenceLine y={reference.min} stroke="var(--positive)" strokeWidth={1.75} strokeDasharray="6 5" />
          </>
        )}
        {reference && <ReferenceLine y={reference.mean} stroke="var(--capital-invested)" strokeWidth={1.75} strokeDasharray="6 5" />}
        <Line
          {...chartMotion}
          type="linear"
          dataKey="value"
          stroke="var(--hero-series)"
          strokeWidth={2.5}
          dot={({ cx, cy, payload }) => <MonthDot key={(payload as Datum).key} cx={cx} cy={cy} payload={payload as Datum} everyLabel={everyLabel} />}
          activeDot={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
