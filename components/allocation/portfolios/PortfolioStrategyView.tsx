'use client';

/** One portfolio's Strategia: its target, its rebalance rule, its instruments' lines, and its end. */

import { useRef } from 'react';
import { toast } from 'sonner';
import { RegolaTile } from '@/components/allocation/tiles/RegolaTile';
import { Button } from '@/components/ui/button';
import { Tile, TILE_CELL_CLASS } from '@/components/ui/tile';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useDeletePortfolio, useSavePortfolio } from '@/lib/hooks/usePortfolios';
import { resolveRebalanceRule, type RebalanceRule } from '@/lib/utils/allocationUtils';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { HORIZON_LABELS } from '@/lib/utils/portfolioNarrative';
import { toItalianInput } from '@/lib/utils/portfolioShareInput';
import { accountGoldName, findModel, lineKey, lineLabel, modelDrift, resolveModelLines } from '@/lib/utils/portfolioTargets';
import { cn } from '@/lib/utils';
import type { Asset } from '@/types/assets';
import type { Portfolio } from '@/types/portfolios';

interface PortfolioStrategyViewProps {
  ownerId: string;
  portfolio: Portfolio;
  assets: readonly Asset[];
  onEdit: () => void;
  onClassify: () => void;
  onDeleted: () => void;
  isDemo: boolean;
}

export function PortfolioStrategyView({ ownerId, portfolio, assets, onEdit, onClassify, onDeleted, isDemo }: PortfolioStrategyViewProps) {
  const save = useSavePortfolio(ownerId);
  const remove = useDeletePortfolio(ownerId);
  const model = findModel(portfolio.modelId);
  const modelLines = model ? resolveModelLines(model, accountGoldName(assets)) : null;
  // While a rule is being saved the tile shows the one just picked.
  const rule = save.isPending && save.variables.input.rebalanceRule ? save.variables.input.rebalanceRule : resolveRebalanceRule(portfolio);

  const saveRule = (rebalanceRule: RebalanceRule) => {
    const { name, horizon, modelId, lines, cashTargetPct } = portfolio;
    save.mutate(
      { id: portfolio.id, input: { name, horizon, modelId, lines, cashTargetPct, rebalanceRule } },
      { onError: (error) => toast.error(describeWriteError(error)) }
    );
  };

  const deleteRef = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(deleteRef, () =>
    remove.mutateAsync(portfolio.id).then(
      () => {
        toast.success('Portafoglio eliminato');
        onDeleted();
      },
      (error) => {
        toast.error(describeWriteError(error));
      }
    )
  );

  return (
    <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
      <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-7 desktop:self-start')}>
        <Tile
          eyebrow={`Target · ${portfolio.name}`}
          reading={[{ text: `${portfolio.horizon ? `${HORIZON_LABELS[portfolio.horizon]}. ` : ''}${model ? `Parte da ${model.name}.` : 'Target scritto da te.'}` }]}
        >
          <ul className="mt-2 divide-y divide-border">
            {portfolio.lines.map((line) => {
              const drift = modelLines ? modelDrift(line, modelLines) : 0;
              return (
                <li key={lineKey(line)} className="flex items-baseline justify-between gap-3 py-2.5 text-[13px]">
                  <span className="min-w-0 break-words">{lineLabel(line)}</span>
                  <span className="shrink-0 text-right font-mono tabular-nums">
                    {drift !== 0 && (
                      <span className="mr-2 text-[11px] text-muted-foreground">
                        {drift > 0 ? '+' : '−'}
                        {toItalianInput(Math.abs(drift), 2)} dal modello
                      </span>
                    )}
                    {formatPercentageIt(line.percent, Number.isInteger(line.percent) ? 0 : 2)}
                  </span>
                </li>
              );
            })}
            <li className="flex items-baseline justify-between gap-3 py-2.5 text-[13px] text-muted-foreground">
              <span>Liquidità</span>
              <span className="font-mono tabular-nums">{portfolio.cashTargetPct !== undefined ? formatPercentageIt(portfolio.cashTargetPct, 1) : 'senza target'}</span>
            </li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" className="h-11 desktop:h-8" onClick={onEdit}>
              Modifica
            </Button>
            <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={onClassify}>
              Classifica gli strumenti
            </Button>
          </div>
        </Tile>
      </div>
      <div className="flex flex-col gap-3 desktop:col-span-5">
        <RegolaTile rule={rule} onChange={saveRule} isDefault={!portfolio.rebalanceRule} disabled={isDemo} />
        <Tile eyebrow="Elimina il portafoglio" reading={[{ text: 'Le sue quote tornano fuori dai portafogli. Strumenti e operazioni non si toccano.' }]}>
          <div className="mt-3">
            <Button ref={deleteRef} size="sm" variant={armed ? 'destructive' : 'outline'} className="h-11 desktop:h-8" onClick={onClick} onBlur={onBlur} aria-pressed={armed} disabled={isDemo || remove.isPending}>
              {armed ? `Premi di nuovo: elimina ${portfolio.name}` : 'Elimina'}
            </Button>
          </div>
        </Tile>
      </div>
    </div>
  );
}
