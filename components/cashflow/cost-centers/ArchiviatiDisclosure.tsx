'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CenterListRow as CenterListRowModel } from '@/lib/utils/costCenterSummary';
import type { CostCenter } from '@/types/costCenters';
import { describeArchivedRow } from '@/lib/utils/costCenterNarrative';
import { cn } from '@/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tile, TILE_EYEBROW_CLASS } from '@/components/ui/tile';
import { CenterListRow } from '@/components/cashflow/cost-centers/CenterListRow';

interface ArchiviatiDisclosureProps {
  rows: CenterListRowModel[];
  palette: string[];
  onOpen: (center: CostCenter) => void;
}

/**
 * The archived centers, under the list behind a disclosure — closed projects, out of the way but
 * one tap from being restored. A row opens the detail, where the center can be brought back.
 */
export function ArchiviatiDisclosure({ rows, palette, onOpen }: ArchiviatiDisclosureProps) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex min-h-[44px] w-full items-center justify-between gap-3 border-t border-border/40 py-3 text-left" aria-label={`Centri archiviati, ${rows.length}`}>
        <span className="flex items-baseline gap-x-3">
          <span className={TILE_EYEBROW_CLASS}>Archiviati</span>
          <span className="font-mono text-[13px] tabular-nums text-muted-foreground">{rows.length}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1">
        <Tile eyebrow="Centri archiviati">
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <CenterListRow key={row.summary.center.id} row={row} caption={describeArchivedRow(row)} palette={palette} onOpen={onOpen} />
            ))}
          </ul>
          <p className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">Apri un centro archiviato per ripristinarlo.</p>
        </Tile>
      </CollapsibleContent>
    </Collapsible>
  );
}
