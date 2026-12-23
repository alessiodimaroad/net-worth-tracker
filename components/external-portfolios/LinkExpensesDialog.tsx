'use client';

/** «Collega le spese»: a category, the instrument bought with it, and the past expenses that were payments. */

import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TILE_FOOTER_ACTION_CLASS } from '@/components/ui/tile';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useExpenseCategories } from '@/lib/hooks/useExpenses';
import { useLinkableExpenses, useLinkExpenses } from '@/lib/hooks/useExternalPortfolios';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { formatDay } from '@/lib/utils/externalPortfolioNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { ExternalPortfolio, LinkableExpense } from '@/types/externalPortfolios';

interface LinkExpensesDialogProps {
  ownerId: string;
  portfolio: ExternalPortfolio;
  onClose: () => void;
}

const WHOLE_CATEGORY = '__all__';
const LIQUIDITY = '__cash__';
const NO_EXPENSES: LinkableExpense[] = [];

export function LinkExpensesDialog({ ownerId, portfolio, onClose }: LinkExpensesDialogProps) {
  const id = useId();
  const isDemo = useDemoMode();
  const save = useLinkExpenses(ownerId, portfolio.id);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [categoryId, setCategoryId] = useState(portfolio.link?.categoryId ?? '');
  const [subCategoryId, setSubCategoryId] = useState(portfolio.link?.subCategoryId ?? WHOLE_CATEGORY);
  const [instrumentId, setInstrumentId] = useState(portfolio.link?.instrumentId ?? portfolio.instruments[0]?.id ?? LIQUIDITY);
  /** Only what the reader changed: the rest is what the expense says. */
  const [changed, setChanged] = useState<Record<string, boolean>>({});

  const { data: allCategories = [] } = useExpenseCategories(ownerId);
  const categories = allCategories.filter((category) => category.type === 'variable');
  const category = categories.find((candidate) => candidate.id === categoryId);
  const sub = subCategoryId === WHOLE_CATEGORY ? undefined : subCategoryId;
  const query = useLinkableExpenses(ownerId, portfolio.id, categoryId || null, sub);
  const rows = query.data ?? NO_EXPENSES;
  const isChecked = (row: LinkableExpense): boolean => changed[row.id] ?? row.linked;
  const checked = rows.filter(isChecked);
  const allChecked = rows.length > 0 && checked.length === rows.length;
  const total = checked.reduce((sum, row) => sum + row.amount, 0);
  // What is already linked keeps its instrument unless the reader says so: a second one must not take over the first's payments.
  const target = instrumentId === LIQUIDITY ? null : instrumentId;
  const elsewhere = checked.filter((row) => row.linked && row.instrumentId !== target);
  const [moveLinked, setMoveLinked] = useState(false);
  const linkIds = checked.filter((row) => !row.linked || (moveLinked && row.instrumentId !== target)).map((row) => row.id);
  const unlinkIds = rows.filter((row) => row.linked && !isChecked(row)).map((row) => row.id);
  const canSave = !!category && query.isSuccess && !save.isPending && !isDemo && linkIds.length + unlinkIds.length <= 400;

  const pickCategory = (next: string) => {
    setCategoryId(next);
    setSubCategoryId(WHOLE_CATEGORY);
    setChanged({});
  };

  const handleSave = async () => {
    setStatus({ phase: 'submitting' });
    const link = { instrumentId: target, linkIds, unlinkIds, category: { categoryId, ...(sub ? { subCategoryId: sub } : {}) } };
    await runGuarded(
      async () => {
        await save.mutateAsync(link);
        toast.success(checked.length === 1 ? 'Una spesa collegata' : `${checked.length} spese collegate`);
        onClose();
      },
      (error) => setStatus({ phase: 'error', message: describeWriteError(error) })
    );
  };

  return (
    <ResponsiveModal
      open
      onClose={onClose}
      width="lg"
      eyebrow={portfolio.name}
      title="Collega le spese"
      reading={describeModalStatus(status, {
        idle: [{ text: 'Scegli dove registri i versamenti e spunta le spese giuste. Restano spese come sono: qui diventano quote, al prezzo del loro giorno.' }],
        submitting: 'Sto collegando le spese e cercando i prezzi di ogni giorno.',
      })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={!canSave}>
            {save.isPending ? 'Salvataggio...' : checked.length > 0 ? `Salva (${checked.length})` : 'Salva'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${id}-category`}>Categoria</Label>
            <Select value={categoryId} onValueChange={pickCategory}>
              <SelectTrigger id={`${id}-category`} className="w-full max-desktop:h-11">
                <SelectValue placeholder="Da scegliere" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-sub`}>Sottocategoria</Label>
            <Select value={subCategoryId} onValueChange={(next) => { setSubCategoryId(next); setChanged({}); }} disabled={!category}>
              <SelectTrigger id={`${id}-sub`} className="w-full max-desktop:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE_CATEGORY}>Tutte</SelectItem>
                {(category?.subCategories ?? []).map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-instrument`}>Cosa compri con questi versamenti</Label>
          <Select value={instrumentId} onValueChange={setInstrumentId}>
            <SelectTrigger id={`${id}-instrument`} className="w-full max-desktop:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {portfolio.instruments.map((instrument) => (
                <SelectItem key={instrument.id} value={instrument.id}>
                  {instrument.name}
                </SelectItem>
              ))}
              <SelectItem value={LIQUIDITY}>Niente, restano in liquidità</SelectItem>
            </SelectContent>
          </Select>
          {elsewhere.length > 0 && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[13px] desktop:min-h-8">
              <Checkbox checked={moveLinked} onCheckedChange={(next) => setMoveLinked(next === true)} />
              {elsewhere.length === 1 ? 'Cambia anche la spesa già collegata ad altro' : `Cambia anche le ${elsewhere.length} spese già collegate ad altro`}
            </label>
          )}
        </div>

        {category && !sub && (
          <p className="text-xs leading-[1.45] text-muted-foreground">
            Consiglio: crea in «{category.name}» una sottocategoria solo per questi versamenti. Le prossime spese registrate lì proporranno da sole «Versamento per {portfolio.name}».
          </p>
        )}

        {!categoryId ? null : query.isPending ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Le spese non sono state lette.{' '}
            <button type="button" className={TILE_FOOTER_ACTION_CLASS} onClick={() => void query.refetch()}>
              Riprova
            </button>
          </p>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nessuna spesa già fatta qui. Salva comunque: le prossime proporranno il versamento.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <p role="status" className="text-muted-foreground">
                {checked.length} di {rows.length} · <span className="font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(total)}</span>
              </p>
              <button type="button" className={TILE_FOOTER_ACTION_CLASS} onClick={() => setChanged(Object.fromEntries(rows.map((row) => [row.id, !allChecked])))}>
                {allChecked ? 'Deseleziona tutte' : `Seleziona tutte (${rows.length})`}
              </button>
            </div>
            <ul className="max-h-[320px] divide-y divide-border overflow-y-auto rounded-xl border border-border px-3" aria-label="Spese trovate">
              {rows.map((row) => (
                <li key={row.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                    <Checkbox checked={isChecked(row)} onCheckedChange={() => setChanged({ ...changed, [row.id]: !isChecked(row) })} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]">{row.label}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {formatDay(row.day)} · {row.categoryLabel}
                        {row.isSeries ? ' · ricorrente o a rate' : ''}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(row.amount)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </ResponsiveModal>
  );
}
