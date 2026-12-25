'use client';

import type { Narrative } from '@/lib/utils/narrative';
import { narrativeToText } from '@/lib/utils/narrative';
import type { MonthsAtDay, SpendingTrend, TrendComparison, TrendComparisonId, TrendView } from '@/lib/utils/spendingTrend';
import { AverageMonths } from '@/components/cashflow/tiles/AverageMonths';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { SeriesLegend, type SeriesLegendItem } from '@/components/ui/series-legend';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { lazyComponent } from '@/components/ui/lazy-component';

/** The plot is a chunk of its own: recharts stays out of Tracciamento's first load. Module level, never in a render. */
const AndamentoChart = lazyComponent(() => import('@/components/cashflow/tiles/AndamentoChart').then((m) => m.AndamentoChart));

const MonthsAtDayChart = lazyComponent(() => import('@/components/cashflow/tiles/MonthsAtDayChart').then((m) => m.MonthsAtDayChart));

/** The two drawings (owner's words, 2026-12-25): the month on its own days, or every month at today's day. */
const viewOptions = (day: number | null) => [
  { value: 'giorni' as const, label: 'Andamento mensile' },
  { value: 'mesi' as const, label: day !== null ? 'Confronto a oggi' : 'Confronto tra mesi' },
];

interface AndamentoTileProps {
  trend: SpendingTrend;
  /** The comparison drawn; null when none is available (the area alone). */
  chosen: TrendComparison | null;
  onChoose: (id: TrendComparisonId) => void;
  /** The reading of the view on screen. */
  reading: Narrative;
  view: TrendView;
  onViewChange: (view: TrendView) => void;
  /** Every month at the same day; null when there is nothing to compare, and the switch goes with it. */
  monthsAtDay: MonthsAtDay | null;
  /** The monthly ceiling for the «oltre il tetto» zone: a running or future month only; null otherwise. */
  cap?: number | null;
  /** Takes a month ('YYYY-MM') out of the mean, or puts it back. */
  onToggleMonth: (key: string) => void;
  /** THE tile's anchor (`trk-andamento`, CF10): with a month the tile leads the page and is never a row. */
  id?: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440 and when it leads. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow («giorno per giorno»). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * «Sto spendendo più o meno del solito, a questo punto del mese?» — two drawings of one question (D-CF48): every month
 * at the same day («Confronto a oggi», MonthsAtDayChart.tsx), or the month's spending accumulated
 * day by day as the fading area of Storico › Evoluzione, against ONE dashed comparison the pill picks
 * (D-AM3, D-AM11). Every figure is born in `lib/utils/spendingTrend.ts`, the reading in
 * `describeSpendingTrend`; the plot is the app's Recharts door, ticks in `CHART_TICK_STYLE`. With a
 * fine pointer a tooltip reads the day; a touch gets none — the reading says it (The Hover Reading Rule).
 */
export function AndamentoTile({ trend, chosen, onChoose, reading, id, collapse, asideWhenClosed, className, cap = null, onToggleMonth, view, onViewChange, monthsAtDay }: AndamentoTileProps) {
  // A comparison is a baseline, not a series: the neutral grey of Capitale e mercato's invested
  // capital and of Rendimenti's benchmark, never a palette slot.
  const comparisonColor = 'var(--capital-invested)';
  const monthName = MONTH_NAMES[trend.month - 1];
  const showCalendar = trend.scheduledTotal > 0;
  const hasArea = trend.spent.length > 0;
  // The months of the mean, only while the mean is what is drawn — or gone because every month was taken out.
  const media = trend.comparisons.find((comparison) => comparison.id === 'media');
  const showMonths = trend.averageMonths.length > 0 && (chosen?.id === 'media' || !media?.available);

  const months = view === 'mesi' ? monthsAtDay : null;
  const reference = months?.reference ?? null;

  const legend: SeriesLegendItem[] = months ? [
    { label: `${months.day !== null ? `Speso fino al giorno ${months.day}` : 'Speso nel mese'}`, colors: ['var(--hero-series)'] },
    ...(reference && reference.months > 1 ? [{ label: `Massimo ${cachedFormatCurrencyEUR(reference.max, true)}`, colors: ['var(--destructive)'] }] : []),
    ...(reference ? [{ label: `Media ${cachedFormatCurrencyEUR(reference.mean, true)}`, colors: [comparisonColor] }] : []),
    ...(reference && reference.months > 1 ? [{ label: `Minimo ${cachedFormatCurrencyEUR(reference.min, true)}`, colors: ['var(--positive)'] }] : []),
  ] : [
    ...(hasArea ? [{ label: `${monthName} ${trend.year}`, colors: ['var(--hero-series)'] }] : []),
    ...(showCalendar ? [{ label: 'Già in calendario', colors: ['var(--hero-series)'] }] : []),
    ...(chosen ? [{ label: chosen.label, colors: [comparisonColor] }] : []),
  ];

  return (
    <Tile
      eyebrow="Andamento del mese"
      aside={
        monthsAtDay ? (
          <SegmentedPill look="outline" options={viewOptions(monthsAtDay.day)} value={view} onChange={onViewChange} layoutId="andamento-vista" ariaLabel="Vista del grafico" semantics="radio" />
        ) : (
          <span className="font-mono tabular-nums">{monthName} {trend.year}</span>
        )
      }
      reading={reading}
      {...(collapse ? { collapse } : { id })}
      asideWhenClosed={asideWhenClosed}
      className={className}
    >
      {!months && <div className="mt-3 flex">
        <SegmentedPill size="sm"
          options={trend.comparisons.map((comparison) => ({
            value: comparison.id,
            label: comparison.label,
            ...(comparison.available ? {} : { unavailable: { reason: comparison.reason ?? 'Non disponibile' } }),
          }))}
          // No comparison drawn = nothing selected (the pill's own rule for a value no option matches).
          value={(chosen?.id ?? '') as TrendComparisonId}
          onChange={onChoose}
          layoutId="andamento-confronto"
          ariaLabel="Confronta con"
          semantics="radio"
        />
      </div>}

      {/* The plot is the element that stretches: absolute inside a flex-1 box (Evoluzione's way), up to 640px at
          1440 (CF10): beside a taller mosaic the legend stays under the plot and the rest of the tile is blank. */}
      <div className="relative mt-3 flex-1 max-desktop:min-h-[160px] desktop:min-h-[170px] desktop:max-h-[640px]">
        <div className="absolute inset-0">
          {months ? (
            <MonthsAtDayChart
              view={months}
              ariaLabel={`Speso ${months.day !== null ? `fino al giorno ${months.day}` : 'in tutto il mese'}, mese per mese. ${narrativeToText(reading)}`}
              fallback={<div className="h-full w-full" aria-hidden="true" />}
            />
          ) : <AndamentoChart
            trend={trend}
            chosen={chosen}
            comparisonColor={comparisonColor}
            cap={cap}
            ariaLabel={`Spesa cumulata di ${monthName.toLowerCase()} ${trend.year}, giorno per giorno. ${narrativeToText(reading)}`}
            fallback={<div className="h-full w-full" aria-hidden="true" />}
          />}
        </div>
      </div>

      {legend.length > 0 && <SeriesLegend items={legend} className="mt-2.5" />}
      {(months || showMonths) && <AverageMonths months={trend.averageMonths} atDay={months !== null} onToggle={onToggleMonth} />}
    </Tile>
  );
}
