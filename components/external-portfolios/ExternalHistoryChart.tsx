'use client';

/** Value and money put in, over time: the distance between the two IS the gain. The series is the server's. */

import { useId } from 'react';
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from '@/components/ui/charts/recharts';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { useChartMotion } from '@/lib/hooks/useChartMotion';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatCurrencyCompact } from '@/lib/utils/currencyCompact';
import { formatDay } from '@/lib/utils/externalPortfolioNarrative';
import type { ExternalHistoryPoint } from '@/types/externalPortfolios';

const TICK = { fontSize: 11, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-geist-sans)' };
const LABELS: Record<string, string> = { value: 'Valore', contributed: 'Versato' };
const DAY_MS = 86_400_000;
/** Months alone would repeat on a plan of a few months: there the day is said too. */
const axisLabel = (time: number, isLong: boolean): string =>
  new Date(time).toLocaleDateString('it-IT', isLong ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });

export function ExternalHistoryChart({ points, name }: { points: readonly ExternalHistoryPoint[]; name: string }) {
  const [color] = useChartColors();
  const chartMotion = useChartMotion();
  const gradientId = useId();
  const data = points.map((point) => ({ ...point, time: Date.parse(`${point.day}T12:00:00`) }));
  const last = points[points.length - 1];
  const isLong = data[data.length - 1].time - data[0].time > 540 * DAY_MS;

  return (
    <div>
      <div role="img" aria-label={`Andamento di ${name}: valore ${cachedFormatCurrencyEUR(last.value, true)}, versato ${cachedFormatCurrencyEUR(last.contributed, true)}`} className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 20, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={color} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(time) => axisLabel(time, isLong)} tick={TICK} axisLine={false} tickLine={false} minTickGap={48} />
            <YAxis width={44} tickFormatter={(value) => formatCurrencyCompact(value)} tick={TICK} axisLine={false} tickLine={false} />
            <Tooltip
              formatter={(value, key) => [cachedFormatCurrencyEUR(value as number), LABELS[String(key)] ?? '']}
              labelFormatter={(time) => formatDay(new Date(time as number).toISOString().slice(0, 10))}
              contentStyle={{ backgroundColor: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--popover-foreground)', fontSize: 12 }}
            />
            {/* Both straight between the same days: another shape on one of them would draw a gain that is not there. */}
            <Area {...chartMotion} type="linear" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#${gradientId})`} />
            <Line {...chartMotion} type="linear" dataKey="contributed" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground" aria-hidden="true">
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full" style={{ backgroundColor: color }} />
          Valore
        </li>
        <li className="flex items-center gap-1.5">
          <span className="w-4 border-t-[1.5px] border-dashed border-muted-foreground" />
          Versato
        </li>
      </ul>
    </div>
  );
}
