import type { DashboardOverviewExpenseStats } from '@/types/dashboardOverview';
import type { Narrative } from '@/lib/utils/narrative';
import { cachedFormatCurrencyEUR, formatEuroMinus } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import {
  atPreviousMonth,
  describeCashflow,
  describeScheduledCaption,
  describeScheduledNetCaption,
} from '@/lib/utils/overviewNarrative';
import { MONTH_NAMES } from '@/lib/constants/months';
import { cn } from '@/lib/utils';
import { NarrativeText } from '@/components/ui/narrative-text';
import type { TileCollapse } from '@/components/ui/tile';
import { OverviewTile, TILE_SUB_EYEBROW_CLASS } from './OverviewTile';
import { SeriesDot } from '@/components/ui/series-dot';
import { netFigureClass } from '@/components/cashflow/tiles/CashflowKpiTrio';

interface CashflowTileProps {
  expenseStats: DashboardOverviewExpenseStats;
  /** Current Italy month (1-12) and its day, for the header and the reading. */
  month: number;
  dayOfMonth: number;
  daysInMonth: number;
  /** Current-month savings rate in percent; null when there is no income. */
  savingsRate: number | null;
  /** income / expenses; null when there are no expenses. */
  coverageRatio: number | null;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow (`describeOverviewAsides`). */
  asideWhenClosed?: string;
  className?: string;
}

/** The calendar under one figure, in the figure's own column: 11px, the amount in mono. */
function ScheduledCaption({ caption }: { caption: Narrative | null }) {
  if (!caption) return null;
  return <NarrativeText segments={caption} figureClassName="" className="text-[11px] leading-[1.35] text-muted-foreground" />;
}

/**
 * Colour of a month-over-month delta: a rise in income is good, a rise in spending is not —
 * `positiveGood` flips the reading for the Spese KPI.
 */
function deltaClass(delta: number, positiveGood: boolean): string {
  if (delta === 0) return 'text-muted-foreground';
  return (delta > 0) === positiveGood ? 'text-positive' : 'text-destructive';
}

function DeltaLine({ delta, positiveGood, month }: { delta: number; positiveGood: boolean; month: number }) {
  const previousMonth = MONTH_NAMES[(month + 10) % 12].toLowerCase();
  if (delta === 0) return <p className="text-[11px] text-muted-foreground">come {atPreviousMonth(month)}</p>;
  return (
    <p className="text-[11px] text-muted-foreground">
      <span className={cn('font-mono tabular-nums', deltaClass(delta, positiveGood))}>
        {delta > 0 ? '↑' : '↓'} {formatPercentage(Math.abs(delta), 1)}
      </span>{' '}
      vs {previousMonth}
    </p>
  );
}

/**
 * "Come sta andando il mese?" — the three cashflow figures, each with what is still in the
 * calendar and its change on last month. The top categories deliberately live ONLY in the
 * "Spese per categoria" tile: the same three rows in two tiles read as a layout mistake.
 */
export function CashflowTile({
  expenseStats,
  month,
  dayOfMonth,
  daysInMonth,
  savingsRate,
  coverageRatio,
  collapse,
  asideWhenClosed,
  className,
}: CashflowTileProps) {
  const { income, expenses, net, expensesScheduled = 0, incomeScheduled = 0 } = expenseStats.currentMonth;

  return (
    <OverviewTile
      eyebrow={`Cashflow · ${MONTH_NAMES[month - 1].toLowerCase()}`}
      aside={
        <span className="font-mono tabular-nums">
          giorno {dayOfMonth} di {daysInMonth}
        </span>
      }
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={describeCashflow(savingsRate, expenseStats.delta.expenses, month)}
      className={className}
    >
      {/* The three figures are the WHOLE month, calendar included; what is still in the calendar is
          declared under each figure that contains it, at every width (The Scheduled-Is-Not-Spent
          Rule, DESIGN.md → The Binding-Clause Rule). */}
      {/* Whole euros, an exception to D-AS27 (D-AS31): three 22px figures with cents overlap at 390px. */}
      <div className="mt-4 grid grid-cols-3 gap-3.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-in)" />Entrate</p>
          <p className={cn('font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums', income > 0 ? 'text-income-figure' : 'text-muted-foreground')}>
            {cachedFormatCurrencyEUR(income, true)}
          </p>
          <ScheduledCaption caption={describeScheduledCaption(incomeScheduled, daysInMonth)} />
          <DeltaLine delta={expenseStats.delta.income} positiveGood={true} month={month} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-out)" />Spese</p>
          <p className={cn('font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums', expenses > 0 ? 'text-expense-figure' : 'text-muted-foreground')}>
            {cachedFormatCurrencyEUR(expenses, true)}
          </p>
          <ScheduledCaption caption={describeScheduledCaption(expensesScheduled, daysInMonth)} />
          <DeltaLine delta={expenseStats.delta.expenses} positiveGood={false} month={month} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={TILE_SUB_EYEBROW_CLASS}>Risparmio</p>
          {/* A net that prints as zero takes no «−» (AGENTS.md § Layout and Color Tokens;
              `formatEuroMinus` since 2026-10-12). */}
          <p className={cn('font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums', netFigureClass(net))}>{formatEuroMinus(net, true)}</p>
          <ScheduledCaption caption={describeScheduledNetCaption(expensesScheduled, incomeScheduled, daysInMonth)} />
          <p className="text-[11px] text-muted-foreground">
            {savingsRate !== null ? (
              <span className={cn('font-mono tabular-nums', netFigureClass(net))}>{formatPercentage(savingsRate, 1)}</span>
            ) : (
              <span>—</span>
            )}
            {coverageRatio !== null && (
              <>
                {' '}
                · <span className="font-mono tabular-nums">{coverageRatio.toFixed(2).replace('.', ',')}×</span>
              </>
            )}
          </p>
        </div>
      </div>
    </OverviewTile>
  );
}
