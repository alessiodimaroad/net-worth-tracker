'use client';

import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { describeProvisionRow, describeProvisionsReading, provisionName } from '@/lib/utils/provisionNarrative';
import { totalSetAside, type ProvisionSummary } from '@/lib/utils/provisions';
import { cn } from '@/lib/utils';

interface AccantonamentiTileProps {
  /** The accantonamenti with something left (the caller mounts the tile only when there are any). */
  items: readonly ProvisionSummary[];
  onOpen: (accrualId: string) => void;
  collapse?: TileCollapse;
}

/**
 * «Accantonamenti» in Cashflow › Tracciamento (doc/guide/accantonamenti.md, D-CF43): what is already in the
 * spending and still on the accounts, one row per expense expected. A row opens its uses and its actions. It
 * follows no period: an accantonamento is open until its expense arrives.
 */
export function AccantonamentiTile({ items, onOpen, collapse }: Readonly<AccantonamentiTileProps>) {
  const total = totalSetAside(items);
  return (
    <Tile
      eyebrow="Accantonamenti"
      aside={<span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(total)}</span>}
      asideWhenClosed={cachedFormatCurrencyEUR(total, true)}
      collapse={collapse}
      reading={[{ text: describeProvisionsReading(items, total) }]}
    >
      <ul className="mt-3 divide-y divide-border/60" data-provisions="">
        {items.map((item) => (
          <li key={item.row.id} data-row="">
            <button
              type="button"
              onClick={() => onOpen(item.row.id)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-4 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-foreground">{provisionName(item.row)}</span>
                <span className={cn('block text-xs', item.overdue ? 'text-warning-foreground' : 'text-muted-foreground')}>{describeProvisionRow(item)}</span>
              </span>
              <span className="shrink-0 font-mono text-[15px] font-medium tabular-nums text-foreground">{cachedFormatCurrencyEUR(item.left)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Tile>
  );
}
