'use client';

/**
 * «Quali portafogli contano per il FIRE?» (doc/portafogli/README.md § Fase 4): the ONE choice every tab reads, part of the
 * plan's draft and saved with it. The account without portfolios has no such tile.
 */
import { useMemo } from 'react';
import type { Asset } from '@/types/assets';
import type { PortfoliosDocument } from '@/types/portfolios';
import { Checkbox } from '@/components/ui/checkbox';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Tile } from '@/components/ui/tile';
import { useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
import { calculateAssetValue } from '@/lib/services/assetService';
import { FIRE_PLAN_AFFECTS, FIRE_PLAN_FIELD_IDS, describePlanPortfolios } from '@/lib/utils/firePlan';
import { listFireParts, resolveFireSelection, splitForFire } from '@/lib/utils/firePortfolios';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';

const MODES = [
  { value: 'all', label: 'Tutto il patrimonio' },
  { value: 'chosen', label: 'Scegli i portafogli' },
] as const;

interface FirePortfoliosTileProps {
  ownerId: string;
  document: PortfoliosDocument;
  assets: Asset[];
  value: string[] | null;
  problem?: string;
  onChange: (value: string[] | null) => void;
}

export function FirePortfoliosTile({ ownerId, document, assets, value, problem, onChange }: FirePortfoliosTileProps) {
  const ledger = useAssetTransactions(ownerId);
  const transactions = ledger.data;
  // An emptied list is a draft still being written; a list of portfolios that are all gone is no choice.
  const selection = value?.length === 0 ? value : resolveFireSelection(value, document.portfolios);
  const parts = useMemo(
    () => listFireParts({ selection, document, split: splitForFire({ document, transactions: transactions ?? [], assets }), assets, valueOf: calculateAssetValue }),
    [selection, document, transactions, assets],
  );
  const known = ledger.isSuccess;
  const toggle = (id: string) => {
    const current = selection ?? [];
    onChange(current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
  };

  return (
    <Tile
      eyebrow="Portafogli"
      aside="salvati nel profilo"
      reading={describePlanPortfolios(selection === null ? null : parts, known)}
      ariaLabel="Il mio piano: portafogli"
    >
      <div id={FIRE_PLAN_FIELD_IDS.portafogli} tabIndex={-1} className="mt-3.5 flex flex-col gap-3 outline-none">
        <p className="text-[13px]">Quali portafogli contano per il FIRE?</p>
        <SegmentedPill
          options={MODES}
          value={selection === null ? 'all' : 'chosen'}
          onChange={(mode) => onChange(mode === 'all' ? null : [...document.portfolios.map((portfolio) => portfolio.id), OUTSIDE])}
          layoutId="fire-portfolios-mode"
          ariaLabel="Quali portafogli contano per il FIRE"
          semantics="radio"
          size="sm"
          className="self-start"
        />
        {selection !== null && (
          <ul className="max-w-[560px] divide-y divide-border rounded-xl border border-border px-3" aria-label="Portafogli che contano per il FIRE">
            {parts.map((part) => (
              <li key={part.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                  <Checkbox checked={part.selected} onCheckedChange={() => toggle(part.id)} aria-describedby="fire-portfolios-help" />
                  <span className="min-w-0 flex-1 truncate text-[13px]">{part.name}</span>
                  {known && <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(part.value, true)}</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
        <p id="fire-portfolios-help" className={problem ? 'text-[11px] leading-[1.4] text-destructive' : 'max-w-[72ch] text-[11px] leading-[1.4] text-muted-foreground'}>
          {problem ??
            `Capitale e rendimento seguono la scelta. Il fondo pensione segue il suo interruttore, in Pensioni; un piano per un'altra persona non conta mai. ${FIRE_PLAN_AFFECTS.portfolios}.`}
        </p>
        {ledger.isError && <p className="text-[11px] leading-[1.4] text-destructive">Non riesco a leggere le operazioni: i valori dei portafogli mancano.</p>}
      </div>
    </Tile>
  );
}
