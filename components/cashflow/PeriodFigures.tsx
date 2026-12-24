import type { PeriodCashflowTotals } from '@/lib/utils/tracciamentoSummary';
import { cachedFormatCurrencyEUR, formatEuroMinus, formatPercentageIt, withTypographicMinus } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { SeriesDot } from '@/components/ui/series-dot';
import { SettledFigure } from '@/components/ui/settled-figure';
import { netFigureClass } from '@/components/cashflow/tiles/CashflowKpiTrio';

const wholeEuro = (value: number) => cachedFormatCurrencyEUR(value, true);
const VALUE_CLASS = 'font-mono text-[clamp(17px,6cqw,42px)] font-bold leading-none tracking-[-0.01em] tabular-nums';
const CAPTION_CLASS = 'text-[11px] leading-[1.4] text-muted-foreground desktop:text-[13px]';

interface PeriodFiguresProps {
  /** «Dicembre», «Il 2026 finora» (`describePeriodSubject`). */
  subject: string;
  /** The whole period, its calendar included. */
  totals: PeriodCashflowTotals;
  /** The part of the totals dated after today. */
  scheduled: { income: number; expenses: number };
}

function Scheduled({ value }: { value: number }) {
  if (value < 0.5) return null;
  return (
    <p className={CAPTION_CLASS}>
      di cui <span className="font-mono tabular-nums">{wholeEuro(value)}</span> in calendario
    </p>
  );
}

/** «Quanto è entrato, quanto è uscito, quanto resta?» — the head of Tracciamento (owner, 2026-12-24, D-CF46). */
export function PeriodFigures({ subject, totals, scheduled }: PeriodFiguresProps) {
  const { income, expenses, net, savingsRate } = totals;
  const rate = savingsRate === null ? null : withTypographicMinus(savingsRate, formatPercentageIt(Math.abs(savingsRate), 0));
  return (
    <div className="@container w-full max-w-[860px]">
      <h2 className="sr-only">{`${subject}: entrate, uscite e risparmio`}</h2>
      <div className="grid grid-cols-3 gap-3 desktop:gap-10">
        <div className="flex min-w-0 flex-col gap-2">
          <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-in)" />Entrate</p>
          <p className={cn(VALUE_CLASS, income > 0 ? 'text-income-figure' : 'text-muted-foreground')}>
            <SettledFigure value={income} format={wholeEuro} memoryKey="head:income" />
          </p>
          <Scheduled value={scheduled.income} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className={TILE_SUB_EYEBROW_CLASS}><SeriesDot color="var(--flow-out)" />Uscite</p>
          <p className={cn(VALUE_CLASS, expenses > 0 ? 'text-expense-figure' : 'text-muted-foreground')}>
            <SettledFigure value={expenses} format={wholeEuro} memoryKey="head:expenses" />
          </p>
          <Scheduled value={scheduled.expenses} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className={TILE_SUB_EYEBROW_CLASS}>Risparmio</p>
          <p className={cn(VALUE_CLASS, net > 0 ? 'text-positive' : net < 0 ? 'text-destructive' : netFigureClass(net))}>
            <SettledFigure value={net} format={formatEuroMinus} memoryKey="head:net" />
          </p>
          {rate !== null && (
            <p className={CAPTION_CLASS}>
              <span className="font-mono tabular-nums">{rate}</span> delle entrate
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
