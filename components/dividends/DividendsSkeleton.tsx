/** Dividendi while its data loads: the phone's axis row (the period pill and the «+») over the page's own grid. */
import { Skeleton } from '@/components/ui/skeleton';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import type { TileSkeletonCell } from '@/lib/utils/tileGridSkeleton';

const DIVIDENDS_SKELETON_CELLS: TileSkeletonCell[] = [
  { span: 5, rows: 2, lines: 8 },
  { span: 3, lines: 5 },
  { span: 4, lines: 5 },
  { span: 4, lines: 6 },
  { span: 3, lines: 4 },
  { span: 12, lines: 6 },
];

export function DividendsSkeleton() {
  return (
    <TileGridSkeleton
      cells={DIVIDENDS_SKELETON_CELLS}
      className="pt-1"
      axis={
        <div className="flex items-center gap-2">
          <Skeleton className="h-11 min-w-0 flex-1 rounded-lg" />
          <Skeleton className="h-11 w-11 shrink-0 rounded-md" />
        </div>
      }
    />
  );
}
