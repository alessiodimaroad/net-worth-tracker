'use client';

/**
 * PortfoliosPanel — Allocazione's Bilanciamento and Strategia once the account has separate
 * portfolios (doc/guide/portafogli.md): the scope (Tutto · each portfolio), the view under it, and the
 * four dialogs. A chunk of its own; an account with no portfolio never loads it.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ErrorNotice } from '@/components/ui/error-notice';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { calculateAssetValue } from '@/lib/services/assetService';
import { useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useSaveCashView } from '@/lib/hooks/usePortfolios';
import { summarizePortfolios } from '@/lib/utils/portfolioBalance';
import { buildPortfolioSplit } from '@/lib/utils/portfolioSlices';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { CashView, PortfoliosDocument } from '@/types/portfolios';
import { AllPortfoliosView } from './AllPortfoliosView';
import { AssignDialog } from './AssignDialog';
import { ClassifyAssetsDialog } from './ClassifyAssetsDialog';
import { PortfolioBalanceView } from './PortfolioBalanceView';
import { PortfolioEditorDialog } from './PortfolioEditorDialog';
import { PortfolioStrategyView } from './PortfolioStrategyView';

const ALL = 'all';
const NO_TRADES: AssetTransaction[] = [];
/** Above three portfolios, or with long names, the scope is a menu: a pill would not fit a phone. */
const MAX_PILL_PORTFOLIOS = 3;
const MAX_PILL_CHARACTERS = 38;
const SKELETON_CELLS = [{ span: 7, lines: 9 }, { span: 5, lines: 7 }] as const;

type OpenDialog = { kind: 'create' } | { kind: 'edit' } | { kind: 'assign'; portfolioId?: string } | { kind: 'classify' } | null;

export interface PortfoliosPanelProps {
  ownerId: string;
  tab: 'bilanciamento' | 'strategia';
  document: PortfoliosDocument;
  assets: Asset[];
  /** The one open; null = «Tutto». */
  scope: string | null;
  onScopeChange: (portfolioId: string | null) => void;
  /** One created or moved outside the wealth: it has a page of its own. */
  onOpenExternal: (portfolioId: string) => void;
  /** The account's one target, for «Copia il target di oggi». */
  currentTargets: AssetAllocationTarget | null;
  /** Under «Tutto» in Strategia: the one target the FIRE and the plan still read. */
  sharedStrategy?: ReactNode;
}

export function PortfoliosPanel({ ownerId, tab, document, assets, scope, onScopeChange, onOpenExternal, currentTargets, sharedStrategy }: PortfoliosPanelProps) {
  const isDemo = useDemoMode();
  const { portfolios, assignments } = document;
  const tradesQuery = useAssetTransactions(ownerId);
  const saveCashView = useSaveCashView(ownerId);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const transactions = tradesQuery.data ?? NO_TRADES;

  const split = useMemo(
    () => buildPortfolioSplit({ assets, transactions, assignments, portfolioIds: portfolios.map((portfolio) => portfolio.id) }),
    [assets, transactions, assignments, portfolios]
  );
  const summary = useMemo(() => summarizePortfolios(portfolios, assets, split, calculateAssetValue), [portfolios, assets, split]);
  const current = summary.rows.find((row) => row.portfolio.id === scope) ?? null;
  const close = () => setDialog(null);

  // The demo reads this account without writing: there the switch would only fail.
  const changeCashView = (portfolioId: string | null) => (cashView: CashView) => {
    if (isDemo) {
      toast.info('In modalità demo la scelta non si salva.');
      return;
    }
    saveCashView.mutate({ portfolioId, cashView }, { onError: () => toast.error('La scelta sulla liquidità non è stata salvata. Riprova.') });
  };

  const options = [{ value: ALL, label: 'Tutto' }, ...portfolios.map((portfolio) => ({ value: portfolio.id, label: portfolio.name }))];
  const asMenu = portfolios.length > MAX_PILL_PORTFOLIOS || options.reduce((sum, option) => sum + option.label.length, 0) > MAX_PILL_CHARACTERS;
  const value = current?.portfolio.id ?? ALL;
  const pick = (next: string) => onScopeChange(next === ALL ? null : next);

  const scopeRow = (
    <div className="flex flex-wrap items-center gap-2">
      {asMenu ? (
        <Select value={value} onValueChange={pick}>
          <SelectTrigger aria-label="Portafoglio" className="w-[240px] max-w-full max-desktop:h-11">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <SegmentedPill semantics="radio" layoutId="portfolio-scope" ariaLabel="Portafoglio" options={options} value={value} onChange={pick} />
      )}
      <Button variant="ghost" size="sm" className="h-11 desktop:h-8" onClick={() => setDialog({ kind: 'create' })} disabled={isDemo}>
        <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
        Nuovo portafoglio
      </Button>
    </div>
  );

  const body = () => {
    if (tradesQuery.isError) {
      return (
        <ErrorNotice
          onRetry={() => void tradesQuery.refetch()}
          notice={describeReadFailure({
            consequence: 'Le operazioni non sono state lette: senza di esse le quote dei portafogli non sono calcolabili.',
            untouched: 'I portafogli registrati non sono stati toccati.',
            canRetry: true,
          })}
        />
      );
    }
    if (tradesQuery.isPending) return <TileGridSkeleton cells={[...SKELETON_CELLS]} />;
    if (tab === 'strategia') {
      return current ? (
        <PortfolioStrategyView
          key={current.portfolio.id}
          ownerId={ownerId}
          portfolio={current.portfolio}
          assets={assets}
          onEdit={() => setDialog({ kind: 'edit' })}
          onClassify={() => setDialog({ kind: 'classify' })}
          onDeleted={() => onScopeChange(null)}
          isDemo={isDemo}
        />
      ) : (
        <>
          <p className="max-w-[720px] text-[13px] leading-[1.5] text-foreground">
            Scegli un portafoglio per cambiarne target e regola. Il target qui sotto è quello di prima: oggi lo leggono ancora un piano di accumulo non diviso e il FIRE, finché non scegli lì quali portafogli contano.
          </p>
          {sharedStrategy}
        </>
      );
    }
    return current ? (
      <PortfolioBalanceView
        key={current.portfolio.id}
        row={current}
        onCashViewChange={changeCashView(current.portfolio.id)}
        onAssign={() => setDialog({ kind: 'assign', portfolioId: current.portfolio.id })}
        onClassify={() => setDialog({ kind: 'classify' })}
        onEdit={() => setDialog({ kind: 'edit' })}
        isDemo={isDemo}
      />
    ) : (
      <AllPortfoliosView
        assets={assets}
        summary={summary}
        unassignedCount={split.unassignedTrades.length}
        oversoldNames={split.oversoldAssetIds.map((id) => assets.find((asset) => asset.id === id)?.name ?? id)}
        cashView={document.totalCashView ?? 'separate'}
        onCashViewChange={changeCashView(null)}
        onOpen={onScopeChange}
        onAssign={() => setDialog({ kind: 'assign' })}
      />
    );
  };

  return (
    <div className="mt-4 flex flex-col gap-3">
      {scopeRow}
      {body()}

      {(dialog?.kind === 'create' || (dialog?.kind === 'edit' && current)) && (
        <PortfolioEditorDialog
          onClose={close}
          ownerId={ownerId}
          portfolio={dialog.kind === 'edit' ? current?.portfolio : undefined}
          portfolios={portfolios}
          assets={assets}
          currentTargets={currentTargets}
          canChooseWealth={dialog.kind === 'create' || current?.value === 0}
          onSaved={(portfolioId, isNew, inNetWorth) => {
            close();
            if (!inNetWorth) onOpenExternal(portfolioId);
            else if (isNew) onScopeChange(portfolioId);
          }}
        />
      )}
      {dialog?.kind === 'assign' && (
        <AssignDialog
          onClose={close}
          ownerId={ownerId}
          document={document}
          assets={assets}
          transactions={transactions}
          split={split}
          initialPortfolioId={dialog.portfolioId}
          currentTargets={currentTargets}
        />
      )}
      {dialog?.kind === 'classify' && (
        <ClassifyAssetsDialog
          onClose={close}
          ownerId={ownerId}
          assets={current ? assets.filter((asset) => current.assets.some((own) => own.id === asset.id)) : assets}
          portfolios={current ? [current.portfolio] : portfolios}
        />
      )}
    </div>
  );
}
