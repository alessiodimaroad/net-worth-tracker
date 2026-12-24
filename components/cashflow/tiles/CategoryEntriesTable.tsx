'use client';

/**
 * A category opened from «Spese e budget per categoria» (owner, 2026-12-24, D-CF47): every spending entry of the
 * period with its date and amount, grouped by sub-category, on rows as tight as they stay readable. With `onOpen` an
 * entry opens its editor. The figures are `buildCategoryEntries`'s, the same rows as the cell it was opened from.
 */

import type { Expense } from '@/types/expenses';
import type { CategoryEntries, CategoryEntry } from '@/lib/utils/budgetMosaic';
import { getItalyDate, toDate } from '@/lib/utils/dateHelpers';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';

const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);

function shortDate(row: Expense): string {
  const date = getItalyDate(toDate(row.date));
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function Entry({ entry, groupName, onOpen }: { entry: CategoryEntry; groupName: string; onOpen?: (row: Expense) => void }) {
  const { row } = entry;
  const label = row.notes?.trim() || groupName;
  const tag = entry.excluded ? 'fuori dal budget' : entry.ahead ? 'in calendario' : null;
  const cells = (
    <>
      <span className="w-10 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{shortDate(row)}</span>
      <span className="min-w-0 flex-1 truncate">
        {label}
        {tag && <span className="text-muted-foreground"> · {tag}</span>}
      </span>
      <span className={cn('shrink-0 font-mono tabular-nums', entry.excluded && 'text-muted-foreground')}>{cachedFormatCurrencyEUR(entry.amount)}</span>
    </>
  );
  const rowClass = 'flex w-full items-center gap-2 px-1.5 py-[3px] text-left text-[12px] leading-[18px] [@media(pointer:coarse)]:min-h-11';
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(row)}
          className={cn(rowClass, 'rounded transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
        >
          {cells}
        </button>
      ) : (
        <div className={rowClass}>{cells}</div>
      )}
    </li>
  );
}

export function CategoryEntriesTable({ category, onOpen, className }: { category: CategoryEntries; onOpen?: (row: Expense) => void; className?: string }) {
  return (
    <div
      className={cn('flex flex-col gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      role="region"
      aria-label={`Voci di ${category.name}`}
      tabIndex={0}
      data-category-entries={category.categoryId}
    >
      {category.groups.map((group) => {
        const over = group.budget !== null && group.used - group.budget >= 0.5;
        return (
          <section key={group.id} aria-label={group.name}>
            <div className="flex items-baseline justify-between gap-3 border-b border-border px-1.5 pb-0.5 text-[12.5px] leading-[18px]">
              <h4 className="min-w-0 truncate font-semibold">{group.name}</h4>
              <span className="shrink-0 font-mono font-semibold tabular-nums">
                {euro(group.used)}
                {group.budget !== null && (
                  <span className={cn('font-normal', over ? 'text-destructive' : 'text-muted-foreground')}> di {euro(group.budget)}</span>
                )}
              </span>
            </div>
            {group.entries.length > 0 ? (
              <ul className="pt-0.5">
                {group.entries.map((entry) => (
                  <Entry key={entry.row.id} entry={entry} groupName={group.name} onOpen={onOpen} />
                ))}
              </ul>
            ) : (
              <p className="px-1.5 py-[3px] text-[12px] leading-[18px] text-muted-foreground">Nessuna spesa.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
