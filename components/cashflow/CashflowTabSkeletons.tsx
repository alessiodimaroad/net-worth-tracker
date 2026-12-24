/**
 * The loading layout of Divisione, whose wait is more than a tile grid, drawn by the Cashflow page as the
 * `lazyComponent` fallback while the tab's chunk is on its way.
 *
 * Divisione draws a control row of its own while its data loads: the period picker, beside the verdict on desktop and
 * under the title below it, in the verdict's `axis` slot since 2026-10-12. A fallback of verdict and cells alone made
 * everything under that row jump when the chunk landed — on a deep link (`?tab=split`) or a click before the preload.
 * The tab keeps its LIVE picker mounted while it reads (a new period is a new read, and the picker that asked for it
 * keeps its place and focus), so this mirrors the row with a placeholder of the picker's size in the same slot —
 * `ExpenseSplitTab`'s `periodRows` and `PeriodPicker`'s `h-11 desktop:h-9`: change one, change this. Centri di Costo
 * waits on a tile grid alone (`lib/constants/cashflowTabSkeletons.ts`). Held by `e2e/lazyTabLanding.ts`.
 *
 * This module imports no tab: a value imported from a lazy module puts it back in the page's
 * initial JavaScript (AGENTS.md § Dynamic Imports and Module Hygiene).
 */
import { Skeleton } from '@/components/ui/skeleton';
import { TileGridSkeleton, VerdictSkeleton } from '@/components/ui/tile-grid-skeleton';
import { SPLIT_SKELETON_CELLS } from '@/lib/constants/cashflowTabSkeletons';

export function SplitTabSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-6 pt-1">
        <VerdictSkeleton className="flex-1" axis={<div className="flex justify-center tablet:justify-start"><Skeleton className="h-11 w-[190px] rounded-md" /></div>} />
        <Skeleton className="hidden h-9 w-[190px] shrink-0 rounded-md desktop:block" />
      </div>
      <TileGridSkeleton verdict={false} cells={SPLIT_SKELETON_CELLS} />
    </div>
  );
}
