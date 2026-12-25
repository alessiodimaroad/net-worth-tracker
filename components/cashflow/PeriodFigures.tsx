import type { ReactNode, RefObject } from 'react';
import { Pencil } from 'lucide-react';
import type { SavingsGoalReading } from '@/lib/utils/savingsGoal';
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
  /** The month's savings goal and what is over it (D-CF54); null outside a month or without one. */
  goal?: SavingsGoalReading | null;
  /** Opens «Tetto e budget» on the goal; absent where it cannot be edited. */
  onEditGoal?: () => void;
  goalRef?: RefObject<HTMLButtonElement | null>;
}

/** The goal's green, deeper than the green of what is over it: both are earned, and they are two different things. */
const GOAL_GREEN = 'color-mix(in oklab, var(--positive) 58%, var(--foreground))';
const EXTRA_GREEN = 'var(--positive)';

/** One part of the split: its piece of the bar, the amount, its words. Two of them are as tall as the figure beside. */
function GoalPart({ color, alone = false, amount, children }: { color?: string; alone?: boolean; amount: string; children: ReactNode }) {
  return (
    <div className={cn('flex items-center gap-2.5 whitespace-nowrap', alone ? 'h-[42px]' : 'h-5')}>
      <span className={cn('h-full w-1 shrink-0 rounded-full', !color && 'bg-muted-foreground/40')} style={{ background: color }} aria-hidden="true" />
      <span className="min-w-[64px] font-mono text-[17px] font-bold leading-none tabular-nums text-foreground" style={{ color }}>{amount}</span>
      <span className="flex items-center gap-1.5 text-[12px] leading-none text-muted-foreground">{children}</span>
    </div>
  );
}

/**
 * Risparmio opened into its two parts, one on the other and together as tall as the figure they make (owner,
 * 2026-12-25): what is over the goal above, the goal under it, a bar in two pieces in place of a brace. Until the goal
 * is reached there is ONE part, what is saved of it: never a minus.
 */
function GoalSplit({ goal, onEdit, editRef }: { goal: SavingsGoalReading; onEdit?: () => void; editRef?: RefObject<HTMLButtonElement | null> }) {
  return (
    <div role="group" aria-label="Obiettivo di risparmio" data-savings-goal="" className="flex flex-col gap-0.5">
      {goal.extra > 0 && (
        <GoalPart color={EXTRA_GREEN} amount={`+${wholeEuro(goal.extra)}`}>{goal.extraLabel}</GoalPart>
      )}
      <GoalPart color={goal.reached ? GOAL_GREEN : undefined} alone={goal.extra === 0} amount={wholeEuro(goal.toGoal)}>
        {goal.reached ? 'obiettivo' : <span>su <span className="font-mono tabular-nums">{wholeEuro(goal.goal)}</span></span>}
        <span
          className={cn('rounded-full border px-1.5 text-[10.5px] font-medium leading-[16px]', goal.reached ? 'text-positive' : 'text-destructive')}
          style={{ borderColor: `color-mix(in oklab, var(--${goal.reached ? 'positive' : 'destructive'}) 55%, transparent)`, background: 'color-mix(in oklab, var(--card) 88%, transparent)' }}
        >
          {goal.chip}
        </span>
        {onEdit && (
          <button
            ref={editRef}
            type="button"
            onClick={onEdit}
            aria-label="Modifica obiettivo di risparmio"
            className="-m-1 rounded p-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:-m-4 [@media(pointer:coarse)]:p-4"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </GoalPart>
    </div>
  );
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
export function PeriodFigures({ subject, totals, scheduled, goal = null, onEditGoal, goalRef }: PeriodFiguresProps) {
  const { income, expenses, net, savingsRate } = totals;
  const rate = savingsRate === null ? null : withTypographicMinus(savingsRate, formatPercentageIt(Math.abs(savingsRate), 0));
  return (
    <div className={cn('@container w-full', goal ? 'max-w-[1040px]' : 'max-w-[860px]')}>
      <h2 className="sr-only">{`${subject}: entrate, uscite e risparmio`}</h2>
      <div className={cn('grid grid-cols-3 gap-3', goal ? 'desktop:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] desktop:gap-x-5' : 'desktop:gap-x-10 desktop:gap-y-2')}>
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
          <p className={cn(TILE_SUB_EYEBROW_CLASS, goal && 'whitespace-nowrap desktop:w-0')}>
            {/* With a goal the column is as wide as its figure: the words run over the split, which stays beside the figure. */}
            Risparmio
            {/* Beside the word where there is room: a line under the figure would push the two tiles down (D-CF52). */}
            {rate !== null && <span className="ml-1.5 hidden font-normal desktop:inline"><span className="font-mono tabular-nums">{rate}</span> delle entrate</span>}
          </p>
          <p className={cn(VALUE_CLASS, net > 0 ? 'text-positive' : net < 0 ? 'text-destructive' : netFigureClass(net))}>
            <SettledFigure value={net} format={formatEuroMinus} memoryKey="head:net" />
          </p>
          {rate !== null && (
            <p className={cn(CAPTION_CLASS, 'desktop:hidden')}>
              <span className="font-mono tabular-nums">{rate}</span> delle entrate
            </p>
          )}
        </div>
        {/* The way in, at every width (owner, 2026-12-25): from a phone the goal could not be found. */}
        {!goal && onEditGoal && (
          <button
            ref={goalRef}
            type="button"
            onClick={onEditGoal}
            className="col-span-3 -my-2 flex min-h-11 items-center justify-self-end text-[13px] text-foreground underline decoration-muted-foreground/50 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring desktop:col-span-1 desktop:col-start-3 desktop:my-0 desktop:min-h-0 desktop:justify-self-start desktop:text-[12px] desktop:text-muted-foreground desktop:no-underline desktop:hover:text-foreground desktop:hover:underline"
          >
            Imposta un obiettivo di risparmio
          </button>
        )}
        {goal && (
          // At 1440 the split starts where the figure does: under the eyebrow (16px) and its gap (8px).
          <div className="col-span-3 desktop:col-span-1 desktop:pt-6">
            <GoalSplit goal={goal} onEdit={onEditGoal} editRef={goalRef} />
          </div>
        )}
      </div>
    </div>
  );
}
