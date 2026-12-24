import Link from 'next/link';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { describeCashAccounts } from '@/lib/utils/patrimonioNarrative';
import type { CashAccountsSummary } from '@/lib/utils/patrimonioSummary';
import type { TileCollapse } from '@/components/ui/tile';
import { OverviewTile } from './OverviewTile';

interface ContiTileProps {
  /** `summarizeCashAccounts` on the server: the same figures as Patrimonio's «Conti». */
  summary: CashAccountsSummary;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
}

/** «Quanto ho su ogni conto?» (owner, 2026-12-24) — every account, largest first, and their total. */
export function ContiTile({ summary, collapse, asideWhenClosed }: ContiTileProps) {
  const { accounts, total } = summary;
  return (
    <OverviewTile
      eyebrow="Conti"
      aside={`${accounts.length} ${accounts.length === 1 ? 'conto' : 'conti'}`}
      asideWhenClosed={asideWhenClosed}
      reading={describeCashAccounts(summary.shareOfTotal, summary.largest, accounts.length)}
      collapse={collapse}
    >
      <ul className="mt-2 divide-y divide-border" aria-label="Saldo di ogni conto">
        {accounts.map((account) => (
          <li key={account.id} className="flex items-baseline justify-between gap-3 py-2">
            <span className="min-w-0 break-words text-[13px] leading-[1.35] text-foreground">{account.name}</span>
            <span className="shrink-0 font-mono text-[13px] tabular-nums text-foreground">{cachedFormatCurrencyEUR(account.balance)}</span>
          </li>
        ))}
        <li className="flex items-baseline justify-between gap-3 py-2.5">
          <span className="text-[13px] font-semibold text-foreground">Totale</span>
          <span className="shrink-0 font-mono text-[15px] font-bold tabular-nums text-foreground">{cachedFormatCurrencyEUR(total)}</span>
        </li>
      </ul>
      <p className="mt-auto pt-3 text-[11px] text-muted-foreground">
        Dettaglio e modifiche in{' '}
        <Link href="/dashboard/assets" className="text-foreground underline-offset-2 hover:underline">
          Patrimonio
        </Link>
        .
      </p>
    </OverviewTile>
  );
}
