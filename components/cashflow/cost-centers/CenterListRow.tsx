'use client';

import { ChevronRight } from 'lucide-react';
import type { Narrative } from '@/lib/utils/narrative';
import type { CenterListRow as CenterListRowModel } from '@/lib/utils/costCenterSummary';
import type { CostCenter } from '@/types/costCenters';
import { describeCenterChip } from '@/lib/utils/costCenterNarrative';
import { resolveCostCenterColor } from '@/lib/utils/costCenterColors';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { NarrativeText } from '@/components/ui/narrative-text';
import { CenterChip } from '@/components/cashflow/cost-centers/CenterChip';

/** One of the row's two figures: its word above it at 1440, beside it below. A zero is a zero, muted. */
function RowFigure({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <span className="flex items-baseline gap-1.5 desktop:w-[112px] desktop:flex-col desktop:items-end desktop:gap-0.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className={cn('font-mono text-[13px] font-semibold tabular-nums', value > 0 ? (className ?? 'text-foreground') : 'text-muted-foreground')}>
        {cachedFormatCurrencyEUR(value, true)}
      </span>
    </span>
  );
}

/**
 * One center of the list (D-CF51): swatch, name and chip, a caption, then what it cost and what it
 * brought in since it exists. The whole row is the button that opens the detail; no aria-label,
 * because the words and the figures in the row ARE its name.
 */
export function CenterListRow({ row, caption, palette, onOpen }: { row: CenterListRowModel; caption: Narrative; palette: string[]; onOpen: (center: CostCenter) => void }) {
  const { center, total } = row.summary;
  const chip = center.archivedAt ? null : describeCenterChip(row.summary);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(center)}
        data-center-row={center.id}
        className="flex min-h-[44px] w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset desktop:-mx-2 desktop:w-[calc(100%+16px)] desktop:rounded-md desktop:px-2"
      >
        <span className="sr-only">Apri </span>
        <span className="h-2 w-2 shrink-0 self-start rounded-[2px] max-desktop:mt-[6px] desktop:self-center" style={{ background: resolveCostCenterColor(center.color, center.id, palette) }} aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 desktop:flex-row desktop:items-center desktop:gap-3">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-[13px] font-medium text-foreground">{center.name}</span>
              {chip && <CenterChip chip={chip} />}
            </span>
            <NarrativeText segments={caption} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
          </span>
          <span className="flex shrink-0 gap-x-5 desktop:gap-x-3">
            <RowFigure label="Spese" value={total} />
            <RowFigure label="Entrate" value={row.income} className="text-feed-income-figure" />
          </span>
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}
