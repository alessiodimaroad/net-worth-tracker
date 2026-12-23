'use client';

/**
 * PortfolioShareField — how something is divided among the portfolios (doc/portafogli/README.md
 * § Assegnare): an operation, many at once, an account. Quick buttons, one free field per portfolio in
 * percent or in units, what stays outside said under them, and last «Assegna a un nuovo portafoglio».
 *
 * It only draws: the owner of the state is the dialog around it, so a new portfolio created halfway
 * loses nothing of what was typed. The creation form is opened by the dialog too, OUTSIDE its own
 * `<form>`: a submit bubbles through the React tree, and would register the operation.
 */

import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { SEED_OFF_CLASS } from '@/components/ui/seed-button';
import { TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { convertValues, resolveShares, toItalianInput, type ShareMode, type ShareValues } from '@/lib/utils/portfolioShareInput';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { formatPercentageIt } from '@/lib/utils/formatters';
import type { Portfolio } from '@/types/portfolios';

interface PortfolioShareFieldProps {
  portfolios: readonly Pick<Portfolio, 'id' | 'name'>[];
  mode: ShareMode;
  values: ShareValues;
  onChange: (mode: ShareMode, values: ShareValues) => void;
  /** What is being divided; absent = percent only (many operations at once, a property). */
  quantity?: number;
  /** The second option of the pill, and the unit read after each field. */
  unitLabel?: 'Quote' | 'Euro';
  /** Units each portfolio holds, on a sale. */
  held?: Record<string, number>;
  /** One line under the title: what happens when nothing is typed. */
  hint: string;
  onCreate?: () => void;
  disabled?: boolean;
}

const formatUnits = (value: number): string => value.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 4 });

export function PortfolioShareField({ portfolios, mode, values, onChange, quantity, unitLabel = 'Quote', held, hint, onCreate, disabled = false }: PortfolioShareFieldProps) {
  const id = useId();
  const size = quantity && quantity > 0 ? quantity : 0;
  const { assignedPct, problem } = resolveShares(mode, values, size);
  const everything = mode === 'percent' ? '100' : toItalianInput(size, 8);
  const canFill = mode === 'percent' || size > 0;

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-xl border border-border p-3.5" data-portfolio-shares="">
      <legend className="sr-only">Portafogli</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={TILE_SUB_EYEBROW_CLASS}>Portafogli</p>
        {quantity !== undefined && (
          <SegmentedPill<ShareMode>
            size="sm"
            semantics="radio"
            layoutId="portfolio-share-mode"
            ariaLabel="Come scrivere la divisione"
            options={[
              { value: 'percent', label: 'Percentuale' },
              { value: 'units', label: unitLabel },
            ]}
            value={mode}
            onChange={(next) => next !== mode && onChange(next, convertValues(mode, values, size))}
            disabled={disabled}
          />
        )}
      </div>
      <p className="text-xs leading-[1.45] text-muted-foreground">{hint}</p>

      <div className="flex flex-wrap gap-1.5">
        {portfolios.map((portfolio) => (
          <Button
            key={portfolio.id}
            type="button"
            variant="outline"
            size="sm"
            className={`h-11 max-w-full text-[12px] desktop:h-8 ${SEED_OFF_CLASS}`}
            disabled={!canFill}
            onClick={() => onChange(mode, { [portfolio.id]: everything })}
          >
            <span className="truncate">Tutto a {portfolio.name}</span>
          </Button>
        ))}
        {portfolios.length === 2 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={`h-11 text-[12px] desktop:h-8 ${SEED_OFF_CLASS}`}
            disabled={!canFill}
            onClick={() => onChange(mode, Object.fromEntries(portfolios.map((portfolio) => [portfolio.id, mode === 'percent' ? '50' : toItalianInput(size / 2, 8)])))}
          >
            A metà
          </Button>
        )}
      </div>

      <ul className="space-y-2">
        {portfolios.map((portfolio) => (
          <li key={portfolio.id} className="flex items-center justify-between gap-3">
            <label htmlFor={`${id}-${portfolio.id}`} className="min-w-0 text-[13px]">
              <span className="block truncate">{portfolio.name}</span>
              {held && <span className="block text-[11px] text-muted-foreground">ne ha {formatUnits(held[portfolio.id] ?? 0)}</span>}
            </label>
            <span className="flex shrink-0 items-center gap-1.5">
              <Input
                id={`${id}-${portfolio.id}`}
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={values[portfolio.id] ?? ''}
                onChange={(event) => onChange(mode, { ...values, [portfolio.id]: event.target.value })}
                className="h-11 w-24 text-right font-mono tabular-nums desktop:h-8"
              />
              <span className="w-9 text-[11px] text-muted-foreground">{mode === 'percent' ? '%' : unitLabel === 'Euro' ? '€' : 'quote'}</span>
            </span>
          </li>
        ))}
      </ul>

      <p role="status" aria-live="polite" className={`text-xs ${problem ? 'text-destructive' : 'text-muted-foreground'}`}>
        {problem ?? (assignedPct > 0 && assignedPct < 99.99 ? `${OUTSIDE_LABEL}: ${formatPercentageIt(100 - assignedPct, 1)}` : assignedPct > 0 ? 'Assegnato per intero.' : '')}
      </p>

      {onCreate && (
        <button type="button" className={`${TILE_FOOTER_ACTION_CLASS} text-[13px] font-medium`} onClick={onCreate}>
          Assegna a un nuovo portafoglio
        </button>
      )}
    </fieldset>
  );
}
