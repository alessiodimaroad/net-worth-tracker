'use client';

import { SegmentedPill } from '@/components/ui/segmented-pill';
import type { CashView } from '@/types/portfolios';

const OPTIONS: ReadonlyArray<{ value: CashView; label: string }> = [
  { value: 'separate', label: 'Liquidità separata' },
  { value: 'included', label: 'Liquidità inclusa' },
];

/** Whether the percentages count the liquidity. The choice is saved on the account and comes back at the next opening. */
export function CashViewPill({ value, onChange }: { value: CashView; onChange: (value: CashView) => void }) {
  return (
    <SegmentedPill size="sm" semantics="radio" layoutId="portfolio-cash-view" ariaLabel="Liquidità nelle percentuali" options={OPTIONS} value={value} onChange={onChange} />
  );
}
