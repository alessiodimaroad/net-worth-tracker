'use client';

/** The «Centro di Costo» field of a form: Nuova voce and a movement of a salvadanaio share it. */

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { resolveCostCenterColor } from '@/lib/utils/costCenterColors';
import type { CostCenter } from '@/types/costCenters';

export const NO_COST_CENTER = '__none__';

interface CostCenterSelectProps {
  id: string;
  centers: readonly CostCenter[];
  value: string;
  onChange: (id: string) => void;
}

export function CostCenterSelect({ id, centers, value, onChange }: Readonly<CostCenterSelectProps>) {
  const chartColors = useChartColors();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="Nessun centro di costo" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_COST_CENTER}>Nessun centro di costo</SelectItem>
        {centers.map((center) => (
          <SelectItem key={center.id} value={center.id}>
            <span className="flex items-center gap-2">
              {/* The stored colour is a SLOT («chart-1»), not a CSS colour: painted as it
                  is, the dot was invisible. Same resolver, same swatch as the Centri tile. */}
              <span className="inline-block h-2 w-2 shrink-0 rounded-[2px]" style={{ background: resolveCostCenterColor(center.color, center.id, chartColors) }} aria-hidden="true" />
              {center.name}
              {center.archivedAt && <span className="text-muted-foreground">· archiviato</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
