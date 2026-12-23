'use client';

import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { signTextClass } from '@/lib/utils/metricColors';
import { signedPercent } from '@/lib/utils/performanceNarrative';
import { describePortfolioReturns, describeReturnCoverage, type NamedPortfolioReturn } from '@/lib/utils/portfolioReturnsNarrative';
import type { PortfolioReturnMonth } from '@/lib/utils/portfolioReturns';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';
import { cn } from '@/lib/utils';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { TileMethodNote } from '@/components/ui/tile-method-note';

interface PortafogliTileProps {
  /** The row of the phone composition (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  aside: string;
  rows: NamedPortfolioReturn[];
  /** The page's period: a row that starts later says from when. */
  periodStart: PortfolioReturnMonth;
}

const ROW_CLASS = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 @[420px]:grid-cols-[minmax(0,1fr)_96px_96px]';
const LINE_WIDTH = 96;
const LINE_HEIGHT = 24;

/** The euro as printed: under half a euro there is no sign and no colour. */
function printedEuro(value: number): { text: string; value: number } {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return { text: `${sign}${cachedFormatCurrencyEUR(Math.abs(rounded), true)}`, value: rounded };
}

/** Every line on the SAME scale and the same months, so a flat one next to a steep one means what it looks like. */
function linePoints(row: NamedPortfolioReturn, scale: { first: number; last: number; low: number; high: number }): string {
  const width = Math.max(1, scale.last - scale.first);
  const height = Math.max(1, scale.high - scale.low);
  return row.series
    .map((point) => {
      const x = ((point.year * 12 + point.month - scale.first) / width) * (LINE_WIDTH - 2) + 1;
      const y = LINE_HEIGHT - 2 - ((point.index - scale.low) / height) * (LINE_HEIGHT - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * «Come sta andando ogni portafoglio?» — the return and the gain of each separate portfolio over the
 * page's period (doc/portafogli/README.md § Fase 5). Shown only with portfolios.
 */
export function PortafogliTile({ collapse, asideWhenClosed, aside, rows, periodStart }: PortafogliTileProps) {
  const points = rows.flatMap((row) => row.series);
  const months = points.map((point) => point.year * 12 + point.month);
  const scale = {
    first: Math.min(...months),
    last: Math.max(...months),
    low: Math.min(100, ...points.map((point) => point.index)),
    high: Math.max(100, ...points.map((point) => point.index)),
  };

  return (
    <Tile eyebrow="Portafogli" aside={aside} collapse={collapse} asideWhenClosed={asideWhenClosed} reading={describePortfolioReturns(rows)}>
      {rows.length > 0 && (
        <ul className="@container mt-3 flex flex-col divide-y divide-border" aria-label="Rendimento di ogni portafoglio nel periodo">
          {rows.map((row) => {
            const isOutside = row.portfolioId === OUTSIDE;
            const coverage = describeReturnCoverage(row, periodStart);
            const gain = printedEuro(row.gain);
            const printedReturn = row.returnPct === null ? null : Math.round(row.returnPct * 10) / 10;
            return (
              <li key={row.portfolioId} className={ROW_CLASS}>
                <span className="min-w-0">
                  <span className={cn('line-clamp-2 break-words text-[13px] leading-[1.35]', isOutside ? 'text-muted-foreground' : 'text-foreground')}>{row.name}</span>
                  {coverage && <span className="block text-[11px] leading-[1.4] text-muted-foreground">{coverage}</span>}
                </span>
                <span className="hidden @[420px]:block" aria-hidden="true">
                  {row.series.length > 1 && (
                    <svg width={LINE_WIDTH} height={LINE_HEIGHT} viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`} className={isOutside ? 'text-muted-foreground' : 'text-foreground'}>
                      <polyline points={linePoints(row, scale)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                    </svg>
                  )}
                </span>
                <span className="text-right font-mono tabular-nums">
                  {printedReturn === null ? (
                    <span className="block text-[11px] text-muted-foreground">non misurabile</span>
                  ) : (
                    <span className={cn('block text-[15px] font-semibold', printedReturn === 0 ? 'text-foreground' : signTextClass(printedReturn))}>{signedPercent(printedReturn)}</span>
                  )}
                  <span className="block text-[11px] text-muted-foreground">{gain.text}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <TileMethodNote subject="Portafogli" summary="Rendimento e guadagno degli strumenti, senza la liquidità.">
        <span className="block">Le quantità vengono dalle operazioni, i prezzi dalle rilevazioni di fine mese. Acquisti e vendite non contano come rendimento; dividendi lordi e commissioni sì.</span>
        <span className="block">Conti e beni senza operazioni restano fuori: non si sa quale parte fosse di un portafoglio nei mesi passati.</span>
        <span className="block">Se assegni a un portafoglio un&apos;operazione vecchia, cambia anche il suo passato. Una posizione aperta prima del registro entra al prezzo del suo primo mese.</span>
        <span className="block">Non è annualizzato. La misura della pagina è un&apos;altra: comprende anche la liquidità, se è nella base.</span>
      </TileMethodNote>
    </Tile>
  );
}
