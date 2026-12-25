import { cn } from '@/lib/utils';
import { MONTH_NAMES } from '@/lib/constants/months';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import type { TrendAverageMonth } from '@/lib/utils/spendingTrend';

const BAR_HEIGHT = 20;
const wholeEuro = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });

/**
 * «Quali mesi fanno la media?» (owner, 2026-12-24) — a small column per closed month, as tall as its
 * spending: a tap takes the month out of the mean (hollow, struck through) or puts it back. ONE choice for the tile's
 * two drawings (D-CF48).
 */
export function AverageMonths({ months, atDay = false, onToggle }: { months: readonly TrendAverageMonth[]; /** Print each month up to the period's day, as «Confronto a oggi» draws it. */ atDay?: boolean; onToggle: (key: string) => void }) {
  const valueOf = (item: TrendAverageMonth) => (atDay ? item.atDay : item.total);
  const highest = Math.max(...months.map(valueOf), 1);
  const out = months.filter((item) => !item.included).length;
  return (
    <div className="mt-2.5 border-t border-border pt-2">
      <p className="text-[11px] leading-[1.45] text-muted-foreground">
        {out === 0
          ? 'Mesi nella media, in euro. Tocca un mese per toglierlo.'
          : `${out} ${out === 1 ? 'mese tolto' : 'mesi tolti'} dalla media. Toccalo di nuovo per rimetterlo.`}
      </p>
      <div role="group" aria-label="Mesi nella media" className="mt-1 grid grid-cols-6 gap-1 desktop:grid-cols-12">
        {months.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.included}
            aria-label={`${MONTH_NAMES[item.month - 1]} ${item.year}, ${cachedFormatCurrencyEUR(valueOf(item), true)}`}
            title={item.included ? 'Togli dalla media' : 'Rimetti nella media'}
            onClick={() => onToggle(item.key)}
            className="flex min-w-0 flex-col items-center rounded-md px-0.5 py-1.5 desktop:py-1 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex w-full items-end justify-center" style={{ height: BAR_HEIGHT }} aria-hidden="true">
              <span
                className={cn('w-3.5 rounded-t-[3px] border', item.included ? 'border-transparent' : 'border-dashed border-muted-foreground')}
                style={{ height: Math.max((valueOf(item) / highest) * BAR_HEIGHT, 3), background: item.included ? 'var(--capital-invested)' : 'transparent' }}
              />
            </span>
            <span className={cn('mt-1 text-[11px] leading-none', item.included ? 'font-medium text-foreground' : 'text-muted-foreground line-through')}>
              {MONTH_NAMES_SHORT[item.month - 1]}
            </span>
            <span className={cn('mt-1 font-mono text-[10.5px] leading-none tabular-nums text-muted-foreground', !item.included && 'line-through')}>
              {wholeEuro.format(valueOf(item))}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
