'use client';

import { UtensilsCrossed } from 'lucide-react';
import { NarrativeSegments } from '@/components/ui/narrative-text';
import { useAccountMovements } from '@/lib/hooks/useExpenses';
import { countMealVouchers, describeVoucherBatches, describeVoucherTotal, needsVoucherCredits } from '@/lib/utils/mealVouchers';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { cn } from '@/lib/utils';
import type { Asset } from '@/types/assets';

interface MealVoucherBadgeProps {
  ownerId: string;
  account: Asset;
  /** With more than one account of vouchers, each says its name. */
  named: boolean;
  className?: string;
}

/** «Quanti buoni pasto ho?» — today's count, whatever period the page shows (owner, 2026-12-24). */
export function MealVoucherBadge({ ownerId, account, named, className }: MealVoucherBadgeProps) {
  const values = account.mealVouchers ?? [];
  const needsRows = needsVoucherCredits(values);
  const { data: rows } = useAccountMovements(ownerId, account.id, { enabled: needsRows });
  // Without the movements the split would be wrong: nothing rather than a false count.
  if (values.length === 0 || (needsRows && !rows)) return null;
  const vouchers = countMealVouchers(account.id, account.quantity, values, rows ?? [], getItalyDateIso(new Date()));
  const batches = describeVoucherBatches(vouchers);
  return (
    <div role="group" aria-label={named ? `Buoni pasto, ${account.name}` : 'Buoni pasto'} className={cn('flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2', className)}>
      <UtensilsCrossed className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-[15px] leading-tight font-semibold text-foreground tabular-nums">{describeVoucherTotal(vouchers.count)}</p>
        {(batches.length > 0 || named) && (
          <p className="mt-0.5 text-[11px] leading-[1.4] text-muted-foreground">
            {named && `${account.name}${batches.length > 0 ? ' · ' : ''}`}
            <NarrativeSegments segments={batches} figureClassName="font-normal" />
          </p>
        )}
      </div>
    </div>
  );
}
