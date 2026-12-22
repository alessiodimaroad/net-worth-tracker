'use client';

import { useState } from 'react';
import { useProvisions } from '@/lib/hooks/useProvisions';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { totalSetAside } from '@/lib/utils/provisions';

/**
 * «di cui 400 € accantonati» under the total of Conti (doc/guide/accantonamenti.md, D-CF43): money still on the
 * accounts and already in the spending. Nothing without an open accantonamento. A chunk of its own: the
 * Patrimonio's first load does not pay for it.
 */
export function SetAsideLine({ ownerId }: Readonly<{ ownerId: string | undefined }>) {
  const [now] = useState(() => new Date());
  const { items } = useProvisions(ownerId, now);
  const total = totalSetAside(items);
  if (total === 0) return null;
  return (
    <p className="text-[11px] text-muted-foreground" data-set-aside="">
      di cui <span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(total)}</span> accantonati
    </p>
  );
}
