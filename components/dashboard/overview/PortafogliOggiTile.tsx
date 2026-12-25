'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { cachedFormatCurrencyEUR, formatSignedEuro, formatSignedPercentIt, isPrintedZero } from '@/lib/utils/formatters';
import { signTextClass } from '@/lib/utils/metricColors';
import type { PortfolioPulse, PortfolioPulseRow } from '@/lib/utils/portfolioPulse';
import { describePortfolioPulse, describePulseRow } from '@/lib/utils/portfolioPulseNarrative';
import type { TileCollapse } from '@/components/ui/tile';
import { OverviewTile } from './OverviewTile';

const PORTAFOGLI_ASIDE = 'valore e guadagno';

interface PortafogliOggiTileProps {
  pulse: PortfolioPulse;
  /** Whether Allocazione is in the viewer's menu: without it the rows open nothing (The Door-Not-Room Rule). */
  linked: boolean;
  /** One portfolio per line at every width: where the tile is half a row (Patrimonio, beside Costi). */
  oneColumn?: boolean;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
}

const ROW_CLASS = '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-md px-2 py-2.5';

function RowBody({ row }: { row: PortfolioPulseRow }) {
  const isOutside = row.status === null;
  const caption = describePulseRow(row);
  const gain = row.gain === null ? null : formatSignedEuro(row.gain);
  return (
    <>
      <span className="min-w-0">
        <span className={cn('line-clamp-2 break-words text-[13px] leading-[1.35]', isOutside ? 'text-muted-foreground' : 'text-foreground')}>{row.name}</span>
        {caption && <span className="block text-[11px] leading-[1.4] text-muted-foreground">{caption}</span>}
      </span>
      <span className="shrink-0 text-right font-mono tabular-nums">
        <span className="block text-[15px] font-semibold text-foreground">{cachedFormatCurrencyEUR(row.value, true)}</span>
        {gain === null && !isOutside && <span className="block font-sans text-[11px] text-muted-foreground">guadagno non misurabile</span>}
        {gain !== null && (
          <span className={cn('block text-[12px]', isPrintedZero(gain) ? 'text-muted-foreground' : signTextClass(row.gain!))}>
            {gain}
            {row.returnPct !== null && ` · ${formatSignedPercentIt(row.returnPct)}`}
          </span>
        )}
      </span>
    </>
  );
}

/** «Quanto sta guadagnando ogni portafoglio?» (owner, 2026-12-23) — a row each: value today, gain, its own target. */
export function PortafogliOggiTile({ pulse, linked, oneColumn = false, collapse }: PortafogliOggiTileProps) {
  return (
    <OverviewTile eyebrow="Portafogli" aside={PORTAFOGLI_ASIDE} reading={describePortfolioPulse(pulse)} collapse={collapse}>
      <ul className={cn('mt-1.5 divide-y divide-border', !oneColumn && 'desktop:grid desktop:grid-cols-2 desktop:gap-x-10 desktop:divide-y-0')} aria-label="Valore e guadagno di ogni portafoglio">
        {pulse.rows.map((row) => (
          <li key={row.id} className="min-w-0">
            {linked && row.status !== null ? (
              <Link
                href={`/dashboard/allocation?portafoglio=${encodeURIComponent(row.id)}`}
                className={cn(ROW_CLASS, 'transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
              >
                <RowBody row={row} />
              </Link>
            ) : (
              <div className={ROW_CLASS}>
                <RowBody row={row} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-auto pt-3 text-[11px] leading-[1.5] text-muted-foreground">
        Il valore comprende la liquidità assegnata, il guadagno solo gli strumenti. Prezzi di oggi, dividendi lordi e commissioni compresi.
      </p>
    </OverviewTile>
  );
}
