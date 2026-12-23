'use client';

/**
 * The page of ONE portfolio outside the wealth: «quanto vale, quanto ci ho messo, cosa faccio adesso?».
 * Verdict · Andamento and Versamenti · Target and Ordini · Strumenti and Operazioni. Figures from
 * `externalPortfolio.ts`, sentences from `externalPortfolioNarrative.ts`.
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PortfolioBalanceTiles } from '@/components/allocation/portfolios/PortfolioBalanceView';
import { PortfolioEditorDialog } from '@/components/allocation/portfolios/PortfolioEditorDialog';
import { RegolaTile } from '@/components/allocation/tiles/RegolaTile';
import { Button } from '@/components/ui/button';
import { PageVerdict } from '@/components/ui/page-verdict';
import { Tile, TILE_CELL_CLASS, TILE_FOOTER_ACTION_CLASS } from '@/components/ui/tile';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useExpenseCategories } from '@/lib/hooks/useExpenses';
import { useDeleteExternalPortfolio, useDeleteExternalTrade, usePatchExternalPortfolio, useSaveExternalPortfolio } from '@/lib/hooks/useExternalPortfolios';
import { usePortfolios } from '@/lib/hooks/usePortfolios';
import { resolveRebalanceRule, type RebalanceRule } from '@/lib/utils/allocationUtils';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { sortExternalTrades, type ExternalSummary } from '@/lib/utils/externalPortfolio';
import { buildExternalVerdict, describePrice, describeTrade, formatDay, formatUnits, signedEuro, signedPercent } from '@/lib/utils/externalPortfolioNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { lineLabel } from '@/lib/utils/portfolioTargets';
import { cn } from '@/lib/utils';
import type { ExternalInstrument, ExternalPortfoliosState, ExternalTrade } from '@/types/externalPortfolios';
import type { CashView } from '@/types/portfolios';
import { ExternalHistoryChart } from './ExternalHistoryChart';
import { ExternalInstrumentDialog } from './ExternalInstrumentDialog';
import { ExternalTradeDialog } from './ExternalTradeDialog';
import { LinkExpensesDialog } from './LinkExpensesDialog';

type OpenDialog = { kind: 'edit' } | { kind: 'link' } | { kind: 'instrument'; instrument?: ExternalInstrument } | { kind: 'trade'; trade?: ExternalTrade } | null;

const VISIBLE_TRADES = 8;
const ICON_BUTTON = 'size-11 shrink-0 desktop:size-8';

interface ExternalPortfolioViewProps {
  ownerId: string;
  state: ExternalPortfoliosState;
  summary: ExternalSummary;
}

export function ExternalPortfolioView({ ownerId, state, summary }: ExternalPortfolioViewProps) {
  const router = useRouter();
  const isDemo = useDemoMode();
  const { portfolio } = summary;
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [showAll, setShowAll] = useState(false);
  const patch = usePatchExternalPortfolio(ownerId, portfolio.id);
  const saveRule = useSaveExternalPortfolio(ownerId);
  const { data: inside } = usePortfolios(ownerId);
  const { data: categories = [] } = useExpenseCategories(ownerId);
  const close = () => setDialog(null);

  const trades = sortExternalTrades(state.trades.filter((trade) => trade.portfolioId === portfolio.id)).reverse();
  const payments = trades.filter((trade) => trade.expenseId !== undefined);
  const history = state.history[portfolio.id] ?? [];
  const isEmpty = trades.length === 0;
  const category = categories.find((candidate) => candidate.id === portfolio.link?.categoryId);
  const linkedTo = category ? [category.name, category.subCategories.find((sub) => sub.id === portfolio.link?.subCategoryId)?.name].filter(Boolean).join(' · ') : null;
  const unclassified = summary.row.balance.unclassified.holdings[0]?.id;

  const changeCashView = (cashView: CashView) => {
    if (isDemo) {
      toast.info('In modalità demo la scelta non si salva.');
      return;
    }
    patch.mutate({ cashView }, { onError: () => toast.error('La scelta sulla liquidità non è stata salvata. Riprova.') });
  };
  const changeRule = (rebalanceRule: RebalanceRule) => {
    const { name, horizon, modelId, lines, cashTargetPct } = portfolio;
    saveRule.mutate({ id: portfolio.id, input: { name, horizon, modelId, lines, cashTargetPct, rebalanceRule } }, { onError: (error) => toast.error(describeWriteError(error)) });
  };

  return (
    <div className="mt-2 flex flex-col gap-3">
      <div className="pt-1">
        <PageVerdict verdict={buildExternalVerdict(summary)} ariaLabel={`Verdetto di ${portfolio.name}`} />
      </div>
      {isEmpty && (
        <div>
          <Button onClick={() => setDialog(portfolio.instruments.length === 0 ? { kind: 'instrument' } : { kind: 'link' })} disabled={isDemo}>
            {portfolio.instruments.length === 0 ? 'Aggiungi lo strumento' : 'Collega le spese'}
          </Button>
        </div>
      )}

      {!isEmpty && (
        <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
          <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-8')}>
            <Tile eyebrow="Andamento">
              <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
                <Figure label="Valore" value={cachedFormatCurrencyEUR(summary.value, true)} strong />
                <Figure label="Versato" value={cachedFormatCurrencyEUR(summary.contributed, true)} />
                <Figure label="Guadagno" value={signedEuro(summary.gain)} note={summary.gainPct === null ? undefined : signedPercent(summary.gainPct)} />
              </dl>
              <div className="mt-4">
                {history.length > 1 ? (
                  <ExternalHistoryChart points={history} name={portfolio.name} />
                ) : (
                  <p className="py-6 text-[13px] text-muted-foreground">Il grafico compare dal giorno dopo il primo versamento.</p>
                )}
              </div>
            </Tile>
          </div>
          <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-4')}>
            <Tile
              eyebrow="Versamenti"
              reading={
                payments.length === 0
                  ? [{ text: 'Nessuna spesa collegata.' }]
                  : [{ text: payments.length === 1 ? 'Una spesa collegata, ' : `${payments.length} spese collegate, ` }, { text: cachedFormatCurrencyEUR(payments.reduce((sum, trade) => sum + (trade.contributedEur ?? 0), 0)), mono: true }, { text: '.' }]
              }
            >
              <p className="mt-2 text-[13px] leading-[1.5] text-muted-foreground">
                {linkedTo ? (
                  <>
                    Una nuova spesa in <span className="text-foreground">{linkedTo}</span> propone da sola «Versamento per {portfolio.name}». Quelle ricorrenti comprano la sera del loro giorno.
                  </>
                ) : (
                  <>Nel modulo di una spesa scegli «Versamento per {portfolio.name}».</>
                )}
              </p>
              {summary.contributedByHand > 0 && (
                <p className="mt-2 text-[13px] leading-[1.5] text-muted-foreground">
                  Altri <span className="font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(summary.contributedByHand)}</span> vengono da acquisti registrati qui, senza una spesa.
                </p>
              )}
              <div className="mt-3">
                <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={() => setDialog({ kind: 'link' })} disabled={isDemo}>
                  Collega le spese
                </Button>
              </div>
            </Tile>
          </div>
        </div>
      )}

      {!isEmpty && (
        <PortfolioBalanceTiles
          row={summary.row}
          onCashViewChange={changeCashView}
          onClassify={() => setDialog({ kind: 'instrument', instrument: portfolio.instruments.find((instrument) => instrument.id === unclassified) })}
          onEdit={() => setDialog({ kind: 'edit' })}
          ordersNote="Vendite e ribilanciamenti si registrano qui sotto, senza creare spese."
        />
      )}

      <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
        <div className="flex flex-col gap-3 desktop:col-span-5">
          <Tile eyebrow="Strumenti" reading={portfolio.instruments.length === 0 ? [{ text: 'Nessuno strumento ancora.' }] : undefined}>
            <ul className="mt-2 divide-y divide-border">
              {portfolio.instruments.map((instrument) => {
                const units = summary.holdings[instrument.id]?.units ?? 0;
                const price = state.prices[instrument.id];
                return (
                  <li key={instrument.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[13px] font-medium">{instrument.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {instrument.ticker ? `${instrument.ticker} · ` : ''}
                        {lineLabel(instrument)} · {describePrice(price)}
                      </p>
                    </div>
                    <p className="shrink-0 text-right font-mono text-[13px] tabular-nums">
                      {cachedFormatCurrencyEUR(units * (price?.eur ?? 0), true)}
                      <span className="block text-[11px] text-muted-foreground">{formatUnits(units)} quote</span>
                    </p>
                    <Button variant="ghost" size="icon" className={ICON_BUTTON} aria-label={`Modifica ${instrument.name}`} onClick={() => setDialog({ kind: 'instrument', instrument })} disabled={isDemo}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {units === 0 && !trades.some((trade) => trade.instrumentId === instrument.id) && (
                      <RemoveButton label={`Elimina ${instrument.name}`} disabled={isDemo} onRemove={() => patch.mutateAsync({ removeInstrumentId: instrument.id })} />
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-3">
              <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={() => setDialog({ kind: 'instrument' })} disabled={isDemo}>
                Aggiungi uno strumento
              </Button>
            </div>
          </Tile>
          <RegolaTile rule={saveRule.isPending && saveRule.variables.input.rebalanceRule ? saveRule.variables.input.rebalanceRule : resolveRebalanceRule(portfolio)} onChange={changeRule} isDefault={!portfolio.rebalanceRule} disabled={isDemo} />
        </div>

        <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-7 desktop:self-start')}>
          <Tile eyebrow="Operazioni" reading={isEmpty ? [{ text: 'Nessuna operazione ancora: nascono dalle spese collegate.' }] : [{ text: 'Le quote ricostruite dalle spese sono stime: puoi correggerle con i dati della banca.' }]}>
            <ul className="mt-2 divide-y divide-border">
              {(showAll ? trades : trades.slice(0, VISIBLE_TRADES)).map((trade) => (
                <TradeRow
                  key={trade.id}
                  ownerId={ownerId}
                  trade={trade}
                  name={portfolio.instruments.find((instrument) => instrument.id === trade.instrumentId)?.name ?? 'Versamento'}
                  onEdit={() => setDialog({ kind: 'trade', trade })}
                  disabled={isDemo}
                />
              ))}
            </ul>
            {trades.length > VISIBLE_TRADES && (
              <button type="button" className={cn(TILE_FOOTER_ACTION_CLASS, 'mt-2 min-h-11 self-start text-[12px] desktop:min-h-8')} aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Mostra meno' : `Mostra tutte (${trades.length})`}
              </button>
            )}
            {portfolio.instruments.length > 0 && (
              <div className="mt-3">
                <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={() => setDialog({ kind: 'trade' })} disabled={isDemo}>
                  Registra un’operazione
                </Button>
              </div>
            )}
          </Tile>
        </div>
      </div>

      <DeleteTile ownerId={ownerId} portfolioId={portfolio.id} name={portfolio.name} disabled={isDemo} onDeleted={() => router.replace('/dashboard/allocation')} onEdit={() => setDialog({ kind: 'edit' })} />

      {dialog?.kind === 'edit' && (
        <PortfolioEditorDialog
          onClose={close}
          ownerId={ownerId}
          portfolio={portfolio}
          portfolios={inside?.portfolios ?? []}
          assets={[]}
          isExternal
          canChooseWealth={isEmpty}
          onSaved={(portfolioId, _isNew, inNetWorth) => {
            close();
            if (inNetWorth) router.replace(`/dashboard/allocation?portafoglio=${encodeURIComponent(portfolioId)}`);
          }}
        />
      )}
      {dialog?.kind === 'link' && <LinkExpensesDialog ownerId={ownerId} portfolio={portfolio} onClose={close} />}
      {dialog?.kind === 'instrument' && <ExternalInstrumentDialog ownerId={ownerId} portfolio={portfolio} instrument={dialog.instrument} onClose={close} />}
      {dialog?.kind === 'trade' && (
        <ExternalTradeDialog
          ownerId={ownerId}
          portfolio={portfolio}
          prices={state.prices}
          heldUnits={Object.fromEntries(Object.entries(summary.holdings).map(([id, holding]) => [id, holding.units]))}
          trade={dialog.trade}
          onClose={close}
        />
      )}
    </div>
  );
}

function Figure({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={cn('font-mono tabular-nums', strong ? 'text-[26px] font-semibold leading-tight' : 'text-[17px] leading-[1.9]')}>
        {value}
        {note && <span className="ml-1.5 text-[12px] text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
}

function TradeRow({ ownerId, trade, name, onEdit, disabled }: { ownerId: string; trade: ExternalTrade; name: string; onEdit: () => void; disabled: boolean }) {
  const remove = useDeleteExternalTrade(ownerId, trade.portfolioId);
  const amount = trade.quantity > 0 ? trade.quantity * trade.priceEur : (trade.contributedEur ?? 0);
  const day = formatDay(trade.day);
  return (
    <li className="flex items-center gap-2 py-2.5" data-trade={trade.id}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">
          {trade.instrumentId === null ? 'Versamento' : `${trade.type === 'buy' ? 'Acquisto' : 'Vendita'} · ${name}`}
        </p>
        <p className={cn('text-[11px]', trade.pending === 'missing' ? 'text-warning-foreground' : 'text-muted-foreground')}>
          {day} · {describeTrade(trade)}
        </p>
      </div>
      <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(amount)}</span>
      {trade.instrumentId !== null && (
        <Button variant="ghost" size="icon" className={ICON_BUTTON} aria-label={trade.pending ? `Scrivi il prezzo del ${day}` : `Correggi l’operazione del ${day}`} onClick={onEdit} disabled={disabled}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
      {!trade.expenseId && <RemoveButton label={`Elimina l’operazione del ${day}`} disabled={disabled} onRemove={() => remove.mutateAsync(trade.id)} />}
    </li>
  );
}

function RemoveButton({ label, disabled, onRemove }: { label: string; disabled: boolean; onRemove: () => Promise<unknown> }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, () => onRemove().then(() => undefined, (error: unknown) => void toast.error(describeWriteError(error))));
  return (
    <Button ref={ref} variant={armed ? 'destructive' : 'ghost'} size={armed ? 'sm' : 'icon'} className={armed ? 'h-11 desktop:h-8' : ICON_BUTTON} aria-label={armed ? `Conferma: ${label}` : label} onClick={onClick} onBlur={onBlur} disabled={disabled}>
      {armed ? 'Elimina?' : <Trash2 className="h-4 w-4" aria-hidden="true" />}
    </Button>
  );
}

function DeleteTile({ ownerId, portfolioId, name, disabled, onDeleted, onEdit }: { ownerId: string; portfolioId: string; name: string; disabled: boolean; onDeleted: () => void; onEdit: () => void }) {
  const remove = useDeleteExternalPortfolio(ownerId);
  const ref = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, () =>
    remove.mutateAsync(portfolioId).then(
      () => {
        toast.success('Portafoglio eliminato');
        onDeleted();
      },
      (error: unknown) => void toast.error(describeWriteError(error))
    )
  );
  return (
    <Tile eyebrow="Questo portafoglio" reading={[{ text: 'Eliminandolo spariscono strumenti e operazioni. Le spese restano, senza il collegamento.' }]}>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={onEdit}>
          Modifica nome e target
        </Button>
        <Button ref={ref} size="sm" variant={armed ? 'destructive' : 'outline'} className="h-11 desktop:h-8" onClick={onClick} onBlur={onBlur} aria-pressed={armed} disabled={disabled || remove.isPending}>
          {armed ? `Premi di nuovo: elimina ${name}` : 'Elimina'}
        </Button>
      </div>
    </Tile>
  );
}
