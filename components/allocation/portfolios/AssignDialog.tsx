'use client';

/**
 * AssignDialog — what already exists, given to the portfolios (doc/portafogli/README.md § Assegnare).
 * Two lists on one split: «Operazioni» (many purchases at once, one split for all) and «Conti e altro»
 * (one asset without trades at a time, in euro or percent). A new portfolio can be created from here.
 */

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { calculateAssetValue } from '@/lib/services/assetService';
import { useAssignTrades, useSaveAssignments } from '@/lib/hooks/usePortfolios';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR, formatDate } from '@/lib/utils/formatters';
import { describeShares } from '@/lib/utils/portfolioShareNarrative';
import { giveRestTo, parseItalianNumber, resolveShares, toItalianInput, type ShareMode, type ShareValues } from '@/lib/utils/portfolioShareInput';
import { assignableTrades, directAssets, type PortfolioSplit } from '@/lib/utils/portfolioSlices';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PortfoliosDocument } from '@/types/portfolios';
import { PortfolioShareField } from './PortfolioShareField';
import { PortfolioEditorDialog } from './PortfolioEditorDialog';

type Section = 'trades' | 'assets';

interface AssignDialogProps {
  onClose: () => void;
  ownerId: string;
  document: PortfoliosDocument;
  assets: readonly Asset[];
  transactions: readonly AssetTransaction[];
  split: PortfolioSplit;
  initialSection?: Section;
  /** Opened from one portfolio: the split starts all to it. */
  initialPortfolioId?: string;
  currentTargets?: AssetAllocationTarget | null;
}

export function AssignDialog({ onClose, ownerId, document, assets, transactions, split, initialSection = 'trades', initialPortfolioId, currentTargets }: AssignDialogProps) {
  const { portfolios, assignments } = document;
  const isDemo = useDemoMode();
  const assignTrades = useAssignTrades(ownerId);
  const saveDirect = useSaveAssignments(ownerId);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [section, setSection] = useState<Section>(initialSection);
  const [creating, setCreating] = useState(false);

  // ─── Operations ───
  const [showAll, setShowAll] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [tradeValues, setTradeValues] = useState<ShareValues>(initialPortfolioId ? { [initialPortfolioId]: '100' } : {});
  const assetById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const rows = useMemo(() => assignableTrades(transactions, split, assetById, showAll), [transactions, split, assetById, showAll]);
  const selected = rows.filter((trade) => checked.has(trade.id));

  // ─── Assets without trades ───
  const direct = useMemo(() => directAssets(assets, transactions), [assets, transactions]);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [assetMode, setAssetMode] = useState<ShareMode>('percent');
  const [assetValues, setAssetValues] = useState<ShareValues>({});
  const asset = direct.find((candidate) => candidate.id === assetId) ?? null;
  const isAccount = asset?.assetClass === 'cash';

  const openAsset = (next: Asset) => {
    const own = assignments.filter((assignment) => assignment.assetId === next.id);
    const inUnits = own.length > 0 && own.every((assignment) => 'units' in assignment.slice);
    setAssetId(next.id);
    setAssetMode(inUnits ? 'units' : 'percent');
    setAssetValues(
      own.length > 0
        ? Object.fromEntries(own.map(({ portfolioId, slice }) => [portfolioId, toItalianInput('units' in slice ? slice.units : slice.percent)]))
        : initialPortfolioId
          ? { [initialPortfolioId]: '100' }
          : {}
    );
    setStatus({ phase: 'idle' });
  };

  const isTrades = section === 'trades';
  const resolved = isTrades ? resolveShares('percent', tradeValues, 0) : resolveShares(assetMode, assetValues, asset?.quantity ?? 0);
  const saving = assignTrades.isPending || saveDirect.isPending;
  const canSave = !resolved.problem && !saving && !isDemo && (isTrades ? selected.length > 0 : asset !== null);

  const handleSave = async () => {
    setStatus({ phase: 'submitting' });
    await runGuarded(
      async () => {
        if (isTrades) {
          const { assigned } = await assignTrades.mutateAsync({ transactionIds: selected.map((trade) => trade.id), shares: resolved.shares });
          setChecked(new Set());
          toast.success(assigned === 1 ? 'Operazione assegnata' : `${assigned} operazioni assegnate`);
        } else if (asset) {
          const slices = resolved.shares.map(({ portfolioId, percent }) => ({
            portfolioId,
            // In euro the euro stay, whatever the balance does; in percent they follow it.
            slice: assetMode === 'units' ? { units: parseItalianNumber(assetValues[portfolioId]) ?? 0 } : { percent },
          }));
          await saveDirect.mutateAsync([{ assetId: asset.id, slices }]);
          setAssetId(null);
          toast.success(`${asset.name}: divisione salvata`);
        }
        setStatus({ phase: 'idle' });
      },
      (error) => setStatus({ phase: 'error', message: describeWriteError(error) })
    );
  };

  const toggle = (id: string) => {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    setChecked(next);
  };
  const allChecked = rows.length > 0 && selected.length === rows.length;

  return (
    <>
      <ResponsiveModal
        open
        onClose={onClose}
        width="lg"
        eyebrow="Portafogli"
        title="Assegna ai portafogli"
        reading={describeModalStatus(status, {
          idle: [
            {
              text: isTrades
                ? 'Scegli gli acquisti e una divisione: vale per tutti quelli selezionati. Quantità, prezzi e conti non cambiano.'
                : 'Conti e altri beni senza operazioni si dividono direttamente, uno alla volta.',
            },
          ],
          submitting: 'Sto salvando la divisione.',
        })}
        footer={
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              Chiudi
            </Button>
            <Button type="button" onClick={() => void handleSave()} disabled={!canSave}>
              {saving ? 'Salvataggio...' : isTrades && selected.length > 0 ? `Assegna (${selected.length})` : 'Assegna'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <SegmentedPill<Section>
            size="sm"
            semantics="radio"
            layoutId="assign-section"
            ariaLabel="Cosa assegnare"
            options={[
              { value: 'trades', label: 'Operazioni' },
              { value: 'assets', label: 'Conti e altro' },
            ]}
            value={section}
            onChange={(next) => {
              setSection(next);
              setStatus({ phase: 'idle' });
            }}
          />

          {isTrades ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedPill<'open' | 'all'>
                  size="sm"
                  semantics="radio"
                  layoutId="assign-filter"
                  ariaLabel="Quali operazioni"
                  options={[
                    { value: 'open', label: 'Da assegnare' },
                    { value: 'all', label: 'Tutte' },
                  ]}
                  value={showAll ? 'all' : 'open'}
                  onChange={(next) => setShowAll(next === 'all')}
                />
                {rows.length > 0 && (
                  <button type="button" className={`${TILE_FOOTER_ACTION_CLASS} text-[12px]`} onClick={() => setChecked(allChecked ? new Set() : new Set(rows.map((trade) => trade.id)))}>
                    {allChecked ? 'Deseleziona tutte' : `Seleziona tutte (${rows.length})`}
                  </button>
                )}
              </div>
              {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Nessuna operazione da assegnare.</p>
              ) : (
                <ul className="max-h-[320px] divide-y divide-border overflow-y-auto rounded-xl border border-border px-3" aria-label="Operazioni">
                  {rows.map((trade) => (
                    <li key={trade.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                        <Checkbox checked={checked.has(trade.id)} onCheckedChange={() => toggle(trade.id)} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px]">{assetById.get(trade.assetId)?.name ?? 'Strumento eliminato'}</span>
                          <span className="block text-[11px] text-muted-foreground">
                            {formatDate(trade.date)} · {trade.isBaseline ? 'posizione iniziale' : trade.type === 'buy' ? 'acquisto' : 'rettifica'} ·{' '}
                            {describeShares(trade.portfolioShares, portfolios)}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(trade.quantity * trade.priceEur, true)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <PortfolioShareField
                portfolios={portfolios}
                mode="percent"
                values={tradeValues}
                onChange={(_, values) => setTradeValues(values)}
                hint="Quanto va a ogni portafoglio. Ciò che non assegni resta fuori."
                onCreate={() => setCreating(true)}
                disabled={isDemo}
              />
            </>
          ) : direct.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nessun conto o bene senza operazioni.</p>
          ) : (
            <ul className="divide-y divide-border">
              {direct.map((candidate) => (
                <li key={candidate.id} className="py-1">
                  <button
                    type="button"
                    aria-expanded={candidate.id === assetId}
                    className="flex min-h-11 w-full items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => (candidate.id === assetId ? setAssetId(null) : openAsset(candidate))}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]">{candidate.name}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {describeShares(
                          Object.entries(split.fractions.get(candidate.id) ?? {}).map(([portfolioId, fraction]) => ({ portfolioId, percent: fraction * 100 })),
                          portfolios
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(calculateAssetValue(candidate), true)}</span>
                  </button>
                  {asset && candidate.id === assetId && (
                    <div className="py-2">
                      <PortfolioShareField
                        portfolios={portfolios}
                        mode={assetMode}
                        values={assetValues}
                        onChange={(mode, values) => {
                          setAssetMode(mode);
                          setAssetValues(values);
                        }}
                        quantity={isAccount ? asset.quantity : undefined}
                        unitLabel="Euro"
                        hint={isAccount ? 'In euro la cifra resta ferma quando il saldo cambia; in percentuale lo segue.' : 'La parte di ogni portafoglio, in percentuale.'}
                        onCreate={() => setCreating(true)}
                        disabled={isDemo}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isDemo && <p className={TILE_SUB_EYEBROW_CLASS}>In modalità demo i portafogli sono di sola lettura.</p>}
        </div>
      </ResponsiveModal>

      {creating && (
        <PortfolioEditorDialog
          onClose={() => setCreating(false)}
          ownerId={ownerId}
          portfolios={portfolios}
          assets={assets}
          currentTargets={currentTargets}
          onSaved={(portfolioId) => {
            setCreating(false);
            if (isTrades) setTradeValues(giveRestTo(portfolioId, 'percent', tradeValues, 0));
            else setAssetValues(giveRestTo(portfolioId, assetMode, assetValues, asset?.quantity ?? 0));
          }}
        />
      )}
    </>
  );
}
