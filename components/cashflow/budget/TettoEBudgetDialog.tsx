'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NarrativeText } from '@/components/ui/narrative-text';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { TILE_EYEBROW_CLASS } from '@/components/ui/tile';
import { BudgetDeleteButton } from '@/components/cashflow/budget/BudgetDeleteButton';
import { DEFAULT_ALERT_THRESHOLDS, type BudgetItem } from '@/types/budget';
import type { ExpenseCategory } from '@/types/expenses';
import { validateBudgetAllocation, getDefaultAmount } from '@/lib/utils/budgetUtils';
import {
  budgetRowLabel,
  buildBudgetItem,
  listBudgetChoices,
  orderSectionRows,
  sectionShape,
  type BudgetSectionId,
} from '@/lib/utils/budgetDraft';
import {
  ALERTS_SETTING_FOOTER,
  ALERTS_SETTING_READING,
  describeBudgetWindowCheck,
  describeRetiredBudgets,
} from '@/lib/utils/budgetNarrative';
import { expensesInRangeQueryOptions, useExpensesInRange } from '@/lib/hooks/useExpenses';
import { budgetSuggestionWindow } from '@/lib/utils/expenseWindows';
import { getItalyMonth } from '@/lib/utils/dateHelpers';
import { MONTH_NAMES } from '@/lib/constants/months';
import { cn } from '@/lib/utils';

/** The whole configuration the window edits as a draft — and hands back on «Salva». */
export interface BudgetWindowValues {
  items: BudgetItem[];
  overallMonthlyAmount: number | undefined;
  /** «Obiettivo di risparmio» of the running month (D-CF54); undefined = none. */
  savingsGoal: number | undefined;
  alertsEnabled: boolean;
  alertThresholds: number[];
}

/** What the window opens on: a row to land on (the pencil of a tile row) or a section to add to. */
export interface BudgetWindowIntent {
  focusItemId?: string;
  /** Land on «Obiettivo di risparmio»: opened from the head of the page. */
  focusSavingsGoal?: boolean;
  add?: BudgetSectionId;
}

interface TettoEBudgetDialogProps {
  open: boolean;
  onClose: () => void;
  /** The control that opened the window: the focus returns to it (Safari does not focus a clicked button). */
  returnFocusTo: React.RefObject<HTMLElement | null>;
  categories: ExpenseCategory[];
  /** Whose history the suggested amount is read from; null before the account resolves. */
  ownerId: string | null;
  /** The tab's clock: «last year» for the suggestion is the year before this instant's. */
  now: Date;
  historyStartYear: number;
  saved: BudgetWindowValues;
  /** The type budgets the document still holds (`BudgetConfig.retired`): the next «Salva» drops them. */
  retired?: { label: string; amount: number }[];
  isDemo: boolean;
  intent?: BudgetWindowIntent;
  onSave: (values: BudgetWindowValues) => void;
}

const SECTIONS: ReadonlyArray<{ id: BudgetSectionId; title: string; hint: string; empty: string; unit: string }> = [
  { id: 'monthly', title: 'Budget del mese', hint: 'ogni mese', empty: 'Nessun budget mensile.', unit: 'al mese' },
  { id: 'annual', title: "Budget dell'anno", hint: "su tutto l'anno", empty: "Nessun budget annuale.", unit: "all'anno" },
  { id: 'income', title: 'Obiettivi di entrata', hint: "qui e basta: la pagina non li mostra", empty: 'Nessun obiettivo di entrata.', unit: 'al mese' },
];

const sameThresholds = (a: number[], b: number[]) => a.length === b.length && a.every((t, i) => t === b[i]);

/** The typed text of an amount as a number, or null when it is empty, not a number or negative. */
function parseAmount(text: string | undefined): number | null {
  if (text === undefined || text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * «Tetto e budget» — ONE window for the ceiling, the month's and the year's budgets, the income
 * targets and the alerts (CF5, doc/cashflow-revisione/README.md § 5.9, D-CF11, D-CF20). It replaces
 * «Tetto e avvisi» and the single-budget dialog: the same local draft («Annulla» throws it away,
 * «Salva» hands it to the caller, Tracciamento, which writes it with `saveBudgetConfig`), the same armed
 * delete, `returnFocusTo`. Mounted only while open: the draft is born from the saved values.
 *
 * A new row picks a category or a subcategory and an amount, pre-filled from last year's
 * spending (`getDefaultAmount`). A subcategory budget sits under its category's row. The budgets over a
 * whole type are retired (D-CF42): the ones still in the document are named once in a line, `retired`. The check line under the list is the
 * allocation rule of before: `ceiling − Σ monthly budgets`, and «Salva» is off while it is
 * negative.
 */
export function TettoEBudgetDialog({
  open,
  onClose,
  returnFocusTo,
  categories,
  ownerId,
  now,
  historyStartYear,
  saved,
  retired = [],
  isDemo,
  intent,
  onSave,
}: TettoEBudgetDialogProps) {
  const queryClient = useQueryClient();
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const [overallText, setOverallText] = useState(saved.overallMonthlyAmount === undefined ? '' : String(saved.overallMonthlyAmount));
  const [goalText, setGoalText] = useState(saved.savingsGoal === undefined ? '' : String(saved.savingsGoal));
  const [alertsEnabled, setAlertsEnabled] = useState(saved.alertsEnabled);
  const [thresholds, setThresholds] = useState<number[]>(saved.alertThresholds);
  // The rows, their typed amounts apart: a field mid-edit may be empty, the row is not.
  const [rows, setRows] = useState<BudgetItem[]>(saved.items);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(saved.items.map((i) => [i.id, String(i.amount)])));
  const [adding, setAdding] = useState<BudgetSectionId | null>(intent?.add ?? null);
  const [choiceKey, setChoiceKey] = useState<string>('');
  const [newAmount, setNewAmount] = useState('');
  const [armedId, setArmedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const suggestionFor = useRef<string | null>(null);

  // The years a new row's amount is suggested from are not in the tab's window: read from the
  // moment the window opens, so the rows are usually in memory by the time a target is picked.
  const suggestionWindow = useMemo(() => budgetSuggestionWindow(now, historyStartYear), [now, historyStartYear]);
  useExpensesInRange(ownerId ?? undefined, suggestionWindow);

  const overall = parseAmount(overallText) ?? undefined;
  const overallInvalid = overallText.trim() !== '' && parseAmount(overallText) === null;

  const goal = parseAmount(goalText) || undefined;
  const goalInvalid = goalText.trim() !== '' && parseAmount(goalText) === null;

  // The draft's items: the rows with their typed amounts (an empty or invalid field keeps the row's amount).
  const draftItems = useMemo(() => rows.map((r) => ({ ...r, amount: parseAmount(texts[r.id]) ?? r.amount })), [rows, texts]);
  const rowsInvalid = rows.some((r) => parseAmount(texts[r.id]) === null);
  const validation = useMemo(() => validateBudgetAllocation(draftItems, overall), [draftItems, overall]);

  const unchanged =
    overall === saved.overallMonthlyAmount &&
    goal === saved.savingsGoal &&
    alertsEnabled === saved.alertsEnabled &&
    sameThresholds(thresholds, saved.alertThresholds) &&
    rows.length === saved.items.length &&
    draftItems.every((item) => saved.items.find((s) => s.id === item.id)?.amount === item.amount);
  const canSave = !isDemo && validation.valid && !rowsInvalid && !overallInvalid && !goalInvalid && !unchanged;

  // Land on the row the pencil of a tile row meant.
  const focusId = intent?.focusItemId;
  const focusGoal = intent?.focusSavingsGoal ?? false;
  useEffect(() => {
    if (!focusId && !focusGoal) return;
    const target = focusGoal ? '#savings-goal' : `[data-amount-for="${focusId}"]`;
    const frame = requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLInputElement>(target)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusId, focusGoal]);

  const choices = useMemo(() => (adding ? listBudgetChoices(adding, categories, draftItems) : []), [adding, categories, draftItems]);

  const openAdd = (section: BudgetSectionId) => {
    setAdding(section);
    setChoiceKey('');
    setNewAmount('');
    suggestionFor.current = null;
  };
  const closeAdd = () => {
    setAdding(null);
    setChoiceKey('');
    setNewAmount('');
    suggestionFor.current = null;
  };

  const suggestAmount = useCallback(
    async (section: BudgetSectionId, key: string) => {
      const choice = listBudgetChoices(section, categories, draftItems).find((c) => c.key === key);
      if (!choice || !ownerId || !suggestionWindow) return;
      try {
        const history = await queryClient.fetchQuery(expensesInRangeQueryOptions(ownerId, suggestionWindow));
        if (suggestionFor.current !== key) return;
        const { kind, period } = sectionShape(section);
        const suggested = getDefaultAmount(
          { kind, scope: choice.scope, categoryId: choice.categoryId, subCategoryId: choice.subCategoryId },
          history,
          historyStartYear,
          period,
        );
        // Only into a field still empty: what was typed while the rows were being read wins.
        if (suggested > 0) setNewAmount((current) => (current === '' ? String(Math.round(suggested)) : current));
      } catch (error) {
        // A suggestion that cannot be read is not a refusal: the field stays empty, as it does with no history.
        console.error('Failed to read the history behind a budget suggestion', { ownerId, key, error });
      }
    },
    [categories, draftItems, ownerId, suggestionWindow, queryClient, historyStartYear],
  );

  const pickChoice = (key: string) => {
    setChoiceKey(key);
    suggestionFor.current = key;
    if (adding && newAmount === '') void suggestAmount(adding, key);
  };

  const newAmountValue = parseAmount(newAmount);
  const canAddRow = adding !== null && choiceKey !== '' && newAmountValue !== null;
  const commitAdd = () => {
    if (!adding || !canAddRow) return;
    const choice = choices.find((c) => c.key === choiceKey);
    if (!choice || newAmountValue === null) return;
    const item = buildBudgetItem(choice, adding, newAmountValue, draftItems, crypto.randomUUID());
    setRows((current) => [...current, item]);
    setTexts((current) => ({ ...current, [item.id]: String(newAmountValue) }));
    closeAdd();
  };

  const removeRow = (id: string) => {
    setRows((current) => current.filter((r) => r.id !== id));
    setTexts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  };

  const toggleThreshold = (threshold: number) => {
    setThresholds((current) =>
      current.includes(threshold) ? current.filter((t) => t !== threshold) : [...current, threshold].sort((a, b) => a - b),
    );
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({ items: draftItems, overallMonthlyAmount: overall, savingsGoal: goal, alertsEnabled, alertThresholds: thresholds });
    onClose();
  };

  const monthName = MONTH_NAMES[getItalyMonth(now) - 1].toLowerCase();
  const checkTone = validation.valid ? 'text-muted-foreground' : 'text-destructive';

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      eyebrow="Cashflow"
      title="Tetto e budget"
      reading={`Valgono da ${monthName} in poi.`}
      width="lg"
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button variant="outline" className="h-11 desktop:h-9" onClick={onClose}>
            Annulla
          </Button>
          <Button className="h-11 desktop:h-9" onClick={handleSave} disabled={!canSave}>
            Salva
          </Button>
        </>
      }
    >
      <div ref={bodyRef} className="flex flex-col gap-6">
        <section aria-label="Tetto del mese" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className={TILE_EYEBROW_CLASS}>Tetto del mese</h3>
            <span className="text-[11px] text-muted-foreground">su tutte le spese, tranne quelle «fuori dal budget»</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="overall-budget" className="text-[13px]">
              Tetto (€)
            </Label>
            <Input
              id="overall-budget"
              type="number"
              inputMode="decimal"
              min={0}
              disabled={isDemo}
              value={overallText}
              onChange={(e) => setOverallText(e.target.value)}
              placeholder="Nessun tetto"
              className="h-11 w-full max-w-[240px] font-mono tabular-nums desktop:h-9"
              aria-invalid={overallInvalid || !validation.valid ? true : undefined}
            />
          </div>
        </section>

        <section aria-label="Obiettivo di risparmio" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className={TILE_EYEBROW_CLASS}>Obiettivo di risparmio</h3>
            <span className="text-[11px] text-muted-foreground">accanto a «Risparmio», in cima a Cashflow</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="savings-goal" className="text-[13px]">
              Ogni mese vorrei risparmiare (€)
            </Label>
            <Input
              id="savings-goal"
              type="number"
              inputMode="decimal"
              min={0}
              disabled={isDemo}
              value={goalText}
              onChange={(e) => setGoalText(e.target.value)}
              placeholder="Nessun obiettivo"
              className="h-11 w-full max-w-[240px] font-mono tabular-nums desktop:h-9"
              aria-invalid={goalInvalid ? true : undefined}
            />
          </div>
        </section>

        {retired.length > 0 && (
          <p className="text-[13px] leading-[1.45] text-foreground" data-retired-budgets="">
            {describeRetiredBudgets(retired)}
          </p>
        )}

        {SECTIONS.map((section) => {
          const sectionRows = orderSectionRows(draftItems, section.id, categories);
          const isAdding = adding === section.id;
          return (
            <section key={section.id} aria-label={section.title} className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className={TILE_EYEBROW_CLASS}>{section.title}</h3>
                <span className="text-[11px] text-muted-foreground">{section.hint}</span>
              </div>

              {sectionRows.length === 0 && !isAdding && <p className="text-[13px] text-muted-foreground">{section.empty}</p>}

              <ul className="flex flex-col divide-y divide-border">
                {sectionRows.map((item) => {
                  const label = budgetRowLabel(item);
                  const invalid = parseAmount(texts[item.id]) === null;
                  return (
                    <li key={item.id} data-row className="flex flex-col gap-1 py-1.5">
                      <div className="flex items-center gap-2">
                        <span className={cn('min-w-0 flex-1 truncate text-[13px]', item.scope === 'subcategory' && 'pl-4 text-muted-foreground')}>
                          {item.scope === 'subcategory' ? `› ${item.subCategoryName ?? ''}` : label}
                        </span>
                        <Input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          disabled={isDemo}
                          value={texts[item.id] ?? ''}
                          data-amount-for={item.id}
                          onChange={(e) => setTexts((current) => ({ ...current, [item.id]: e.target.value }))}
                          aria-label={`Importo ${item.kind === 'income' ? 'atteso' : section.unit} di ${label}`}
                          aria-invalid={invalid ? true : undefined}
                          className="h-11 w-28 shrink-0 text-right font-mono tabular-nums desktop:h-9"
                        />
                        <span className="w-4 shrink-0 text-[12px] text-muted-foreground" aria-hidden="true">
                          €
                        </span>
                        <BudgetDeleteButton
                          label={label}
                          kind={item.kind}
                          disabled={isDemo}
                          onDelete={() => removeRow(item.id)}
                          announce={setAnnouncement}
                          onArmedChange={(armed) => setArmedId((current) => (armed ? item.id : current === item.id ? null : current))}
                          variant="icon"
                        />
                      </div>
                      {armedId === item.id && (
                        <p className="text-[11px] text-destructive">
                          {item.kind === 'income'
                            ? `Eliminando, l'obiettivo di ${label} sparisce; le entrate restano.`
                            : `Eliminando, il budget di ${label} sparisce; le spese restano.`}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>

              {isAdding ? (
                <div className="flex flex-col gap-2 rounded-lg border border-border p-3" role="group" aria-label="Nuovo budget">
                  <Label htmlFor={`new-target-${section.id}`} className="text-[13px]">
                    {section.id === 'income' ? 'Categoria di entrata' : 'Cosa vuoi limitare'}
                  </Label>
                  <Select value={choiceKey} onValueChange={pickChoice}>
                    <SelectTrigger id={`new-target-${section.id}`} className="data-[size=default]:h-11 desktop:data-[size=default]:h-9">
                      <SelectValue placeholder="Scegli un tipo, una categoria o una sottocategoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {choices.length === 0 && <div className="px-2 py-1.5 text-sm text-muted-foreground">Ogni voce ha già un budget.</div>}
                      {(['Tipi', 'Categorie', 'Sottocategorie'] as const).map((group) => {
                        const inGroup = choices.filter((c) => c.group === group);
                        return inGroup.length === 0 ? null : (
                          <SelectGroup key={group}>
                            <SelectLabel>{group}</SelectLabel>
                            {inGroup.map((c) => (
                              <SelectItem key={c.key} value={c.key}>
                                {c.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`new-amount-${section.id}`} className="text-[13px]">
                        Importo {section.id === 'annual' ? 'annuale' : 'mensile'} (€)
                      </Label>
                      <Input
                        id={`new-amount-${section.id}`}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        value={newAmount}
                        onChange={(e) => setNewAmount(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitAdd();
                          }
                        }}
                        placeholder="0"
                        className="h-11 w-36 font-mono tabular-nums desktop:h-9"
                      />
                    </div>
                    <Button className="h-11 desktop:h-9" onClick={commitAdd} disabled={!canAddRow}>
                      Aggiungi
                    </Button>
                    <Button variant="ghost" className="h-11 desktop:h-9" onClick={closeAdd}>
                      Chiudi
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" className="h-11 self-start desktop:h-9" onClick={() => openAdd(section.id)} disabled={isDemo}>
                  <Plus className="h-4 w-4" />
                  Aggiungi un budget
                </Button>
              )}

              {section.id === 'monthly' && (
                <NarrativeText
                  segments={describeBudgetWindowCheck(validation)}
                  className={cn('border-t border-border pt-3 text-[12px] leading-[1.45]', checkTone)}
                />
              )}
            </section>
          );
        })}

        <section aria-label="Avvisi soglia" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className={TILE_EYEBROW_CLASS}>Avvisi soglia</h3>
            <span className="text-[11px] text-muted-foreground">qui e nell&apos;email mensile</span>
          </div>
          <NarrativeText segments={ALERTS_SETTING_READING} className="text-[13px] leading-[1.45] text-foreground" />
          {/* The label is the switch's 44px target on touch: it toggles through `htmlFor`. */}
          <div className="flex min-h-11 items-center justify-between gap-3 desktop:min-h-0">
            <Label htmlFor="alerts-enabled" className="flex min-h-11 flex-1 cursor-pointer items-center text-[13px] desktop:min-h-0">
              Avvisi attivi
            </Label>
            <Switch id="alerts-enabled" checked={alertsEnabled} disabled={isDemo} onCheckedChange={setAlertsEnabled} />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Soglie di avviso">
            {DEFAULT_ALERT_THRESHOLDS.map((t) => {
              const active = thresholds.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  disabled={isDemo || !alertsEnabled}
                  onClick={() => toggleThreshold(t)}
                  className={cn(
                    'h-11 min-w-11 rounded-full border px-3.5 font-mono text-[12px] tabular-nums transition-colors disabled:opacity-50 desktop:h-8 desktop:min-w-0 desktop:px-3',
                    active ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground',
                  )}
                >
                  {t}%
                </button>
              );
            })}
          </div>
          <NarrativeText segments={ALERTS_SETTING_FOOTER} className="text-[11px] leading-[1.45] text-muted-foreground" />
        </section>

        <span role="status" aria-live="polite" className="sr-only">
          {announcement}
        </span>
      </div>
    </ResponsiveModal>
  );
}
