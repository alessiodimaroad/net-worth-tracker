'use client';

import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { describeJarRow, JARS_READING, totalInJars, type JarSummary } from '@/lib/utils/savingsJars';

interface SalvadanaiTileProps {
  /** The caller mounts the tile only when there are any. */
  items: readonly JarSummary[];
  onOpen: (jarId: string) => void;
  collapse?: TileCollapse;
}

/** «Salvadanai» in Cashflow › Tracciamento (doc/guide/salvadanai.md): money in sight and never counted. It follows no period. */
export function SalvadanaiTile({ items, onOpen, collapse }: Readonly<SalvadanaiTileProps>) {
  const total = totalInJars(items);
  return (
    <Tile
      eyebrow="Salvadanai"
      aside={<span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(total)}</span>}
      asideWhenClosed={cachedFormatCurrencyEUR(total, true)}
      collapse={collapse}
      reading={[{ text: JARS_READING }]}
    >
      <ul className="mt-3 divide-y divide-border/60" data-savings-jars="">
        {items.map((item) => (
          <li key={item.jar.id}>
            <button
              type="button"
              onClick={() => onOpen(item.jar.id)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-4 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-foreground">{item.jar.name}</span>
                <span className="block text-xs text-muted-foreground">{describeJarRow(item)}</span>
              </span>
              <span className="shrink-0 font-mono text-[15px] font-medium tabular-nums text-jar-figure">{cachedFormatCurrencyEUR(item.balance)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Tile>
  );
}
