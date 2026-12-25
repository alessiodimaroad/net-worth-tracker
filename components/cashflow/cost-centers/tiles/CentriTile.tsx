'use client';

import type { CostCentersList } from '@/lib/utils/costCenterSummary';
import type { CostCenter } from '@/types/costCenters';
import { describeCenterRow, describeCentriAside } from '@/lib/utils/costCenterNarrative';
import { Tile } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { CenterListRow } from '@/components/cashflow/cost-centers/CenterListRow';

interface CentriTileProps {
  list: CostCentersList;
  palette: string[];
  now: Date;
  onOpen: (center: CostCenter) => void;
}

/** The page: every active center, the most expensive first, each a row that opens its detail. */
export function CentriTile({ list, palette, now, onOpen }: CentriTileProps) {
  return (
    <Tile eyebrow="Centri" aside={<NarrativeText segments={describeCentriAside(list)} figureClassName="font-medium" />}>
      {list.active.length > 0 ? (
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {list.active.map((row) => (
            <CenterListRow key={row.summary.center.id} row={row} caption={describeCenterRow(row, now)} palette={palette} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[13px] text-muted-foreground">Nessun centro attivo: ripristinane uno archiviato o creane uno nuovo.</p>
      )}
    </Tile>
  );
}
