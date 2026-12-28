'use client';

/**
 * ExpenseDialog / ExpenseDrawer Component
 *
 * Two-step form for creating cashflow entries, single-step for editing them.
 *
 * Step 1 — type picker (create mode only), the same shape as `AssetDialog`'s: the type decides
 * which categories exist, which accounts are asked for and whether the row moves one balance or
 * two, so asking for it first turns a form with five conditional shapes into five plain forms.
 * Edit mode skips it: the type of a saved row is changed from inside the form, where the notice
 * explaining what the change does to the balances lives.
 *
 * Step 2 — the form itself:
 *   - Type: a "Cambia tipo" back link in create mode; the Select in edit mode (all five types are
 *     selectable there — onSubmit reconciles balances from BOTH the old and the new type's shape)
 *   - Primary fields: Importo + Data, Categoria, Sottocategoria, Note, Conto Collegato — and, on a
 *     transfer, «Commissione»: a fee typed there becomes a spending row of its own, linked to the
 *     transfer (lib/utils/transferFee.ts); on a debt, «Riduce il debito di»: the property whose
 *     mortgage the instalment repays, by its principal, on its date (lib/utils/mortgageRepayment.ts)
 *   - "Impostazioni avanzate" Collapsible: Centro di Costo, Link, Acquisto Rateale, Ricorrenza Mensile
 *
 * Advanced section auto-expands when editing a record with advanced data set.
 * On mobile (<=768 px): vaul Drawer bottom sheet with drag-to-dismiss.
 * On desktop: Dialog modal.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useForm, useFormState, Controller, useWatch, type FieldErrors, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import {
  Expense,
  ExpenseFormData,
  ExpenseType,
  EXPENSE_TYPE_LABELS,
  ExpenseCategory,
  RecurrenceFrequency,
} from '@/types/expenses';
import type { ExternalPortfolio } from '@/types/externalPortfolios';
import { PaymentField } from '@/components/external-portfolios/PaymentField';
import { fromPaymentChoice, NO_PAYMENT, suggestPaymentChoice, toPaymentChoice } from '@/lib/utils/externalPaymentChoice';
import { CostCenter } from '@/types/costCenters';
import { resolveCostCenterColor } from '@/lib/utils/costCenterColors';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { useExternalPortfolios } from '@/lib/hooks/useExternalPortfolios';
import { useCostCenters } from '@/lib/hooks/useCostCenters';
import { useAssets } from '@/lib/hooks/useAssets';
import { useSettings } from '@/lib/hooks/useSettings';
import { useExpenseCategories } from '@/lib/hooks/useExpenses';
import { Skeleton } from '@/components/ui/skeleton';
import { Asset, FamilyMember } from '@/types/assets';
import { createExpenseSettledOnDate, getFeeOf, saveExpenseFee, moveProvision, releaseProvision, startSeriesFromRow, updateExpense, type ExpenseFee } from '@/lib/services/expenseService';
import { setSeriesDebitCheck } from '@/lib/services/recurringReminderService';
import { describeRenewed, reminderName, selectDebitChecks } from '@/lib/utils/recurringReminders';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { applyDebtRepaymentEdit, applyDebtRepayments } from '@/lib/services/debtRepaymentService';
import { debtBalanceOf, isRepayableDebt, splitInstalment } from '@/lib/utils/mortgageRepayment';
import { applyBalanceEffects } from '@/lib/services/cashBalanceReconciliation';
import { editBalanceEffects } from '@/lib/utils/cashSettlement';
import {
  describeExpenseFeeNote,
  expenseFeeCategoryLabel,
  isFeeRow,
  normalizeExpenseFee,
  planExpenseFee,
  resolveExpenseFeeCategory,
  type ExpenseFeeSettings,
} from '@/lib/utils/expenseFee';
import Link from 'next/link';
import { ensureTransferCategory } from '@/lib/services/expenseCategoryService';
import { resolveEquivalentCategory } from '@/lib/utils/expenseCategoryMatching';
import { queryKeys } from '@/lib/query/queryKeys';
import { deleteField } from 'firebase/firestore';
import { CategoryManagementDialog } from '@/components/expenses/CategoryManagementDialog';
import { JarMovementForm } from '@/components/savings-jars/JarMovementForm';
import { useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { JARS_READING } from '@/lib/utils/savingsJars';
import type { JarMovementKind } from '@/types/savingsJars';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableCombobox, type ComboboxOption } from '@/components/ui/searchable-combobox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Switch } from '@/components/ui/switch';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  ChevronDown,
  ChevronLeft,
  ArrowLeftRight,
  CreditCard,
  ShoppingCart,
  Tag,
  TrendingUp,
  type LucideIcon,
  CalendarClock,
  PiggyBank,
} from 'lucide-react';
import { getLazyIcon } from '@/components/expenses/IconPickerPopover';
import { formatCurrency } from '@/lib/utils/formatters';
import {
  buildRecurrenceDates,
  canStartSeries,
  canTypeRecur,
  DEFAULT_RECURRENCE_COUNT,
  DEFAULT_RECURRENCE_FREQUENCY,
  MAX_RECURRENCE_OCCURRENCES,
  RECURRENCE_FREQUENCY_LABELS,
  resolveRecurrenceFrequency,
} from '@/lib/utils/recurrenceDates';
import {
  describeExpenseIntent,
  describeFormRefusal,
  describeDebtRepaymentField,
  describeModalStatus,
  describeExpenseFeeField,
  describeWriteError,
  EXPENSE_TYPE_PICKER_READING,
  EXPENSE_FEE_NEEDS_CATEGORY,
  EXPENSE_FEE_READING,
  EXPENSE_FEE_UNREAD,
  EXPENSE_BUDGET_EXCLUSION_LABEL,
  EXPENSE_BUDGET_EXCLUSION_HINT,
  EXPENSE_BUDGET_EXCLUSION_SERIES_HINT,
  type ModalStatus,
} from '@/lib/utils/dialogNarrative';
import { cn } from '@/lib/utils';
import { useProvisions } from '@/lib/hooks/useProvisions';
import { applyProvisions, availableFor } from '@/lib/utils/provisions';
import { PROVISION_LABEL, PROVISION_TYPE_DESCRIPTION, describeAccrualIntent } from '@/lib/utils/provisionNarrative';
import { ProvisionUseBlock, type LeftoverChoice } from '@/components/expenses/ProvisionUseBlock';


// ---------------------------------------------------------------------------
// Schema (unchanged)
// ---------------------------------------------------------------------------

const expenseSchema = z
  .object({
    type: z.enum(['variable', 'debt', 'income', 'transfer']),
    categoryId: z.string().min(1, "Categoria è obbligatoria"),
    subCategoryId: z.string().optional(),
    // Optional here, required by the superRefine below — an instalment plan states its cost in
    // its own fields («Importo totale»), and this one is neither read nor saved for it.
    amount: z.number({ error: "L'importo è obbligatorio" }).positive("L'importo deve essere positivo").optional(),
    currency: z.string().min(1, "Valuta è obbligatoria"),
    date: z.date(),
    notes: z.string().optional(),
    link: z.string().url({ message: 'Inserisci un URL valido' }).optional().or(z.literal('')),
    isRecurring: z.boolean().optional(),
    recurringFrequency: z.enum(['monthly', 'yearly']).optional(),
    recurringDay: z.number({ error: 'Inserisci il giorno del mese' }).min(1, 'Un giorno tra 1 e 31').max(31, 'Un giorno tra 1 e 31').optional(),
    recurringCount: z.number({ error: 'Inserisci quante volte si ripete' }).min(1, 'Inserisci almeno 1').optional(),
    isInstallment: z.boolean().optional(),
    installmentMode: z.enum(['auto', 'manual']).optional(),
    installmentCount: z.number({ error: 'Inserisci il numero di rate' }).min(2, 'Almeno 2 rate').max(60, 'Al massimo 60 rate').optional(),
    installmentTotalAmount: z.number({ error: "L'importo totale è obbligatorio" }).positive("L'importo totale deve essere positivo").optional(),
    installmentAmounts: z.array(z.number({ error: 'Inserisci ogni rata' })).optional(),
    installmentStartDate: z.date().optional(),
    linkedCashAssetId: z.string().optional(),
    transferCashAssetId: z.string().optional(),
    // The row's fee (lib/utils/expenseFee.ts). Empty reads as NaN through `valueAsNumber`,
    // which means «no fee», like zero — `normalizeExpenseFee` decides.
    fee: z.number().nonnegative('La commissione non può essere negativa').optional().or(z.nan()),
    // A debt row's loan (lib/utils/mortgageRepayment.ts); '__none__' = none, like the accounts.
    debtAssetId: z.string().optional(),
    // «Estinzione anticipata»: the whole amount is principal (lib/utils/mortgageRepayment.ts).
    isDebtPayoff: z.boolean().optional(),
    // «Fuori dal budget»: Budget skips the row, every other total keeps it (types/expenses.ts).
    excludeFromBudget: z.boolean().optional(),
    // «Versamento per» (lib/utils/externalPaymentChoice.ts); absent = never touched, so it follows the category.
    externalPayment: z.string().optional(),
    // «Chiedimi se è arrivato» (doc/promemoria-ricorrenze § 5.7): on unless switched off.
    askDebitCheck: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.isInstallment) {
        if (!data.installmentCount || data.installmentCount < 2) return false;
        if (!data.installmentTotalAmount) return false;
        if (
          data.installmentMode === 'manual' &&
          data.installmentAmounts?.length !== data.installmentCount
        )
          return false;
      }
      return true;
    },
    { message: 'Campi rate incompleti o non validi' }
  )
  .superRefine((data, ctx) => {
    // The cost of the thing is declared ONCE. Without an instalment plan that place is this
    // field; with one it is «Importo totale», and this field is hidden rather than asked for
    // and ignored (it used to be required and then overwritten by the plan).
    if (!data.isInstallment && (data.amount === undefined || Number.isNaN(data.amount))) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: "L'importo è obbligatorio" });
    }
  })
  .superRefine((data, ctx) => {
    // A transfer IS the pair of accounts: the two labels carried an asterisk the schema did
    // not honour (doc/guide/dialog.md § Two-Step Create Dialogs, «a marker on a label is a claim the validation has to honour»),
    // so a transfer saved without them moved no money and nothing said so (2026-09-13). The
    // Select stores the `__none__` sentinel, which counts as empty here.
    if (data.type !== 'transfer') return;
    const origin = data.linkedCashAssetId && data.linkedCashAssetId !== '__none__' ? data.linkedCashAssetId : null;
    const destination = data.transferCashAssetId && data.transferCashAssetId !== '__none__' ? data.transferCashAssetId : null;
    if (!origin) ctx.addIssue({ code: 'custom', path: ['linkedCashAssetId'], message: 'Scegli il conto di origine' });
    if (!destination) ctx.addIssue({ code: 'custom', path: ['transferCashAssetId'], message: 'Scegli il conto o l’immobile di destinazione' });
    if (origin && destination && origin === destination) {
      ctx.addIssue({ code: 'custom', path: ['transferCashAssetId'], message: 'Origine e destinazione devono essere due conti diversi' });
    }
  })
  .superRefine((data, ctx) => {
    // The ceiling depends on the cadence, so it cannot live on the field's own schema, and
    // the message has to name the cadence's own unit — which is why this is a superRefine
    // and not a second .refine (whose params must be a literal in zod 4).
    // 360 monthly occurrences and 40 yearly ones both stay under the 500-operation limit of
    // the writeBatch that creates the series, and of the one that deletes it.
    if (!data.isRecurring || !data.recurringCount) return;
    const frequency = data.recurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
    const max = MAX_RECURRENCE_OCCURRENCES[frequency];
    if (data.recurringCount > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurringCount'],
        message: `Massimo ${max} ${frequency === 'yearly' ? 'anni' : 'mesi'}`,
      });
    }
  });

type ExpenseFormValues = z.infer<typeof expenseSchema>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Sentence case, like every other title in the app: a modal title is a sentence about an act,
// not a headline in a newspaper.
const CREATE_TITLES: Record<ExpenseType, string> = {
  variable: 'Nuova spesa',
  debt: 'Nuovo debito',
  income: 'Nuova entrata',
  transfer: 'Nuovo trasferimento',
};

const EDIT_TITLES: Record<ExpenseType, string> = {
  variable: 'Modifica spesa',
  debt: 'Modifica debito',
  income: 'Modifica entrata',
  transfer: 'Modifica trasferimento',
};

/**
 * One entry per `ExpenseType`, shared by the step-1 picker cards and the edit-mode Select.
 * `Icon` is the component, not a rendered node: the two surfaces need different sizes.
 */
interface TypeOption {
  value: ExpenseType;
  label: string;
  description: string;
  Icon: LucideIcon;
}

const TYPE_OPTIONS: TypeOption[] = [
  { value: 'variable', label: 'Spesa', description: 'Affitto, bollette, supermercato, svago', Icon: ShoppingCart },
  { value: 'debt', label: 'Debito / rata', description: 'Mutuo, prestito, finanziamento ricorrente', Icon: CreditCard },
  { value: 'income', label: 'Entrata', description: 'Stipendio, bonus, dividendi, rimborsi', Icon: TrendingUp },
  { value: 'transfer', label: 'Trasferimento', description: 'Sposta denaro tra conti', Icon: ArrowLeftRight },
];

/**
 * Options of the cadence pill. Module-level: SegmentedPill animates its indicator with a
 * Framer `layoutId`, and a new array identity on every render is exactly what makes such an
 * indicator flicker on unrelated state changes.
 */
const RECURRENCE_FREQUENCY_OPTIONS = [
  { value: 'monthly' as const, label: RECURRENCE_FREQUENCY_LABELS.monthly },
  { value: 'yearly' as const, label: RECURRENCE_FREQUENCY_LABELS.yearly },
];

function isAdvancedPrePopulated(expense: Expense | null | undefined): boolean {
  if (!expense) return false;
  return !!(expense.costCenterId || expense.link);
}

// ---------------------------------------------------------------------------
// DebitCheckRow — the switch «Chiedimi se è arrivato» (doc/promemoria-ricorrenze § 5.7)
// ---------------------------------------------------------------------------

interface DebitCheckRowProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  hint: string;
}

/** The ONE row of the switch, in the creation blocks (Ricorrenza, Rate) and in the edit block «Serie». */
function DebitCheckRow({ checked, onCheckedChange, hint }: Readonly<DebitCheckRowProps>) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="space-y-0.5 min-w-0">
        <Label htmlFor="askDebitCheck" className="text-sm font-medium cursor-pointer">
          Chiedimi se è arrivato
        </Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id="askDebitCheck" checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

const DEBIT_CHECK_CREATE_HINT = 'Il giorno di ogni addebito Cashflow ti chiede di controllarlo.';
const DEBIT_CHECK_EDIT_HINT = 'Vale per tutta la serie.';

/** «Ricorrenza mensile · 12 voci», «Rate · 6 voci»: what the edit block says the series is. */
function describeSeries(expense: Expense): string {
  if (expense.isInstallment) {
    return expense.installmentTotal ? `Rate · ${expense.installmentTotal} voci` : 'Rate';
  }
  const cadence = resolveRecurrenceFrequency(expense.recurringFrequency) === 'yearly' ? 'annuale' : 'mensile';
  return expense.recurringTerm ? `Ricorrenza ${cadence} · ${expense.recurringTerm} voci` : `Ricorrenza ${cadence}`;
}

// ---------------------------------------------------------------------------
// InstallmentPreview — module-level component (never defined inside render)
// ---------------------------------------------------------------------------

interface InstallmentPreviewProps {
  total: number;
  count: number;
}

function InstallmentPreview({ total, count }: Readonly<InstallmentPreviewProps>) {
  const base = Math.floor((total / count) * 100) / 100;
  const remainder = total - base * count;
  const last = base + remainder;
  if (Math.abs(remainder) < 0.01) {
    return (
      <p className="text-sm text-foreground/80">
        {count} rate da {formatCurrency(base)}
      </p>
    );
  }
  return (
    <p className="text-sm text-foreground/80">
      {count - 1} rate da {formatCurrency(base)} + 1 rata da {formatCurrency(last)}
    </p>
  );
}

function calculateInstallmentDate(startDate: Date, monthOffset: number): Date {
  const date = new Date(startDate);
  date.setMonth(date.getMonth() + monthOffset);
  return date;
}

// ---------------------------------------------------------------------------
// ExpenseTypePicker — step 1 of the create flow
// ---------------------------------------------------------------------------

interface ExpenseTypePickerProps {
  /** The form's current type, so the picker can be re-opened on the choice already made. */
  selectedType: ExpenseType;
  /** The accantonamento was picked: a spending row of its own kind (lib/utils/provisions.ts). */
  accrualSelected: boolean;
  onSelect: (type: ExpenseType, accrual: boolean) => void;
  onSelectJar: () => void;
}

const JAR_FORM_ID = 'expense-jar-form';
const INCOME_JAR_OPTIONS = [
  { value: 'counted', label: 'Nelle entrate' },
  { value: 'jar', label: 'Nel salvadanaio' },
] as const;
const SPENDING_JAR_OPTIONS = [
  { value: 'counted', label: 'Nelle spese' },
  { value: 'jar', label: 'Dal salvadanaio' },
] as const;

/** The picker's cards: the stored types, and the accantonamento after «Spesa» (it is stored as one). */
const PICKER_OPTIONS: (TypeOption & { accrual: boolean; jar?: true })[] = [
  ...TYPE_OPTIONS.map((option) => ({ ...option, accrual: false })),
  { value: 'variable', label: PROVISION_LABEL, description: PROVISION_TYPE_DESCRIPTION, Icon: CalendarClock, accrual: true },
  { value: 'income', label: 'Salvadanaio', description: 'Soldi messi via, fuori da entrate, spese e patrimonio', Icon: PiggyBank, accrual: false, jar: true },
];

/**
 * Card picker over the five expense types.
 *
 * `role="radiogroup"` / `role="radio"` exposes the mutually exclusive choice to screen readers;
 * `aria-checked` reflects the form default (variable) until the user picks, exactly as
 * `AssetDialog`'s picker does. One column on a phone, two from `sm:` up — five cards means the
 * last one spans both columns rather than leaving a hole in the grid.
 */
function ExpenseTypePicker({ selectedType, accrualSelected, onSelect, onSelectJar }: Readonly<ExpenseTypePickerProps>) {
  return (
    // No introductory paragraph: the modal's reading line already says what the type decides,
    // and a second copy of it a row below is the same job done twice.
    <div>
      <div
        role="radiogroup"
        aria-label="Tipo di voce"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        {PICKER_OPTIONS.map(({ value, label, description, Icon, accrual, jar }, index) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={!jar && selectedType === value && accrual === accrualSelected}
            onClick={() => (jar ? onSelectJar() : onSelect(value, accrual))}
            className={cn(
              'flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-left',
              'transition-colors duration-150 ease-out hover:bg-muted/40 hover:border-primary/30',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              index === PICKER_OPTIONS.length - 1 &&
                PICKER_OPTIONS.length % 2 !== 0 &&
                'sm:col-span-2'
            )}
          >
            <Icon className="h-5 w-5 mt-0.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{label}</p>
              <p className="text-xs text-muted-foreground leading-snug mt-0.5">{description}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/**
 * The row a save produced, as the readers will hand it out once the refetch lands: on a creation
 * the first parent written (a series hands its first occurrence), on an edit the row as
 * `updateExpense` wrote it. A host that wants to show the row at once (Tracciamento's «+» on a
 * phone, 2026-10-12) needs the row and not the id alone: its list in the closure precedes the
 * refetch, and whether the row is in the period or passes the filters is read off the row.
 */
export interface SavedExpense {
  id: string;
  row: Expense;
}

/** What the tile «Da controllare» hands the dialog to renew a series with changes. */
export interface RenewalRequest {
  seriesId: string;
  template: Expense;
  term: number;
  startDate: Date;
}

interface ExpenseDialogProps {
  open: boolean;
  onClose: () => void;
  expense?: Expense | null;
  /**
   * «Rinnova con modifiche» (doc/promemoria-ricorrenze § 5.5): open in CREATION with a recurring series'
   * last row as the template, the dates from `startDate`, `term` occurrences, and every row written into
   * the series `seriesId`. Rates and a single row are not offered.
   */
  renewalOf?: RenewalRequest | null;
  /** After the write and its balances, before the close; `saved` is the row (never `null` today — the type leaves room for a save that writes none). */
  onSuccess?: (saved: SavedExpense | null) => void;
  /**
   * The control the focus goes back to when the modal closes, where the opener never held it
   * (doc/guide/dialog.md): the row just saved on a phone, which the host's feed mounts.
   */
  returnFocusTo?: RefObject<HTMLElement | null>;
}

// ---------------------------------------------------------------------------
// FormBodyProps — shared between Dialog and Drawer renders
// ---------------------------------------------------------------------------

interface FormBodyProps {
  form: UseFormReturn<ExpenseFormValues>;
  onSubmit: (data: ExpenseFormValues) => Promise<void>;
  /** The refusal: names the fields in the reading line and brings the first into view. */
  onInvalid: (errors: FieldErrors<ExpenseFormValues>) => void;
  selectedType: ExpenseType;
  selectedCategoryId: string | undefined;
  watchedSubCategoryId: string | undefined;
  watchedLinkedCashAssetId: string | undefined;
  watchedTransferCashAssetId: string | undefined;
  watchedIsInstallment: boolean | undefined;
  watchedInstallmentCount: number | undefined;
  watchedInstallmentTotalAmount: number | undefined;
  watchedInstallmentStartDate: Date | undefined;
  watchedInstallmentAmounts: number[] | undefined;
  selectedIsRecurring: boolean | undefined;
  selectedRecurringFrequency: RecurrenceFrequency | undefined;
  /** One sentence naming how many rows the series will create and over which span, or null. */
  recurrencePreview: string | null;
  expense: Expense | null | undefined;
  loadingCategories: boolean;
  cashAssets: Asset[];
  costCenters: CostCenter[];
  costCentersEnabled: boolean;
  selectedCostCenterId: string;
  setSelectedCostCenterId: (id: string) => void;
  /** Cashflow › Divisione is on AND the household has someone to attribute a row to. */
  splitEnabled: boolean;
  /** The portfolios outside the wealth this row could feed; empty = the field is not drawn. */
  paymentPortfolios: readonly ExternalPortfolio[];
  paymentChoice: string;
  familyMembers: FamilyMember[];
  /** '' means «in comune» — the default, and what every row written before this feature is. */
  personalMemberId: string;
  setPersonalMemberId: (id: string) => void;
  availableCategories: ComboboxOption[];
  availableSubCategories: ComboboxOption[];
  onCreateCategory: (name: string) => void;
  onCreateSubCategory: (name: string) => void;
  /** The row is an accantonamento: no account, fee, recurrence or instalments (lib/utils/provisions.ts). */
  isAccrual: boolean;
  /** «Per quando», 'YYYY-MM' or ''. */
  provisionDue: string;
  setProvisionDue: (month: string) => void;
  /** «Usa un accantonamento», or null when the category has none open. */
  provisionBlock: ReactNode;
  /** «Nelle entrate · Nel salvadanaio»; null where the row cannot be a salvadanaio's. */
  jarChoice: ReactNode;
  /** The saved row uses an accantonamento: its type is settled until it lets go of it. */
  typeLocked: boolean;
  /** Re-points the category selection when the type changes. */
  onTypeChange: (type: ExpenseType) => void;
  /**
   * Returns to the step-1 type picker. Present in create mode ONLY — its absence is what tells
   * the body to render the type `Select` instead, so the two are never on screen together.
   */
  onBackToTypePicker?: () => void;
  /** What changing the type will do to this row, or null when it has not changed. */
  typeChangeNotice: string | null;
  /** «Commissione» can be typed: a category to land in, and the saved fee was read. */
  feeEnabled: boolean;
  /** The line under «Commissione»; null when no category is chosen (the link to Impostazioni shows). */
  feeHint: string | null;
  /** The row being edited IS a fee (it names the row it was charged for): it takes no fee of its own. */
  isFeeRowEdit: boolean;
  /** Where a transfer can land: the cash accounts, then the properties whose value lives in `quantity` (a deposit on a house). */
  transferDestinations: { accounts: Asset[]; properties: Asset[] };
  /** Loans a debt row can repay (`isRepayableDebt`, plus the one the row already names). */
  loans: Asset[];
  watchedDebtAssetId: string | undefined;
  watchedIsDebtPayoff: boolean | undefined;
  /** «Fuori dal budget» (types/expenses.ts): offered on spending types only. */
  watchedExcludeFromBudget: boolean | undefined;
  watchedAskDebitCheck: boolean | undefined;
  /** The dialog renews a series (`renewalOf`): rates and the recurrence switch are not offered. */
  isRenewal: boolean;
  /** The edited row belongs to no series and can become the first of one (`canStartSeries`). */
  canStart: boolean;
  /** The line under «Riduce il debito di»: principal vs interest of this instalment, on today's debt. */
  debtRepaymentHint: string;
  advancedOpen: boolean;
  setAdvancedOpen: (v: boolean) => void;
}

// ---------------------------------------------------------------------------
// ExpenseFormBody — shared form body, module-level to prevent remounts
// ---------------------------------------------------------------------------

function ExpenseFormBody({
  form,
  onSubmit,
  onInvalid,
  selectedType,
  selectedCategoryId,
  watchedSubCategoryId,
  watchedLinkedCashAssetId,
  watchedTransferCashAssetId,
  watchedIsInstallment,
  watchedInstallmentCount,
  watchedInstallmentTotalAmount,
  watchedInstallmentStartDate,
  watchedInstallmentAmounts,
  selectedIsRecurring,
  selectedRecurringFrequency,
  recurrencePreview,
  expense,
  loadingCategories,
  cashAssets,
  costCenters,
  costCentersEnabled,
  selectedCostCenterId,
  setSelectedCostCenterId,
  splitEnabled,
  paymentPortfolios,
  paymentChoice,
  familyMembers,
  personalMemberId,
  setPersonalMemberId,
  availableCategories,
  availableSubCategories,
  onCreateCategory,
  onCreateSubCategory,
  isAccrual,
  provisionDue,
  setProvisionDue,
  provisionBlock,
  jarChoice,
  typeLocked,
  onTypeChange,
  onBackToTypePicker,
  typeChangeNotice,
  feeEnabled,
  feeHint,
  isFeeRowEdit,
  transferDestinations,
  loans,
  watchedDebtAssetId,
  watchedIsDebtPayoff,
  watchedExcludeFromBudget,
  watchedAskDebitCheck,
  isRenewal,
  canStart,
  debtRepaymentHint,
  advancedOpen,
  setAdvancedOpen,
}: Readonly<FormBodyProps>) {
  const { register, control, handleSubmit, setValue, getValues } = form;
  // Subscribed HERE, not read off `form.formState`: `form` is the same object on every render, so
  // under the React Compiler the parent hands down unchanged props and this body would never
  // re-render to show a field's error (seen in e2e/cashflow.tracciamento.spec.ts, 2026-10-05).
  const { errors } = useFormState({ control });
  const chartColors = useChartColors();
  // An archived center is closed: it takes no new expense. The one this expense is ALREADY
  // linked to stays listed, or opening an old row would show «Nessun centro» and unlink it on save.
  const linkableCostCenters = costCenters.filter((center) => !center.archivedAt || center.id === selectedCostCenterId);
  const recurringFrequency = selectedRecurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
  return (
    <form id="expense-form" onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-5">

      {/* ---- Tipo di voce ----
           Create mode reached this form through the step-1 picker, so the type is already
           settled and the control here would be a second way to do the same thing: a back
           link to the picker instead. Edit mode keeps the Select — it is the only place a
           saved row can change type, and `typeChangeNotice` below explains the consequences. */}
      {onBackToTypePicker ? (
        <button
          type="button"
          onClick={onBackToTypePicker}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors duration-150"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Cambia tipo
        </button>
      ) : isAccrual ? null : (
        <div className="space-y-2">
          <Label htmlFor="type">Tipo di voce</Label>
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <Select
                value={field.value}
                disabled={typeLocked}
                onValueChange={(value: ExpenseType) => {
                  field.onChange(value);
                  onTypeChange(value);
                  if (!canTypeRecur(value)) {
                    setValue('isRecurring', false);
                  }
                }}
              >
                <SelectTrigger id="type" aria-label="Tipo di voce da registrare">
                  <span className={cn(!field.value && 'text-muted-foreground')}>
                    {field.value
                      ? EXPENSE_TYPE_LABELS[field.value as ExpenseType]
                      : 'Seleziona tipo'}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <div className="flex flex-col gap-0.5 py-0.5">
                        <span className="font-medium flex items-center gap-1.5">
                          <option.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {option.label}
                        </span>
                        <span className="text-xs text-muted-foreground font-normal">{option.description}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {typeLocked && (
            <p className="text-xs text-muted-foreground">Usa un accantonamento: per cambiare tipo, prima toglilo e salva.</p>
          )}
          {typeChangeNotice && (
            <p className="text-xs text-warning-foreground">{typeChangeNotice}</p>
          )}
        </div>
      )}

      {jarChoice}

      {/* ---- Importo + Data ----
           With «Acquisto rateale» on, the plan declares the cost («Importo totale») and this
           field is HIDDEN: it used to be required and then silently overwritten by the plan,
           so typing 100 here and 600 there saved 600 without a word. The date then takes the
           whole row. The toggle is creation-only, so an existing instalment row still edits
           its own amount here. */}
      <div className={cn('grid grid-cols-1 gap-4', !watchedIsInstallment && 'sm:grid-cols-2')}>
        {!watchedIsInstallment && (
          <div className="space-y-2 min-w-0">
            <Label htmlFor="amount">Importo (euro) *</Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              min="0"
              placeholder="0,00"
              {...register('amount', { valueAsNumber: true })}
              aria-invalid={errors.amount ? true : undefined}
              className={errors.amount ? 'border-destructive' : ''}
            />
            {selectedType !== 'income' && selectedType !== 'transfer' && (
              <p className="text-xs text-muted-foreground">Salvato come negativo</p>
            )}
            {errors.amount && (
              <p className="text-sm text-destructive">{errors.amount.message}</p>
            )}
          </div>
        )}

        <div className="space-y-2 min-w-0">
          <Label htmlFor="date">Data *</Label>
          <Controller
            control={control}
            name="date"
            render={({ field }) => (
              <DateField
                id="date"
                aria-invalid={!!errors.date}
                value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                onChange={(iso) => {
                  if (!iso) return;
                  const date = new Date(iso + 'T00:00:00');
                  if (!Number.isNaN(date.getTime())) field.onChange(date);
                }}
                onBlur={field.onBlur}
              />
            )}
          />
        </div>
      </div>

      {/* ---- Categoria + Sottocategoria ---- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="categoryId">Categoria *</Label>
          {loadingCategories ? (
            <Skeleton className="h-9 rounded-md" />
          ) : (
            <>
              <SearchableCombobox
                id="categoryId"
                options={availableCategories}
                value={selectedCategoryId || ''}
                onValueChange={(value) => {
                  setValue('categoryId', value);
                  setValue('subCategoryId', '');
                }}
                placeholder="Seleziona"
                searchPlaceholder="Cerca..."
                emptyMessage="Nessuna categoria disponibile"
                showBadge={false}
                onCreateOption={onCreateCategory}
                createOptionLabel="Aggiungi categoria"
              />
              {errors.categoryId && (
                <p className="text-sm text-destructive">{errors.categoryId.message}</p>
              )}
            </>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="subCategoryId">
            Sottocategoria <span className="text-muted-foreground font-normal">(opzionale)</span>
          </Label>
          <SearchableCombobox
            id="subCategoryId"
            options={availableSubCategories}
            value={watchedSubCategoryId || ''}
            onValueChange={(value) => setValue('subCategoryId', value || undefined)}
            placeholder={selectedCategoryId ? 'Seleziona' : 'Prima seleziona categoria'}
            searchPlaceholder="Cerca..."
            emptyMessage="Nessuna sottocategoria disponibile"
            showBadge={false}
            disabled={!selectedCategoryId}
            onCreateOption={selectedCategoryId ? onCreateSubCategory : undefined}
            createOptionLabel="Aggiungi sottocategoria"
          />
        </div>
      </div>

      {provisionBlock}

      {/* ---- Per quando: the month an accantonamento is expected to be spent in ---- */}
      {isAccrual && (
        <div className="space-y-2">
          <Label htmlFor="provisionDue">
            Per quando <span className="text-muted-foreground font-normal">(opzionale)</span>
          </Label>
          <DateField id="provisionDue" mode="month" value={provisionDue} onChange={setProvisionDue} aria-describedby="provisionDue-hint" />
          <p id="provisionDue-hint" className="text-xs text-muted-foreground">Il mese in cui aspetti la spesa: se passa, l’accantonamento te lo ricorda.</p>
        </div>
      )}

      {/* ---- Note ---- */}
      <div className="space-y-2">
        <Label htmlFor="notes">{isAccrual ? 'Nome' : 'Note / Descrizione'}</Label>
        <textarea
          id="notes"
          {...register('notes')}
          placeholder={isAccrual ? 'es. Polizza auto' : 'es. Spesa supermercato Conad'}
          className="w-full min-h-[72px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
        />
      </div>

      {/* ---- Conto collegato ---- */}
      {cashAssets.length > 0 && selectedType === 'transfer' ? (
        /* Transfer: dual-account selector (origin + destination) */
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="linkedCashAssetId">
              Conto di Origine *
            </Label>
            <Select
              value={watchedLinkedCashAssetId || '__none__'}
              onValueChange={(value) => setValue('linkedCashAssetId', value)}
            >
              <SelectTrigger
                id="linkedCashAssetId"
                aria-invalid={!!errors.linkedCashAssetId}
                aria-describedby={errors.linkedCashAssetId ? 'linkedCashAssetId-error' : undefined}
              >
                <SelectValue placeholder="Seleziona conto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Seleziona conto</SelectItem>
                {cashAssets.map((asset) => (
                  <SelectItem key={asset.id} value={asset.id}>
                    {asset.name} ({asset.currency})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.linkedCashAssetId && (
              <p id="linkedCashAssetId-error" role="alert" className="text-sm text-destructive">
                {errors.linkedCashAssetId.message}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="transferCashAssetId">
              Destinazione *
            </Label>
            <Select
              value={watchedTransferCashAssetId || '__none__'}
              onValueChange={(value) => setValue('transferCashAssetId', value)}
            >
              <SelectTrigger
                id="transferCashAssetId"
                aria-invalid={!!errors.transferCashAssetId}
                aria-describedby={errors.transferCashAssetId ? 'transferCashAssetId-error' : 'transferCashAssetId-hint'}
              >
                <SelectValue placeholder="Seleziona conto o immobile" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Seleziona conto o immobile</SelectItem>
                <SelectGroup>
                  <SelectLabel>Conti</SelectLabel>
                  {transferDestinations.accounts
                    .filter((a) => a.id !== watchedLinkedCashAssetId || watchedLinkedCashAssetId === '__none__')
                    .map((asset) => (
                      <SelectItem key={asset.id} value={asset.id}>
                        {asset.name} ({asset.currency})
                      </SelectItem>
                    ))}
                </SelectGroup>
                {/* A deposit on a house (2026-10-10): the money leaves the account and becomes value of the
                    property — net-zero, like any transfer. Only a property whose value lives in `quantity`
                    (price 1, as the form writes it) can take it; the pension fund has its own flow. */}
                {transferDestinations.properties.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Immobili</SelectLabel>
                    {transferDestinations.properties.map((asset) => (
                      <SelectItem key={asset.id} value={asset.id}>
                        {asset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {errors.transferCashAssetId && (
              <p id="transferCashAssetId-error" role="alert" className="text-sm text-destructive">
                {errors.transferCashAssetId.message}
              </p>
            )}
          </div>
          <p id="transferCashAssetId-hint" className="text-xs text-muted-foreground">
            {transferDestinations.properties.some((a) => a.id === watchedTransferCashAssetId)
              ? 'Il conto scende e il valore dell’immobile sale dello stesso importo alla data del trasferimento: una caparra o un acconto non è una spesa, è patrimonio che cambia forma.'
              : 'I due saldi si muovono alla data del trasferimento: subito se è oggi o passata, quel giorno se è futura.'}
          </p>
        </div>
      ) : selectedType === 'transfer' ? (
        /* No cash account at all: the schema refuses the transfer, so say why before the click. */
        <p role="alert" className="text-sm text-destructive">
          Un trasferimento sposta soldi tra due conti correnti: crea prima i conti in Patrimonio.
        </p>
      ) : cashAssets.length > 0 && !isAccrual ? (
        <div className="space-y-2">
          <Label htmlFor="linkedCashAssetId">
            {selectedType === 'income' ? 'Conto di Accredito' : 'Conto di Prelievo'}
            <span className="text-muted-foreground font-normal ml-1">(opzionale)</span>
          </Label>
          <Select
            value={watchedLinkedCashAssetId || '__none__'}
            onValueChange={(value) => setValue('linkedCashAssetId', value)}
          >
            <SelectTrigger id="linkedCashAssetId">
              <SelectValue placeholder="Nessun conto" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Nessun conto</SelectItem>
              {cashAssets.map((asset) => (
                <SelectItem key={asset.id} value={asset.id}>
                  {asset.name} ({asset.currency})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Il saldo si muove alla data della voce: subito se è oggi o passata, quel giorno se è futura; in una serie, ogni voce alla sua data.
          </p>
        </div>
      ) : null}

      {/* ---- Commissione: the bank's charge for this row, a spending row of its own
          (lib/utils/expenseFee.ts) in the category chosen in Impostazioni, on the row's account and
          date; on a series, one per occurrence. A fee row never takes a fee of its own. */}
      {cashAssets.length > 0 && !isFeeRowEdit && !isAccrual && (
        <div className="space-y-2">
          <Label htmlFor="fee">
            Commissione <span className="text-muted-foreground font-normal">(opzionale)</span>
          </Label>
          <Input
            id="fee"
            type="number"
            step="0.01"
            min="0"
            placeholder="0,00"
            disabled={!feeEnabled}
            aria-describedby="fee-hint"
            {...register('fee', { valueAsNumber: true })}
            aria-invalid={errors.fee ? true : undefined}
            className={errors.fee ? 'border-destructive' : ''}
          />
          {errors.fee && (
            <p role="alert" className="text-sm text-destructive">{errors.fee.message}</p>
          )}
          <p id="fee-hint" className="text-xs text-muted-foreground">
            {feeHint ?? (
              <>
                {EXPENSE_FEE_NEEDS_CATEGORY}{' '}
                <Link href="/dashboard/settings?tab=cashflow" className="underline underline-offset-2 hover:text-foreground">
                  Impostazioni › Cashflow
                </Link>
                .
              </>
            )}
          </p>
        </div>
      )}

      {/* ---- Prestito: the loan whose debt this instalment repays ----
          Only on a debt row, and only when a loan carries a debt: the principal of each
          occurrence lowers it on the row's own date (lib/utils/mortgageRepayment.ts). */}
      {selectedType === 'debt' && loans.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="debtAssetId">
              Riduce il debito di <span className="text-muted-foreground font-normal">(opzionale)</span>
            </Label>
            <Select value={watchedDebtAssetId || '__none__'} onValueChange={(value) => setValue('debtAssetId', value)}>
              <SelectTrigger id="debtAssetId" aria-describedby="debtAssetId-hint">
                <SelectValue placeholder="Nessun prestito" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Nessun prestito</SelectItem>
                {loans.map((asset) => (
                  <SelectItem key={asset.id} value={asset.id}>
                    {asset.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id="debtAssetId-hint" className="text-xs text-muted-foreground">
              {debtRepaymentHint}
            </p>
          </div>
          {/* An early repayment is one row, never a series: all principal, the costs on its fee. */}
          {watchedDebtAssetId && watchedDebtAssetId !== '__none__' && !selectedIsRecurring && !watchedIsInstallment && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                id="isDebtPayoff"
                className="h-4 w-4 rounded"
                checked={!!watchedIsDebtPayoff}
                onChange={(event) => setValue('isDebtPayoff', event.target.checked)}
              />
              <span>Estinzione anticipata (parziale o totale): tutto l&apos;importo riduce il debito</span>
            </label>
          )}
        </div>
      )}

      {/* ---- Fuori dal budget (owner, 2026-10-17) ----
          A spending row Budget must not count: a purchase made for someone else, refunded later.
          Spending types only — an income or a transfer is never in a budget's spending — and in
          the main body, since it is decided row by row; the hint says what stays (the cashflow)
          and what goes (the ceiling, the per-category budgets). On a series or an instalment plan
          every occurrence takes the same flag (lib/services/expenseService.ts). */}
      {selectedType !== 'income' && selectedType !== 'transfer' && (
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              id="excludeFromBudget"
              className="h-4 w-4 rounded"
              checked={!!watchedExcludeFromBudget}
              onChange={(event) => setValue('excludeFromBudget', event.target.checked)}
            />
            <span>{EXPENSE_BUDGET_EXCLUSION_LABEL}</span>
          </label>
          <p id="excludeFromBudget-hint" className="text-xs text-muted-foreground">
            {EXPENSE_BUDGET_EXCLUSION_HINT}
            {(selectedIsRecurring || watchedIsInstallment) && ` ${EXPENSE_BUDGET_EXCLUSION_SERIES_HINT}`}
          </p>
        </div>
      )}

      {/* ---- Versamento per: a portfolio outside the wealth (doc/portafogli § Fase 2) ---- */}
      {paymentPortfolios.length > 0 && (
        <PaymentField
          portfolios={paymentPortfolios}
          value={paymentChoice}
          onChange={(value) => setValue('externalPayment', value)}
          isSeries={!!selectedIsRecurring || !!watchedIsInstallment}
        />
      )}

      {/* ---- Divisione: di chi è questa voce (feature-gated) ----
          In the MAIN body and not behind «Impostazioni avanzate», unlike the cost centre: in a
          household that splits its spending this is touched on most rows, and the default
          («In comune») is the one that costs no interaction at all.
          Native radios rather than the SegmentedPill primitive — this picks a VALUE, not a
          panel, so `role=radio` is what a screen reader should meet, and the browser gives the
          arrow-key behaviour for free. */}
      {splitEnabled && familyMembers.length > 0 && selectedType !== 'transfer' && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium leading-none">
            {selectedType === 'income' ? 'Entrata di' : 'Spesa di'}
          </legend>
          <div className="flex flex-wrap gap-2">
            {[{ id: '', name: 'In comune' }, ...familyMembers].map((option) => {
              const checked = personalMemberId === option.id;
              return (
                <label
                  key={option.id || '__common__'}
                  className={cn(
                    'inline-flex h-11 cursor-pointer items-center rounded-full border px-4 text-sm transition-colors',
                    'focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
                    checked
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-foreground hover:bg-muted'
                  )}
                >
                  <input
                    type="radio"
                    name="personalMemberId"
                    className="sr-only"
                    value={option.id}
                    checked={checked}
                    onChange={() => setPersonalMemberId(option.id)}
                  />
                  {option.name}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {selectedType === 'income'
              ? 'Gli stipendi intestati a una persona danno le quote della Divisione.'
              : 'Le voci in comune si dividono in proporzione agli stipendi; le personali restano a chi le ha fatte.'}
          </p>
        </fieldset>
      )}

      {/* ---- Ricorrenza (spese e debiti: una voce nuova, o una salvata che non è di una serie) ----
           A spending row that recurs is «Fissa» (D-CF42): the switch is in sight, not among the advanced ones.
           One toggle, not one per cadence: the two are mutually exclusive, and two
           switches kept out of sync by hand are a state machine the user has to run.
           `canTypeRecur` is the single source on which types may recur. */}
      {canTypeRecur(selectedType) && !isAccrual && (!expense || canStart) && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-muted/30 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <Label htmlFor="isRecurring" className="text-sm font-medium cursor-pointer">
                Ricorrenza
              </Label>
              <p className="text-xs text-muted-foreground">
                {canStart
                  ? 'Si ripete ogni mese o ogni anno: questa voce diventa la prima della serie'
                  : 'Si ripete ogni mese o ogni anno: le voci future vengono create in anticipo'}
              </p>
            </div>
            <Switch
              id="isRecurring"
              checked={selectedIsRecurring || false}
              onCheckedChange={(checked) => {
                setValue('isRecurring', checked);
                if (checked) setValue('isInstallment', false);
              }}
              disabled={watchedIsInstallment || isRenewal}
            />
          </div>

          {selectedIsRecurring && (
            <div className="space-y-4">
              <Controller
                control={control}
                name="recurringFrequency"
                render={({ field }) => (
                  <SegmentedPill size="sm"
                    options={RECURRENCE_FREQUENCY_OPTIONS}
                    value={field.value ?? DEFAULT_RECURRENCE_FREQUENCY}
                    onChange={(next) => {
                      field.onChange(next);
                      // The count means months on one cadence and years on the other, so
                      // carrying "12" across the switch would silently turn a year of
                      // payments into twelve. Re-propose the new cadence's default, but
                      // only while the user is still sitting on the old one's.
                      if (getValues('recurringCount') === DEFAULT_RECURRENCE_COUNT[recurringFrequency]) {
                        setValue('recurringCount', DEFAULT_RECURRENCE_COUNT[next]);
                      }
                    }}
                    layoutId="expense-recurrence-frequency"
                    ariaLabel="Cadenza della ricorrenza"
                  />
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="recurringCount">
                    {recurringFrequency === 'yearly' ? 'Numero di anni *' : 'Numero di mesi *'}
                  </Label>
                  <Input
                    id="recurringCount"
                    type="number"
                    min="1"
                    max={MAX_RECURRENCE_OCCURRENCES[recurringFrequency]}
                    {...register('recurringCount', { valueAsNumber: true })}
                    aria-invalid={errors.recurringCount ? true : undefined}
                    className={errors.recurringCount ? 'border-destructive' : ''}
                  />
                  {errors.recurringCount && (
                    <p className="text-sm text-destructive">
                      {errors.recurringCount.message}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="recurringDay">Giorno del mese *</Label>
                  <Input
                    id="recurringDay"
                    type="number"
                    min="1"
                    max="31"
                    {...register('recurringDay', { valueAsNumber: true })}
                    aria-invalid={errors.recurringDay ? true : undefined}
                    className={errors.recurringDay ? 'border-destructive' : ''}
                  />
                  {errors.recurringDay && (
                    <p className="text-sm text-destructive">
                      {errors.recurringDay.message}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {recurringFrequency === 'yearly'
                      ? 'Es: il 10 dello stesso mese, ogni anno'
                      : 'Es: il 10 di ogni mese'}
                  </p>
                </div>
              </div>

              {/* The series is materialised as real future-dated rows, so it shows up in
                  Cashflow and Analisi straight away. Stating it costs one line; letting
                  the user discover it from an unexpected projection costs their trust. */}
              {recurrencePreview && (
                <p className="text-xs text-muted-foreground">{recurrencePreview}</p>
              )}

              <div className="border-t border-border/60 pt-4">
                <DebitCheckRow
                  checked={watchedAskDebitCheck !== false}
                  onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
                  hint={DEBIT_CHECK_CREATE_HINT}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---- Acquisto rateale (solo spese, solo creazione) ---- */}
      {!expense && !isRenewal && !isAccrual && selectedType === 'variable' && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-muted/30 p-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="isInstallment" className="text-sm font-medium cursor-pointer">
                Acquisto rateale
              </Label>
              <p className="text-xs text-muted-foreground">
                Crea rate mensili con importi personalizzabili
              </p>
            </div>
            <Switch
              id="isInstallment"
              checked={watchedIsInstallment || false}
              onCheckedChange={(checked) => {
                setValue('isInstallment', checked);
                if (checked) {
                  setValue('isRecurring', false);
                  setValue('installmentMode', 'auto');
                  setValue('installmentStartDate', getValues('date'));
                  // Carry over an amount already typed before the toggle was flipped —
                  // the field is hidden from here on, so this is its last chance to
                  // become the plan's total instead of being silently dropped.
                  const currentAmount = getValues('amount');
                  if (currentAmount && currentAmount > 0) {
                    setValue('installmentTotalAmount', currentAmount);
                  }
                }
              }}
            />
          </div>

          {watchedIsInstallment && (
            <Tabs
              defaultValue="auto"
              onValueChange={(mode) =>
                setValue('installmentMode', mode as 'auto' | 'manual')
              }
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="auto">Calcolo automatico</TabsTrigger>
                <TabsTrigger value="manual">Importi personalizzati</TabsTrigger>
              </TabsList>

              <TabsContent value="auto" className="space-y-4 mt-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="installmentTotalAmount">Importo totale *</Label>
                    <Input
                      id="installmentTotalAmount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="333.41"
                      {...register('installmentTotalAmount', { valueAsNumber: true })}
                      aria-invalid={errors.installmentTotalAmount ? true : undefined}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="installmentCount">Numero di rate *</Label>
                    <Input
                      id="installmentCount"
                      type="number"
                      min="2"
                      max="60"
                      placeholder="5"
                      {...register('installmentCount', { valueAsNumber: true })}
                      aria-invalid={errors.installmentCount ? true : undefined}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="installmentStartDate">Prima rata il *</Label>
                  <Controller
                    control={control}
                    name="installmentStartDate"
                    render={({ field }) => (
                      <DateField
                        id="installmentStartDate"
                        value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                        onChange={(iso) => {
                          if (!iso) return;
                          const date = new Date(iso + 'T00:00:00');
                          if (!Number.isNaN(date.getTime())) field.onChange(date);
                        }}
                        onBlur={field.onBlur}
                      />
                    )}
                  />
                </div>

                {watchedInstallmentTotalAmount && (watchedInstallmentCount ?? 0) > 1 && (
                  <div className="p-3 rounded-lg bg-primary/5 border border-primary/10">
                    <p className="text-xs font-medium text-muted-foreground mb-1.5">
                      Divisione
                    </p>
                    <InstallmentPreview
                      total={watchedInstallmentTotalAmount}
                      count={watchedInstallmentCount ?? 2}
                    />
                  </div>
                )}
              </TabsContent>

              <TabsContent value="manual" className="space-y-4 mt-4">
                {/* The total lives here too, not only in «auto»: it is the ONE place that
                    declares what the purchase costs, and the seed «Genera campi rate»
                    divides. The per-instalment fields below still win on save. */}
                <div className="space-y-2">
                  <Label htmlFor="installmentTotalAmountManual">Importo totale *</Label>
                  <Input
                    id="installmentTotalAmountManual"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="333.41"
                    {...register('installmentTotalAmount', { valueAsNumber: true })}
                    aria-invalid={errors.installmentTotalAmount ? true : undefined}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="installmentCountManual">Numero di rate *</Label>
                    <Input
                      id="installmentCountManual"
                      type="number"
                      min="2"
                      max="60"
                      placeholder="5"
                      {...register('installmentCount', { valueAsNumber: true })}
                      aria-invalid={errors.installmentCount ? true : undefined}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="installmentStartDateManual">Prima rata il *</Label>
                    <Controller
                      control={control}
                      name="installmentStartDate"
                      render={({ field }) => (
                        <DateField
                          id="installmentStartDateManual"
                          value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                          onChange={(iso) => {
                            if (!iso) return;
                            const date = new Date(iso + 'T00:00:00');
                            if (!Number.isNaN(date.getTime())) field.onChange(date);
                          }}
                          onBlur={field.onBlur}
                        />
                      )}
                    />
                  </div>
                </div>

                {(watchedInstallmentCount ?? 0) > 1 && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const count = getValues('installmentCount') || 2;
                        const baseAmount = getValues('installmentTotalAmount') || 0;
                        const perInstallment = Number((baseAmount / count).toFixed(2));
                        setValue(
                          'installmentAmounts',
                          new Array(count).fill(perInstallment)
                        );
                      }}
                    >
                      Genera campi rate
                    </Button>

                    {watchedInstallmentAmounts &&
                      watchedInstallmentAmounts.length > 0 && (
                        <div className="space-y-2 max-h-[240px] overflow-y-auto">
                          {Array.from({ length: watchedInstallmentCount || 0 }).map(
                            (_, index) => {
                              const installmentDate = calculateInstallmentDate(
                                watchedInstallmentStartDate || new Date(),
                                index
                              );
                              return (
                                <div key={`installment-${index}`} className="flex items-center gap-2">
                                  <Label className="w-36 text-sm shrink-0 text-muted-foreground">
                                    Rata {index + 1} (
                                    {format(installmentDate, 'MMM yyyy', {
                                      locale: it,
                                    })}
                                    ):
                                  </Label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    placeholder="0.00"
                                    {...register(`installmentAmounts.${index}`, {
                                      valueAsNumber: true,
                                    })}
                                  />
                                </div>
                              );
                            }
                          )}
                        </div>
                      )}

                    {watchedInstallmentAmounts &&
                      watchedInstallmentAmounts.length > 0 && (
                        <div className="flex justify-end px-1">
                          <span className="text-sm font-medium font-mono">
                            Totale:{' '}
                            {formatCurrency(
                              (watchedInstallmentAmounts || []).reduce(
                                (sum: number, amt: number) => sum + (amt || 0),
                                0
                              )
                            )}
                          </span>
                        </div>
                      )}
                  </>
                )}
              </TabsContent>
            </Tabs>
          )}

          {watchedIsInstallment && (
            <div className="space-y-3 border-t border-border/60 pt-4">
              <DebitCheckRow
                checked={watchedAskDebitCheck !== false}
                onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
                hint={DEBIT_CHECK_CREATE_HINT}
              />
            </div>
          )}
        </div>
      )}

      {/* ---- Serie (modifica di una voce di una ricorrenza o di una rata) ----
           The switch of a series that exists: it writes every row of the series on save
           (`setSeriesDebitCheck`), not just this one. Fees and transfers belong to no series. */}
      {expense && (expense.recurringParentId || expense.installmentParentId) && (
        <div className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Serie</p>
            <p className="text-xs text-muted-foreground">{describeSeries(expense)}</p>
          </div>
          <DebitCheckRow
            checked={watchedAskDebitCheck !== false}
            onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
            hint={DEBIT_CHECK_EDIT_HINT}
          />
        </div>
      )}

      {/* ================================================================
          IMPOSTAZIONI AVANZATE
      ================================================================ */}
      <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              'group w-full flex items-center justify-between px-4 py-3',
              'rounded-xl border border-border/60 bg-muted/20',
              'text-sm font-medium hover:bg-muted/40 transition-colors duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            )}
          >
            <span>Impostazioni avanzate</span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
                'group-data-[state=open]:rotate-180',
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="space-y-5 pt-4">

          {/* ---- Centro di costo (feature-gated) ---- */}
          {costCentersEnabled && linkableCostCenters.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="costCenter">Centro di Costo</Label>
              <Select value={selectedCostCenterId} onValueChange={setSelectedCostCenterId}>
                <SelectTrigger id="costCenter">
                  <SelectValue placeholder="Nessun centro di costo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Nessun centro di costo</SelectItem>
                  {linkableCostCenters.map((center) => (
                    <SelectItem key={center.id} value={center.id}>
                      <span className="flex items-center gap-2">
                        {/* The stored colour is a SLOT («chart-1»), not a CSS colour: painted as it
                            is, the dot was invisible. Same resolver, same swatch as the Centri tile. */}
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
                          style={{ background: resolveCostCenterColor(center.color, center.id, chartColors) }}
                          aria-hidden="true"
                        />
                        {center.name}
                        {center.archivedAt && <span className="text-muted-foreground">· archiviato</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* ---- Link ---- */}
          <div className="space-y-2">
            <Label htmlFor="link">
              Link
              <span className="text-muted-foreground font-normal ml-1">(opzionale)</span>
            </Label>
            <Input
              id="link"
              type="url"
              {...register('link')}
              aria-invalid={errors.link ? true : undefined}
              placeholder="https://www.amazon.it/ordini/..."
              className={errors.link ? 'border-destructive' : ''}
            />
            {errors.link && (
              <p className="text-sm text-destructive">{errors.link.message}</p>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

    </form>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
const EMPTY_CATEGORIES: ExpenseCategory[] = [];
const EMPTY_ASSETS: Asset[] = [];
const EMPTY_COST_CENTERS: CostCenter[] = [];
const NO_EXTERNAL_PORTFOLIOS: readonly ExternalPortfolio[] = [];
/** The form only needs their names and categories: the list read minutes ago will do. */
const EXTERNAL_PORTFOLIOS_STALE_MS = 5 * 60 * 1000;
const EMPTY_FAMILY_MEMBERS: FamilyMember[] = [];

/** «Rendi risparmio» or, with a target, «Sposta» on each leftover; false when a write failed. */
async function settleLeftovers(ownerId: string, accrualIds: string[], target: ExpenseCategory | undefined): Promise<boolean> {
  try {
    for (const id of accrualIds) {
      if (target) await moveProvision(ownerId, id, { categoryId: target.id, categoryName: target.name });
      else await releaseProvision(ownerId, id);
    }
    return true;
  } catch (error) {
    console.error('Error settling the leftover of an accantonamento:', error);
    return false;
  }
}

export function ExpenseDialog({ open, onClose, expense, renewalOf = null, onSuccess, returnFocusTo }: Readonly<ExpenseDialogProps>) {
  const isRenewal = !expense && !!renewalOf;
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();

  // The modal's reading IS the status line: what the form wants, what it is doing, how it went.
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });

  // The four reads — categories, assets, settings, cost centres — from the keys every page shares
  // (2026-09-29), only while the dialog is open: on Cashflow they are already in the cache, so
  // «Nuova spesa» opens with nothing to wait for. Until 2026-09-29 each opening read them again.
  const readsEnabled = open && !!user;
  const { data: categories = EMPTY_CATEGORIES, isLoading: loadingCategories } = useExpenseCategories(ownerId, { enabled: readsEnabled });
  const { data: allAssets = EMPTY_ASSETS } = useAssets(ownerId, { enabled: readsEnabled });
  const { data: settings } = useSettings(ownerId, { enabled: readsEnabled });
  const { data: costCenters = EMPTY_COST_CENTERS } = useCostCenters(ownerId, { enabled: readsEnabled });
  const cashAssets = useMemo(() => allAssets.filter((a) => a.type === 'cash' && a.assetClass === 'cash'), [allAssets]);
  // Where a transfer can land: the accounts, and the properties whose value lives in `quantity`
  // at price 1 (as the form writes them) — a deposit on a house moves the account's money into
  // the property's value (2026-10-10). A property priced otherwise cannot take a euro delta.
  const transferDestinations = useMemo(
    () => ({
      accounts: cashAssets,
      properties: allAssets.filter((a) => a.type === 'realestate' && a.assetClass === 'realestate' && a.currentPrice === 1),
    }),
    [allAssets, cashAssets]
  );
  // Loans a debt row can repay. A loan already named by the row stays listed even once its debt
  // is repaid (and so does a property the migration has not reached).
  const loans = useMemo(() => allAssets.filter((a) => isRepayableDebt(a) || a.id === expense?.debtAssetId), [allAssets, expense?.debtAssetId]);
  // A fee row names the row it was charged for and takes no fee of its own.
  const isFeeRowEdit = !!expense && isFeeRow(expense);
  // A saved row of no series can become the first of one (D-CF42).
  const canStart = !!expense && canStartSeries(expense);
  const defaultDebitCashAssetId = settings?.defaultDebitCashAssetId || '__none__';
  const defaultCreditCashAssetId = settings?.defaultCreditCashAssetId || '__none__';
  const costCentersEnabled = settings?.costCentersEnabled ?? false;
  const [selectedCostCenterId, setSelectedCostCenterId] = useState<string>('__none__');
  // Divisione: '' is «in comune», the default. Stored as its own state rather than a form field
  // because it is not validated and has no error state — same shape as the cost centre above.
  const splitEnabled = settings?.expenseSplitEnabled ?? false;
  const spendingRolesEnabled = settings?.spendingRolesEnabled ?? false;
  const familyMembers = useMemo(() => settings?.familyMembers ?? EMPTY_FAMILY_MEMBERS, [settings]);
  const [personalMemberId, setPersonalMemberId] = useState<string>('');
  // Where a new fee lands (Impostazioni › Cashflow), read with the other settings; null until the
  // settings document has answered (the field waits, it does not guess).
  const feeSettings = useMemo<ExpenseFeeSettings | null>(
    () => (settings === undefined ? null : { transferFeeCategoryId: settings?.transferFeeCategoryId, transferFeeSubCategoryId: settings?.transferFeeSubCategoryId }),
    [settings],
  );
  // The fee row the edited row already carries, stored WITH the row it was read for
  // (AGENTS.md § React Query and Derived State → state belonging to a subject): a stale read falls back to «loading».
  const [savedFeeRead, setSavedFeeRead] = useState<{ expenseId: string; failed: boolean; fee: Expense | null } | null>(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [categoryInitialName, setCategoryInitialName] = useState('');
  const [categoryEditTarget, setCategoryEditTarget] = useState<ExpenseCategory | null>(null);
  const [subCategoryInitialName, setSubCategoryInitialName] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(() => isAdvancedPrePopulated(expense));
  // 1 = type picker, 2 = form. Edit mode never leaves step 2 (see the file header).
  const [step, setStep] = useState<1 | 2>(() => (expense || renewalOf ? 2 : 1));

  // ─── Salvadanai (doc/guide/salvadanai.md) ───
  /** The movement kinds the salvadanaio form offers while it stands in for the ordinary one; null = the ordinary form. */
  const [jarKinds, setJarKinds] = useState<readonly JarMovementKind[] | null>(null);
  const hasJars = (useSavingsJars(ownerId, { enabled: readsEnabled }).data?.jars.length ?? 0) > 0;

  // ─── Accantonamenti (lib/utils/provisions.ts, D-CF43) ───
  const [isAccrual, setIsAccrual] = useState(false);
  const [provisionDue, setProvisionDue] = useState('');
  const [chosenProvisionIds, setChosenProvisionIds] = useState<string[]>([]);
  const [leftoverChoice, setLeftoverChoice] = useState<LeftoverChoice>('keep');
  const [leftoverTargetId, setLeftoverTargetId] = useState('');
  const [openedAt] = useState(() => new Date());
  const provisions = useProvisions(ownerId, openedAt, { enabled: readsEnabled });

  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      type: 'variable',
      currency: 'EUR',
      date: new Date(),
      isRecurring: false,
      recurringFrequency: DEFAULT_RECURRENCE_FREQUENCY,
      recurringCount: DEFAULT_RECURRENCE_COUNT[DEFAULT_RECURRENCE_FREQUENCY],
      isInstallment: false,
      installmentMode: 'auto',
      installmentCount: 2,
      installmentAmounts: [],
      linkedCashAssetId: '__none__',
      transferCashAssetId: '__none__',
      fee: Number.NaN,
      debtAssetId: '__none__',
      isDebtPayoff: false,
    },
  });
  const { reset, setValue, getValues, control, formState: { isSubmitting } } = form;

  const selectedType = useWatch({ control, name: 'type' }) as ExpenseType;
  const selectedCategoryId = useWatch({ control, name: 'categoryId' });
  const selectedIsRecurring = useWatch({ control, name: 'isRecurring' });
  const selectedRecurringFrequency = useWatch({ control, name: 'recurringFrequency' });
  const selectedRecurringCount = useWatch({ control, name: 'recurringCount' });
  const selectedRecurringDay = useWatch({ control, name: 'recurringDay' });
  const selectedDate = useWatch({ control, name: 'date' });
  const watchedIsInstallment = useWatch({ control, name: 'isInstallment' });
  const watchedInstallmentCount = useWatch({ control, name: 'installmentCount' });
  const watchedInstallmentTotalAmount = useWatch({ control, name: 'installmentTotalAmount' });
  const watchedInstallmentStartDate = useWatch({ control, name: 'installmentStartDate' });
  const watchedInstallmentAmounts = useWatch({ control, name: 'installmentAmounts' });
  const watchedLinkedCashAssetId = useWatch({ control, name: 'linkedCashAssetId' });
  const watchedTransferCashAssetId = useWatch({ control, name: 'transferCashAssetId' });
  const watchedSubCategoryId = useWatch({ control, name: 'subCategoryId' });
  const watchedFee = useWatch({ control, name: 'fee' });
  const watchedDebtAssetId = useWatch({ control, name: 'debtAssetId' });
  const watchedIsDebtPayoff = useWatch({ control, name: 'isDebtPayoff' });
  const watchedExcludeFromBudget = useWatch({ control, name: 'excludeFromBudget' });
  const watchedExternalPayment = useWatch({ control, name: 'externalPayment' });
  const watchedAskDebitCheck = useWatch({ control, name: 'askDebitCheck' });
  const watchedAmount = useWatch({ control, name: 'amount' });

  const isEdit = !!expense;

  // «Versamento per»: only a spending row whose money leaves, and a new one follows its category until touched.
  const { data: externalPortfolios } = useExternalPortfolios(ownerId, { enabled: readsEnabled, staleTime: EXTERNAL_PORTFOLIOS_STALE_MS });
  const canFeed = selectedType === 'variable' && !isAccrual && !isFeeRowEdit;
  const paymentPortfolios = canFeed ? (externalPortfolios?.portfolios ?? NO_EXTERNAL_PORTFOLIOS) : NO_EXTERNAL_PORTFOLIOS;
  const paymentChoice = !canFeed ? NO_PAYMENT : (watchedExternalPayment ?? suggestPaymentChoice(paymentPortfolios, selectedCategoryId, watchedSubCategoryId));

  // Only a single spending row can use an accantonamento: not a series, an instalment plan, a fee or a renewal.
  const canUseProvision =
    selectedType === 'variable' && !isAccrual && !isRenewal && !isFeeRowEdit && !selectedIsRecurring && !watchedIsInstallment &&
    !expense?.recurringParentId && !expense?.installmentParentId;
  const availableProvisions = useMemo(
    () => (canUseProvision ? availableFor(provisions.items, selectedCategoryId, selectedDate, expense) : []),
    [canUseProvision, provisions.items, selectedCategoryId, selectedDate, expense],
  );
  const appliedProvisions = useMemo(() => {
    const chosen = availableProvisions.filter((item) => chosenProvisionIds.includes(item.id));
    return chosen.length > 0 && watchedAmount !== undefined && watchedAmount > 0 ? applyProvisions(watchedAmount, chosen) : null;
  }, [availableProvisions, chosenProvisionIds, watchedAmount]);
  const toggleProvision = (id: string) =>
    setChosenProvisionIds((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  const provisionDraft = useMemo(
    () => ({ categoryId: selectedCategoryId, subCategoryId: watchedSubCategoryId || undefined, excludeFromBudget: watchedExcludeFromBudget === true || undefined }),
    [selectedCategoryId, watchedSubCategoryId, watchedExcludeFromBudget],
  );

  /**
   * What the series will actually write, in one sentence.
   *
   * The occurrences are real documents, not a rule: the user is about to add up to 360 rows to
   * their Cashflow, and the span they cover is the only thing that makes that number legible.
   * Built from the SAME `buildRecurrenceDates` the service uses, so the preview cannot promise
   * a last payment the write then places somewhere else.
   */
  const recurrencePreview = useMemo(() => {
    if (!selectedIsRecurring || !selectedDate || !selectedRecurringCount) return null;
    const frequency = selectedRecurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
    if (
      !Number.isFinite(selectedRecurringCount) ||
      selectedRecurringCount < 1 ||
      selectedRecurringCount > MAX_RECURRENCE_OCCURRENCES[frequency]
    ) {
      return null;
    }
    const dates = buildRecurrenceDates({
      start: selectedDate,
      frequency,
      count: selectedRecurringCount,
      dayOfMonth: selectedRecurringDay,
    });
    if (dates.length === 0) return null;
    if (expense) {
      // The row itself is the first occurrence and stays on its date: only the ones after it are written.
      if (dates.length === 1) return 'Questa voce resta l’unica della serie.';
      const after = format(dates[1], 'dd/MM/yyyy');
      const end = format(dates[dates.length - 1], 'dd/MM/yyyy');
      return dates.length === 2
        ? `Verrà creata un’altra voce, il ${after}.`
        : `Verranno create altre ${dates.length - 1} voci, dal ${after} al ${end}.`;
    }
    const first = format(dates[0], 'dd/MM/yyyy');
    const last = format(dates[dates.length - 1], 'dd/MM/yyyy');
    if (dates.length === 1) return `Verrà creata 1 voce, il ${first}.`;
    return `Verranno create ${dates.length} voci, dal ${first} al ${last}.`;
  }, [
    selectedIsRecurring,
    selectedDate,
    selectedRecurringFrequency,
    selectedRecurringCount,
    selectedRecurringDay,
    expense,
  ]);

  // A category written from here (a new one, the transfer stub) reaches the key every reader
  // shares: an invalidation, never a private copy of the list.
  const loadCategories = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.expenses.categories(ownerId || '') }),
    [queryClient, ownerId],
  );

  // The transfer category id fetched during THIS opening (see the auto-set effect below).
  const transferCategoryIdRef = useRef<string | null>(null);

  // The step, the status line, the advanced disclosure and the two non-form fields belong to
  // one opening over one row: they are adjusted during render when `open` or `expense` changes
  // (React's "adjusting state when a prop changes"), never from an effect
  // (`react-hooks/set-state-in-effect`). Re-running on every open is what makes a second
  // "nuova voce" start from the picker again — `expense` stays null between opens. The form
  // itself is reset in the effect further down: `reset` is not a state setter.
  const [openSubject, setOpenSubject] = useState<{
    open: boolean;
    expense: Expense | null | undefined;
    renewalOf: RenewalRequest | null;
  } | null>(null);
  if (!openSubject || openSubject.open !== open || openSubject.expense !== expense || openSubject.renewalOf !== renewalOf) {
    setOpenSubject({ open, expense, renewalOf });
    if (open) {
      setStatus({ phase: 'idle' });
      setJarKinds(null);
      setStep(expense || renewalOf ? 2 : 1);
      const subject = expense ?? renewalOf?.template;
      setAdvancedOpen(isAdvancedPrePopulated(subject));
      setSelectedCostCenterId(subject?.costCenterId || '__none__');
      setPersonalMemberId(subject?.personalMemberId || '');
      setIsAccrual(expense?.provision === 'accrual');
      setProvisionDue(expense?.provisionDue ?? '');
      setChosenProvisionIds((expense?.provisionUses ?? []).map((use) => use.expenseId));
      setLeftoverChoice('keep');
      setLeftoverTargetId('');
    }
  }

  useEffect(() => {
    if (!open) return;
    transferCategoryIdRef.current = null; // Reset transfer category cache on dialog open
  }, [open, expense]);

  useEffect(() => {
    if (!expense && !renewalOf) {
      setValue('subCategoryId', '');
    }
  }, [selectedCategoryId, expense, renewalOf, setValue]);

  // Auto-set transfer category when type changes to 'transfer'.
  // Guard with a ref to avoid re-fetching if the user toggles type back and forth.
  // Runs in edit mode too (a row re-typed INTO a transfer needs a transfer category),
  // but never overrides a transfer category already in place — whether the row's own
  // (transfer → transfer edits) or one the user picked by hand.
  useEffect(() => {
    if (selectedType === 'transfer' && user && ownerId && open) {
      const currentCategoryId = getValues('categoryId');
      if (categories.some((c) => c.id === currentCategoryId && c.type === 'transfer')) {
        return;
      }
      if (transferCategoryIdRef.current) {
        // Already fetched in this dialog session — reuse cached ID
        setValue('categoryId', transferCategoryIdRef.current);
        return;
      }
      // Use the already-loaded category list first to avoid an unnecessary Firestore
      // write (ensureTransferCategory creates the stub even on dialog cancel).
      const existingTransferCat = categories.find(c => c.type === 'transfer');
      if (existingTransferCat) {
        transferCategoryIdRef.current = existingTransferCat.id;
        setValue('categoryId', existingTransferCat.id);
        return;
      }
      ensureTransferCategory(ownerId).then((catId) => {
        transferCategoryIdRef.current = catId;
        setValue('categoryId', catId);
        loadCategories();
      }).catch(console.error);
    }
  }, [selectedType, user, ownerId, open, getValues, setValue, categories, loadCategories]);

  useEffect(() => {
    if (!open) return;
    if (expense) {
      reset({
        type: expense.type,
        categoryId: expense.categoryId,
        subCategoryId: expense.subCategoryId || '',
        // A covered expense shows its price, not the part that counts.
        amount: Math.abs(expense.cashAmount ?? expense.amount),
        currency: expense.currency,
        date: expense.date,
        notes: expense.notes || '',
        link: expense.link || '',
        isRecurring: expense.isRecurring || false,
        recurringFrequency: resolveRecurrenceFrequency(expense.recurringFrequency),
        recurringDay: expense.recurringDay ?? (canStartSeries(expense) ? expense.date.getDate() : undefined),
        // The length of a saved series is not editable from a single row: 1 keeps the value valid
        // without implying anything. A row of no series can become the first of one: the default count.
        recurringCount: canStartSeries(expense) ? DEFAULT_RECURRENCE_COUNT[DEFAULT_RECURRENCE_FREQUENCY] : 1,
        linkedCashAssetId: expense.linkedCashAssetId || '__none__',
        transferCashAssetId: expense.transferCashAssetId || '__none__',
        // Filled in when the fee row has been read (the effect below).
        fee: Number.NaN,
        debtAssetId: expense.debtAssetId || '__none__',
        isDebtPayoff: expense.isDebtPayoff === true,
        excludeFromBudget: expense.excludeFromBudget === true,
        externalPayment: toPaymentChoice(expense),
        askDebitCheck: expense.debitCheckOff !== true,
      });
    } else if (renewalOf) {
      // «Rinnova con modifiche»: the series' last row as the form's start, the dates from the month after it.
      const template = renewalOf.template;
      reset({
        type: template.type,
        categoryId: template.categoryId,
        subCategoryId: template.subCategoryId || '',
        amount: Math.abs(template.amount),
        currency: template.currency,
        date: renewalOf.startDate,
        notes: template.notes || '',
        link: template.link || '',
        isRecurring: true,
        recurringFrequency: resolveRecurrenceFrequency(template.recurringFrequency),
        recurringDay: template.recurringDay ?? template.date.getDate(),
        recurringCount: renewalOf.term,
        linkedCashAssetId: template.linkedCashAssetId || '__none__',
        transferCashAssetId: '__none__',
        // Filled in when the template's fee row has been read (the effect below).
        fee: Number.NaN,
        debtAssetId: template.debtAssetId || '__none__',
        isDebtPayoff: false,
        excludeFromBudget: template.excludeFromBudget === true,
        externalPayment: toPaymentChoice(template),
        askDebitCheck: template.debitCheckOff !== true,
      });
    } else {
      reset({
        type: 'variable',
        categoryId: '',
        subCategoryId: '',
        amount: undefined as unknown as number,
        currency: 'EUR',
        date: new Date(),
        notes: '',
        link: '',
        isRecurring: false,
        recurringFrequency: DEFAULT_RECURRENCE_FREQUENCY,
        recurringDay: new Date().getDate(),
        recurringCount: DEFAULT_RECURRENCE_COUNT[DEFAULT_RECURRENCE_FREQUENCY],
        linkedCashAssetId: '__none__',
        transferCashAssetId: '__none__',
        fee: Number.NaN,
        debtAssetId: '__none__',
        isDebtPayoff: false,
        excludeFromBudget: false,
        externalPayment: undefined,
        askDebitCheck: true,
      });
    }
  }, [expense, renewalOf, reset, open]);

  // A NEW row opens on the default account of its type (Impostazioni › Cashflow) once the settings
  // have answered. Declared AFTER the reset effect above, so in the commit that opens the dialog
  // the reset clears the field first and this fills it — the order the old async loader had.
  useEffect(() => {
    if (!open || expense || renewalOf || !settings) return;
    const currentType = getValues('type');
    const defaultId = currentType === 'income' ? defaultCreditCashAssetId : defaultDebitCashAssetId;
    if (defaultId !== '__none__') setValue('linkedCashAssetId', defaultId);
  }, [open, expense, renewalOf, settings, defaultCreditCashAssetId, defaultDebitCashAssetId, getValues, setValue]);

  // The fee row of an edited row is read at each opening and its amount put in the field:
  // the fee is edited FROM its parent (lib/utils/expenseFee.ts). Promise-style, so the setters
  // run inside `.then` (see `loadCashAssets`), and after the reset above has cleared the field.
  useEffect(() => {
    if (!open || expense || !renewalOf?.template.transferFeeExpenseId) return;
    let cancelled = false;
    getFeeOf(renewalOf.template)
      .then((fee) => {
        if (!cancelled && fee) setValue('fee', Math.abs(fee.amount));
      })
      .catch((error) => console.error('Error loading the fee row of the series:', error));
    return () => {
      cancelled = true;
    };
  }, [open, expense, renewalOf, setValue]);

  useEffect(() => {
    if (!open || !expense || !expense.transferFeeExpenseId) return;
    let cancelled = false;
    getFeeOf(expense)
      .then((fee) => {
        if (cancelled) return;
        setSavedFeeRead({ expenseId: expense.id, failed: false, fee });
        if (fee) setValue('fee', Math.abs(fee.amount));
      })
      .catch((error) => {
        console.error('Error loading the fee row:', error);
        if (!cancelled) setSavedFeeRead({ expenseId: expense.id, failed: true, fee: null });
      });
    return () => {
      cancelled = true;
    };
  }, [open, expense, setValue]);

  useEffect(() => {
    if (!expense && !renewalOf && open) {
      const defaultId =
        selectedType === 'income' ? defaultCreditCashAssetId : defaultDebitCashAssetId;
      if (defaultId !== '__none__') {
        setValue('linkedCashAssetId', defaultId);
      }
    }
  }, [defaultDebitCashAssetId, defaultCreditCashAssetId, selectedType, expense, renewalOf, open, setValue]);

  useEffect(() => {
    // A renewal keeps the series' own day: its first date can be a clamped one (the 30th of April for a 31st).
    if (selectedDate && selectedIsRecurring && (!expense || canStartSeries(expense)) && !renewalOf) {
      setValue('recurringDay', selectedDate.getDate());
    }
  }, [selectedDate, selectedIsRecurring, expense, renewalOf, setValue]);

  const availableCategories = useMemo(
    () =>
      categories
        .filter((cat) => cat.type === selectedType)
        .sort((a, b) => a.name.localeCompare(b.name, 'it'))
        .map((cat) => {
          const LazyIcon = cat.icon ? getLazyIcon(cat.icon) : null;
          return {
            value: cat.id,
            label: cat.name,
            color: cat.color || 'var(--primary)',
            icon: LazyIcon ? (
              <Suspense fallback={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}>
                <LazyIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </Suspense>
            ) : undefined,
          };
        }),
    [categories, selectedType]
  );

  const selectedCategory = useMemo(
    () => categories.find((cat) => cat.id === selectedCategoryId),
    [categories, selectedCategoryId]
  );

  const availableSubCategories = useMemo(
    () =>
      (selectedCategory?.subCategories || [])
        .sort((a, b) => a.name.localeCompare(b.name, 'it'))
        .map((sub) => {
          const LazyIcon = sub.icon ? getLazyIcon(sub.icon) : null;
          return {
            value: sub.id,
            label: sub.name,
            icon: LazyIcon ? (
              <Suspense fallback={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}>
                <LazyIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </Suspense>
            ) : undefined,
          };
        }),
    [selectedCategory]
  );

  // The saved fee of an edited row: `ready` (read, or nothing to read), `loading` or `failed`.
  const savedFee = useMemo((): { state: 'ready' | 'loading' | 'failed'; fee: Expense | null } => {
    if (!expense || !expense.transferFeeExpenseId) return { state: 'ready', fee: null };
    if (savedFeeRead?.expenseId !== expense.id) return { state: 'loading', fee: null };
    return savedFeeRead.failed ? { state: 'failed', fee: null } : { state: 'ready', fee: savedFeeRead.fee };
  }, [expense, savedFeeRead]);

  const feeCategory = useMemo(
    () => resolveExpenseFeeCategory(categories, feeSettings),
    [categories, feeSettings]
  );

  // A saved fee keeps its own category, so it stays editable (and clearable) even after the
  // setting is removed; a new one needs the setting.
  const feeEnabled = savedFee.state === 'ready' && (savedFee.fee !== null || feeCategory !== null);
  const feeHint =
    savedFee.state === 'loading'
      ? EXPENSE_FEE_READING
      : savedFee.state === 'failed'
        ? EXPENSE_FEE_UNREAD
        : describeExpenseFeeField({
            amount: normalizeExpenseFee(watchedFee),
            categoryLabel: savedFee.fee
              ? expenseFeeCategoryLabel(savedFee.fee)
              : feeCategory
                ? expenseFeeCategoryLabel(feeCategory)
                : null,
            savedAmount: savedFee.fee ? Math.abs(savedFee.fee.amount) : null,
            type: selectedType,
            isSeries: (!isEdit || canStart) && (!!selectedIsRecurring || !!watchedIsInstallment),
          });

  const debtRepaymentHint = useMemo(() => {
    const loan = loans.find((asset) => asset.id === watchedDebtAssetId);
    if (!loan) return describeDebtRepaymentField({ loanName: null, debt: 0, instalment: null, split: null });
    const debt = debtBalanceOf(loan);
    const instalment = typeof watchedAmount === 'number' && Number.isFinite(watchedAmount) && watchedAmount > 0 ? watchedAmount : null;
    const isPayoff = watchedIsDebtPayoff === true;
    return describeDebtRepaymentField({
      loanName: loan.name,
      debt,
      annualRatePct: loan.debtInterestRate,
      instalment,
      split: instalment === null ? null : splitInstalment(instalment, debt, loan.debtInterestRate, isPayoff),
      isPayoff,
    });
  }, [loans, watchedDebtAssetId, watchedAmount, watchedIsDebtPayoff]);

  const handleCategoryCreated = async () => {
    await loadCategories();
    setCategoryEditTarget(null);
    setSubCategoryInitialName('');
    setCategoryInitialName('');
  };

  const handleCreateCategory = (name: string) => {
    setCategoryEditTarget(null);
    setCategoryInitialName(name);
    setCategoryDialogOpen(true);
  };

  const handleCreateSubCategory = (name: string) => {
    if (!selectedCategory) return;
    setCategoryEditTarget(selectedCategory);
    setCategoryInitialName('');
    setSubCategoryInitialName(name);
    setCategoryDialogOpen(true);
  };

  /**
   * Field labels for the refusal sentence, in the words the form shows; a zod key that has no
   * control of its own (the instalment refine lands on the root) names the block.
   */
  const FIELD_LABELS: Partial<Record<string, string>> = {
    amount: 'Importo',
    date: 'Data',
    categoryId: 'Categoria',
    subCategoryId: 'Sottocategoria',
    notes: 'Note',
    link: 'Link',
    linkedCashAssetId: selectedType === 'transfer' ? 'Conto di origine' : 'Conto',
    transferCashAssetId: 'Destinazione',
    fee: 'Commissione',
    debtAssetId: 'Prestito',
    installmentTotalAmount: 'Importo totale',
    installmentCount: 'Numero di rate',
    installmentStartDate: 'Prima rata',
    installmentAmounts: 'Importi delle rate',
    recurringCount: 'Occorrenze',
    recurringDay: 'Giorno del mese',
    '': 'Rate',
  };

  /**
   * A refused submit is a status of the form, so it lands in the reading line («Mancano 2 campi:
   * Importo e Categoria.», the Status-Is-The-Reading Rule) and the first refused field comes into
   * view — until 2026-09-14 the reading kept its idle sentence, zod said «Invalid input» in
   * English under the amount, and nothing scrolled.
   */
  const onInvalid = (fieldErrors: FieldErrors<ExpenseFormValues>) => {
    const values = getValues();
    const formEl = document.getElementById('expense-form');
    const fieldOf = (key: string) => (key ? formEl?.querySelector<HTMLElement>(`[name="${key}"], #${key}`) ?? null : null);
    // Named in the order the reader meets the fields, not in zod's.
    const keys = Object.keys(fieldErrors).sort((a, b) => {
      const ea = fieldOf(a);
      const eb = fieldOf(b);
      if (!ea || !eb) return ea ? -1 : eb ? 1 : 0;
      return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    const missing: string[] = [];
    const invalid: string[] = [];
    for (const key of keys) {
      const label = FIELD_LABELS[key] ?? key;
      const value = (values as Record<string, unknown>)[key];
      const isEmpty = value === undefined || value === '' || value === '__none__' || (typeof value === 'number' && Number.isNaN(value));
      (isEmpty ? missing : invalid).push(label);
    }
    setStatus({ phase: 'error', message: describeFormRefusal(missing, invalid) });

    const target = keys.length > 0 ? fieldOf(keys[0]) : null;
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.focus({ preventScroll: true });
    }
  };

  /**
   * The saved row becomes the first occurrence of a series (D-CF42): the ones after it are written, and
   * those already past move their account and loan now, like a new series' would. It rejects when a write fails (the caller says it, no try here: the React
   * Compiler does not compile this body inside one).
   */
  const startSeries = async (owner: string, row: Expense, data: ExpenseFormValues, now: Date) => {
    const first: Expense = {
      ...row,
      recurringFrequency: data.recurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY,
      recurringDay: data.recurringDay ?? row.date.getDate(),
      debitCheckOff: data.askDebitCheck === false ? true : undefined,
    };
    const term = data.recurringCount ?? 1;
    const started = await startSeriesFromRow(owner, first, term, now);
    const debtMoved = await applyDebtRepayments(started.appliedDebtRows);
    if ((await applyBalanceEffects(started.appliedEffects)) || debtMoved) {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(owner) });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(owner) });
    }
    return started;
  };

  const onSubmit = async (data: ExpenseFormValues) => {
    // Every refusal lands on the modal's reading line, where the reader is already looking —
    // a toast in the corner asks them to look away from the form that caused it.
    if (!user || !ownerId) {
      setStatus({ phase: 'error', message: 'La sessione è scaduta: rientra e riprova.' });
      return;
    }

    const category = categories.find((cat) => cat.id === data.categoryId);
    if (!category) {
      setStatus({ phase: 'error', message: 'La categoria scelta non esiste più: scegline un’altra.' });
      return;
    }

    // Saving over a fee that was never read could only guess: a second fee, or an orphan.
    if (savedFee.state !== 'ready') {
      setStatus({ phase: 'error', message: EXPENSE_FEE_UNREAD });
      return;
    }

    // Same rule for the accantonamenti a saved row uses: unread, the save would let go of them.
    if (expense?.provisionUses?.length && !provisions.ready) {
      setStatus({ phase: 'error', message: 'Non ho ancora letto gli accantonamenti di questa spesa: riprova tra poco.' });
      return;
    }
    const applied = appliedProvisions && appliedProvisions.uses.length > 0 ? appliedProvisions : null;
    const leftovers = applied && leftoverChoice !== 'keep' ? applied.leftovers : [];
    const leftoverTarget = categories.find((cat) => cat.id === leftoverTargetId);
    if (leftovers.length > 0 && leftoverChoice === 'move' && !leftoverTarget) {
      setStatus({ phase: 'error', message: 'Scegli la categoria in cui spostare quanto avanza.' });
      return;
    }

    setStatus({ phase: 'submitting' });

    let subCategoryName: string | undefined;
    if (data.subCategoryId) {
      subCategoryName = category.subCategories.find(
        (sub) => sub.id === data.subCategoryId
      )?.name;
    }

    const linkedCashAssetId =
      isAccrual || data.linkedCashAssetId === '__none__' ? undefined : data.linkedCashAssetId;
    const transferCashAssetId =
      data.transferCashAssetId === '__none__' ? undefined : data.transferCashAssetId;
    const resolvedCostCenterId =
      selectedCostCenterId === '__none__' ? undefined : selectedCostCenterId;
    // A transfer is net-zero and belongs to no one: it moves money between the household's own
    // accounts, which is exactly what feeding a joint account looks like. Marking it personal
    // would put plumbing into somebody's column.
    const resolvedPersonalMemberId =
      splitEnabled && data.type !== 'transfer' && personalMemberId ? personalMemberId : undefined;
    const resolvedCostCenterName = resolvedCostCenterId
      ? costCenters.find((c) => c.id === resolvedCostCenterId)?.name
      : undefined;
    // The loan only exists on a debt row: re-typed away from one, the link goes, and the payoff flag with it.
    const resolvedDebtAssetId = data.type === 'debt' && data.debtAssetId && data.debtAssetId !== '__none__' ? data.debtAssetId : undefined;
    const resolvedIsDebtPayoff = !!resolvedDebtAssetId && data.isDebtPayoff === true;
    // «Fuori dal budget» is a spending row's flag: re-typed to income or transfer, it goes.
    const resolvedExcludeFromBudget = data.type !== 'income' && data.type !== 'transfer' && data.excludeFromBudget === true;
    const payment = fromPaymentChoice(paymentChoice);
    // A fee row takes no fee of its own; any other row may carry one (lib/utils/expenseFee.ts).
    const requestedFee = isFeeRowEdit || isAccrual ? null : normalizeExpenseFee(data.fee);
    const feeNote = describeExpenseFeeNote({
      type: data.type,
      destinationName: allAssets.find((asset) => asset.id === transferCashAssetId)?.name,
      label: data.notes?.trim() || category.name,
    });
    const startsSeries = canStart && canTypeRecur(data.type) && data.isRecurring === true;
    const newFee: ExpenseFee | undefined = requestedFee !== null && feeCategory ? { amount: requestedFee, category: feeCategory, notes: feeNote } : undefined;

    // The save is a function of its own, awaited in the try below: the React Compiler does not
    // compile conditional or logical expressions written inside a try/catch, and this body is full of them.
    const save = async () => {
      const expenseData: ExpenseFormData = {
        type: data.type,
        categoryId: data.categoryId,
        subCategoryId: data.subCategoryId,
        // An instalment plan overwrites this per row (createInstallmentExpenses), and its
        // own field is hidden — 0 is the honest placeholder, never a saved figure.
        // With an accantonamento only the part it did not cover counts (lib/utils/provisions.ts).
        amount: applied ? applied.counted : (data.amount ?? 0),
        provision: isAccrual ? 'accrual' : applied ? 'use' : undefined,
        provisionDue: isAccrual && provisionDue ? provisionDue : undefined,
        provisionUses: applied?.uses,
        cashAmount: applied ? -(data.amount ?? 0) : undefined,
        currency: data.currency,
        date: data.date,
        notes: data.notes,
        link: data.link,
        // A saved row that starts a series is written as a plain edit first, then `startSeriesFromRow` marks it.
        isRecurring: canTypeRecur(data.type) && !startsSeries ? data.isRecurring : false,
        recurringFrequency: data.isRecurring
          ? (data.recurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY)
          : undefined,
        recurringDay: data.isRecurring ? data.recurringDay : undefined,
        recurringCount: data.isRecurring ? data.recurringCount : undefined,
        isInstallment: data.isInstallment,
        installmentMode: data.isInstallment ? data.installmentMode : undefined,
        installmentCount: data.isInstallment ? data.installmentCount : undefined,
        installmentTotalAmount:
          data.isInstallment && data.installmentMode === 'auto'
            ? data.installmentTotalAmount
            : undefined,
        installmentAmounts:
          data.isInstallment && data.installmentMode === 'manual'
            ? data.installmentAmounts
            : undefined,
        installmentStartDate: data.isInstallment ? data.installmentStartDate : undefined,
        linkedCashAssetId,
        transferCashAssetId,
        debtAssetId: resolvedDebtAssetId,
        isDebtPayoff: resolvedIsDebtPayoff || undefined,
        costCenterId: resolvedCostCenterId,
        costCenterName: resolvedCostCenterName,
        personalMemberId: resolvedPersonalMemberId,
        excludeFromBudget: resolvedExcludeFromBudget || undefined,
        externalPortfolioId: payment.externalPortfolioId,
        externalInstrumentId: payment.externalInstrumentId,
        // A NEW series asked not to ask: every row is born with it (§ 5.7). An edit goes through
        // `setSeriesDebitCheck` instead (below), never through the row's own update.
        recurringParentId: isRenewal && data.isRecurring ? renewalOf?.seriesId : undefined,
        debitCheckOff:
          !expense && (data.isInstallment || (canTypeRecur(data.type) && data.isRecurring)) && data.askDebitCheck === false
            ? true
            : undefined,
      };

      // One «now» for the whole save: whether a row moves its account today or on its date
      // (lib/utils/cashSettlement.ts) must not change between the write and the balances.
      const now = new Date();
      // What the host is handed after the write (`onSuccess`), set by the branch that wrote it.
      let saved: SavedExpense | null = null;

      if (expense) {
        // Editing always has an amount: the instalment toggle is creation-only, so the field is
        // never hidden here. A transfer is stored positive, every other row by the sign of its type.
        const editedAmount = Math.abs(expenseData.amount);
        const settlement = editBalanceEffects(
          expense,
          {
            type: data.type,
            amount: data.type === 'income' || data.type === 'transfer' ? editedAmount : -editedAmount || 0,
            date: data.date,
            linkedCashAssetId,
            transferCashAssetId: data.type === 'transfer' ? transferCashAssetId : undefined,
            debtAssetId: resolvedDebtAssetId,
            provision: expenseData.provision,
            cashAmount: expenseData.cashAmount,
          },
          now,
        );
        // The fee row follows its parent (created, updated or deleted), BEFORE the parent is
        // written: the parent's pointer is the fee's id, or nothing.
        const fee = await saveExpenseFee(
          ownerId,
          { id: expense.id, date: data.date, currency: data.currency, linkedCashAssetId },
          savedFee.fee,
          planExpenseFee(savedFee.fee, requestedFee),
          feeCategory,
          feeNote,
          now,
        );
        const updatesWithLink = {
          ...expenseData,
          linkedCashAssetId: linkedCashAssetId ?? null,
          transferCashAssetId: data.type === 'transfer' ? (transferCashAssetId ?? null) : null,
          costCenterId: resolvedCostCenterId ?? null,
          costCenterName: resolvedCostCenterName ?? null,
          // updateDoc only touches the fields it is handed and removeUndefinedDeep strips
          // undefined, so moving a row back to «in comune» has to be written explicitly.
          personalMemberId: resolvedPersonalMemberId ?? null,
          // `isRecurring: false` above is authoritative, but `recurringDay: undefined` is
          // stripped by removeUndefinedDeep before the write, leaving the old day behind
          // in Firestore. Reachable now that a debt can be turned into a plain expense
          // from this form — see AGENTS.md § Firestore Writes.
          recurringDay: expenseData.isRecurring ? expenseData.recurringDay : deleteField(),
          recurringFrequency: expenseData.isRecurring
            ? expenseData.recurringFrequency
            : deleteField(),
          // Form-only, and `updateExpense` spreads whatever it is handed: the number of
          // occurrences describes a creation, not a row, and must never reach the document.
          recurringCount: undefined,
          // The row's new date decides: still to come → it waits (the server settles it on the
          // day), today or past → it has moved its account(s) with the effects below.
          balancePending: settlement.pending,
          transferFeeExpenseId: fee.feeExpenseId ?? deleteField(),
          debtAssetId: resolvedDebtAssetId ?? deleteField(),
          isDebtPayoff: resolvedIsDebtPayoff ? true : deleteField(),
          // Absent means counted (types/expenses.ts), so unticking has to DELETE the field.
          excludeFromBudget: resolvedExcludeFromBudget ? true : deleteField(),
          externalPortfolioId: payment.externalPortfolioId ?? deleteField(),
          externalInstrumentId: payment.externalInstrumentId ?? deleteField(),
          provision: expenseData.provision ?? deleteField(),
          provisionDue: expenseData.provisionDue ?? deleteField(),
          provisionUses: expenseData.provisionUses ?? deleteField(),
          cashAmount: expenseData.cashAmount ?? deleteField(),
        };
        // The series' switch changed (§ 5.7): every row of it follows, this one included. Turning the
        // reminder off is not an answer (§ 5.4), so only an unchanged switch can answer below.
        const isSeriesRow = !!(expense.recurringParentId || expense.installmentParentId);
        const askWas = expense.debitCheckOff !== true;
        const askNow = data.askDebitCheck !== false;
        const switchChanged = isSeriesRow && askWas !== askNow;
        // Saving a row that would ask «è arrivato?» answers it (§ 5.4): the reader looked at it.
        const todayIso = getItalyDateIso(now);
        const answersCheck = !switchChanged && selectDebitChecks([expense], todayIso).length > 0;
        await updateExpense(
          expense.id,
          (answersCheck
            ? { ...updatesWithLink, debitCheck: 'edited', debitCheckOn: todayIso }
            : updatesWithLink) as ExpenseFormData,
          category.name,
          subCategoryName
        );
        if (switchChanged) await setSeriesDebitCheck(ownerId, expense, askNow);

        // Reconcile cash balances BEFORE confirming success — a failed transaction must not show
        // a success toast while balances are left inconsistent. One set of effects covers every
        // edit: the old row's APPLIED effect given back, the new one applied unless it waits for
        // its date — amount, account, type across the transfer boundary and date alike.
        const balancesMoved = await applyBalanceEffects([...settlement.effects, ...fee.effects]);
        // The property's debt: what the row had repaid given back, the edited row split again on
        // today's debt if it has happened (lib/utils/mortgageRepayment.ts → planDebtEdit).
        const debtMoved = await applyDebtRepaymentEdit(
          expense.id,
          expense,
          { type: data.type, amount: -editedAmount, debtAssetId: resolvedDebtAssetId, isDebtPayoff: resolvedIsDebtPayoff, date: data.date },
          now,
        );
        const assetUpdated = balancesMoved || debtMoved;

        if (assetUpdated) {
          queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
        }

        // The row as `updateExpense` wrote it: the plain values (never a `deleteField()` sentinel),
        // the amount signed as the service signs it, the names denormalised.
        saved = {
          id: expense.id,
          row: {
            ...expense,
            ...expenseData,
            id: expense.id,
            userId: expense.userId,
            amount: data.type === 'income' || data.type === 'transfer' ? editedAmount : -editedAmount || 0,
            categoryName: category.name,
            subCategoryName,
            linkedCashAssetId,
            transferCashAssetId: data.type === 'transfer' ? transferCashAssetId : undefined,
            costCenterId: resolvedCostCenterId,
            costCenterName: resolvedCostCenterName,
            personalMemberId: resolvedPersonalMemberId,
            balancePending: settlement.pending ? true : undefined,
            transferFeeExpenseId: fee.feeExpenseId ?? undefined,
            debtAssetId: resolvedDebtAssetId,
            isDebtPayoff: resolvedIsDebtPayoff ? true : undefined,
            excludeFromBudget: resolvedExcludeFromBudget ? true : undefined,
            updatedAt: now,
          },
        };

        if (startsSeries) {
          // The edit above is saved whatever happens here: a failure says so instead of asking to save it twice.
          const started = await startSeries(ownerId, saved.row, data, now).catch((error: unknown) => {
            console.error('Error starting a series from a saved row:', error);
            return null;
          });
          if (!started) {
            toast.error('Le modifiche sono salvate, ma la ricorrenza non è stata completata. Controlla i movimenti prima di riprovare.');
          } else {
            saved = { id: expense.id, row: started.row };
            toast.success(
              started.count === 0
                ? 'Spesa aggiornata con successo'
                : `Spesa aggiornata: ${started.count === 1 ? 'creata un’altra voce' : `create altre ${started.count} voci`} della serie`
            );
          }
        } else {
          toast.success(data.type === 'transfer' ? 'Trasferimento aggiornato con successo' : isAccrual ? 'Accantonamento aggiornato' : 'Spesa aggiornata con successo');
        }
      } else {
        // Every row of the shape carries its account; the rows already happened move it now
        // (in one transaction, BEFORE the success toast), the ones to come on their own date.
        // A row with a fee writes the pair in one batch, a series one pair per occurrence
        // (lib/utils/expenseFee.ts).
        const { ids: result, parents, appliedEffects, appliedDebtRows } = await createExpenseSettledOnDate(
          ownerId,
          expenseData,
          category.name,
          subCategoryName,
          now,
          newFee
        );
        // The first parent written — a series hands its first occurrence, the fees are not parents.
        saved = parents.length > 0 ? { id: result[0], row: parents[0] } : null;
        // The instalments already happened repay their loan now, in date order.
        const debtMoved = await applyDebtRepayments(appliedDebtRows);
        if ((await applyBalanceEffects(appliedEffects)) || debtMoved) {
          queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
        }

        // The ids list the parents first, then the fees: the counts name the parents.
        const parentCount = newFee ? result.length / 2 : result.length;
        const withFee = newFee ? ' con commissione' : '';
        if (data.type === 'transfer') {
          toast.success(newFee ? 'Trasferimento e commissione creati con successo' : 'Trasferimento creato con successo');
        } else {
          if (expenseData.isInstallment || expenseData.isRecurring) {
            if (expenseData.isInstallment) {
              const total =
                expenseData.installmentMode === 'auto'
                  ? expenseData.installmentTotalAmount
                  : expenseData.installmentAmounts?.reduce((sum, amt) => sum + amt, 0);
              toast.success(
                `${parentCount} rate${withFee} create con successo (Totale: ${formatCurrency(total || 0)})`
              );
            } else if (isRenewal && renewalOf) {
              const dates = result.slice(0, parentCount).length > 0 ? parents.map((row) => row.date) : [];
              toast.success(
                dates.length > 0
                  ? describeRenewed(reminderName(renewalOf.template), parentCount, dates[0], dates[dates.length - 1])
                  : `${parentCount} voci ricorrenti${withFee} create con successo`
              );
            } else {
              toast.success(`${parentCount} voci ricorrenti${withFee} create con successo`);
            }
          } else {
            toast.success(isAccrual ? 'Accantonamento registrato' : newFee ? 'Spesa e commissione create con successo' : 'Spesa creata con successo');
          }
        }
      }

      // What avanza goes where the reader said, after the expense that used the rest is written. The expense
      // is saved whatever happens here: a failure says so, and the leftover stays set aside.
      const settled = await settleLeftovers(ownerId, leftovers.map((item) => item.id), leftoverChoice === 'move' ? leftoverTarget : undefined);
      if (!settled) toast.error('La spesa è salvata, ma quanto avanza è rimasto accantonato: puoi sistemarlo dal riquadro Accantonamenti.');

      // Refresh the Cost Centers tab: its spend stats are derived from expenses,
      // so any create/edit (including adding, changing, or clearing a cost center)
      // must invalidate the shared ['cost-centers', userId] cache. Always fired —
      // an edit may move a transaction out of a center just as easily as into one.
      queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(ownerId) });
      // Reading them again is what creates, moves or removes the purchase behind this row.
      queryClient.invalidateQueries({ queryKey: queryKeys.externalPortfolios.byOwner(ownerId) });

      onSuccess?.(saved);
      onClose();
    };

    try {
      await save();
    } catch (error) {
      console.error('Error saving expense:', error);
      setStatus({ phase: 'error', message: describeWriteError(error) });
    }
  };

  const isTypePicker = !isEdit && !isRenewal && step === 1;
  const inJar = !isTypePicker && jarKinds !== null;

  // Both titles follow the SELECTED type, not the stored one: in edit mode the type is
  // now changeable, and a header still saying "Modifica entrata" while the form has
  // been switched to a spesa would contradict the control right below it. On step 1 no
  // type has been chosen yet, so the header names the flow instead.
  const dialogTitle = isTypePicker
    ? 'Che cosa vuoi registrare?'
    : inJar
      ? 'Salvadanaio'
    : isRenewal
      ? 'Rinnova la ricorrenza'
      : isAccrual
      ? isEdit ? 'Modifica accantonamento' : 'Nuovo accantonamento'
      : isEdit
      ? EDIT_TITLES[selectedType]
      : CREATE_TITLES[selectedType];

  // The eyebrow carries the context and, after a centred dot, the scope — which is where the
  // type badge went: a Badge beside the title was a second label register for the same fact.
  // The scope names ONE row's type, so it takes the picker's singular label («Spesa»)
  // and not `EXPENSE_TYPE_LABELS`, which is the plural of a category group («Spese»).
  const dialogEyebrow = isTypePicker
    ? 'Nuova voce · Passo 1 di 2'
    // Step 2 keeps the counter: the eyebrow used to drop from «Passo 1 di 2» to the type alone.
    : `${isEdit ? 'Modifica voce' : isRenewal ? 'Rinnovo' : 'Nuova voce · Passo 2 di 2'} · ${inJar ? 'Salvadanaio' : isAccrual ? PROVISION_LABEL : (TYPE_OPTIONS.find((o) => o.value === selectedType)?.label ?? '')}`;

  const reading = describeModalStatus(isSubmitting ? { phase: 'submitting' } : status, {
    idle: isTypePicker ? EXPENSE_TYPE_PICKER_READING : inJar ? [{ text: JARS_READING }] : isAccrual ? [{ text: describeAccrualIntent(selectedDate) }] : describeExpenseIntent(selectedType),
    submitting: isEdit ? 'Sto salvando le modifiche.' : 'Sto registrando la voce.',
  });

  const submitLabel = isSubmitting ? 'Salvataggio...' : isEdit ? 'Salva modifiche' : isRenewal ? 'Rinnova' : 'Crea voce';

  /**
   * Re-point the category when the type changes.
   *
   * Categories belong to exactly one type, so the current selection is always invalid
   * afterwards. Rather than clearing it outright, look for the same-named category under
   * the new type — the common reason to change the type at all is that the row was filed
   * under the wrong one of two same-named categories.
   */
  const handleTypeChange = useCallback(
    (nextType: ExpenseType) => {
      const match = resolveEquivalentCategory(
        categories,
        getValues('categoryId'),
        getValues('subCategoryId'),
        nextType
      );
      setValue('categoryId', match?.categoryId ?? '');
      setValue('subCategoryId', match?.subCategoryId ?? '');
    },
    [categories, getValues, setValue]
  );

  /**
   * Picks the type in step 1 and advances to the form.
   *
   * Goes through `handleTypeChange` rather than setting the type alone: the picker can be
   * re-opened from "Cambia tipo" with a category already selected, and that category belongs to
   * the type the user is leaving. The `isRecurring` reset mirrors the edit-mode Select —
   * recurrence exists only for the spending types (`canTypeRecur`).
   */
  const handleTypeSelect = useCallback(
    (nextType: ExpenseType, accrual: boolean) => {
      setIsAccrual(accrual);
      if (accrual) {
        setValue('isRecurring', false);
        setValue('isInstallment', false);
      }
      handleTypeChange(nextType);
      setValue('type', nextType);
      if (!canTypeRecur(nextType)) {
        setValue('isRecurring', false);
      }
      setStep(2);
    },
    [handleTypeChange, setValue, setStep, setIsAccrual]
  );

  /** To the salvadanaio form; `null` = from the picker, where the kind is the form's first question. */
  const openJar = (kind: JarMovementKind | null) => {
    setStatus({ phase: 'idle' });
    setJarKinds(kind ? [kind] : ['income', 'savings', 'spending']);
    setStep(2);
  };
  const backToPicker = () => {
    setStatus({ phase: 'idle' });
    setJarKinds(null);
    setStep(1);
  };
  // A single new income or spending can go through a salvadanaio; the spending only once there is one to spend from.
  const canUseJar = !isEdit && !isRenewal && !isAccrual && (selectedType === 'income' || (selectedType === 'variable' && hasJars));
  const jarPill = (
    <SegmentedPill
      size="sm"
      semantics="radio"
      options={selectedType === 'income' ? INCOME_JAR_OPTIONS : SPENDING_JAR_OPTIONS}
      value={inJar ? 'jar' : 'counted'}
      onChange={(next) => (next === 'jar' ? openJar(selectedType === 'income' ? 'income' : 'spending') : setJarKinds(null))}
      layoutId="expense-jar"
      ariaLabel="Dove conta questo movimento"
    />
  );

  /**
   * What the reader needs to know before saving a type change, and nothing more.
   *
   * Crossing a balance boundary is the loud part: leaving or entering the transfer
   * type re-shapes which accounts move, while crossing the income line flips the
   * sign and corrects the linked account by twice the figure. The budget note tells
   * the user which totals silently gain or lose this row. The series note only
   * appears when the row actually belongs to one.
   */
  const typeChangeNotice = useMemo(() => {
    if (!expense || selectedType === expense.type) return null;

    const wasTransfer = expense.type === 'transfer';
    const isTransfer = selectedType === 'transfer';

    const notices: string[] = [];
    if (wasTransfer && !isTransfer) {
      notices.push(
        'Era un trasferimento: il movimento verrà stornato da entrambi i conti e il nuovo importo applicato al conto selezionato.'
      );
      notices.push('La voce entrerà nei totali di spesa/entrata e nei budget, se configurati.');
      if (savedFee.fee) {
        notices.push('La sua commissione verrà eliminata e il conto di origine riaccreditato di quanto aveva pagato.');
      }
    } else if (!wasTransfer && isTransfer) {
      notices.push(
        "Diventerà un trasferimento: l'effetto sul conto attuale verrà stornato e verranno aggiornati i saldi di origine e destinazione."
      );
      notices.push('I trasferimenti non rientrano nei totali di spesa/entrata né nei budget.');
    } else {
      if ((expense.type === 'income') !== (selectedType === 'income')) {
        notices.push(
          `L'importo cambierà segno (da ${EXPENSE_TYPE_LABELS[expense.type]} a ${EXPENSE_TYPE_LABELS[selectedType]}) e il saldo del conto collegato verrà corretto.`
        );
      }
      notices.push('La voce passerà ai budget della nuova categoria, se ne hai configurati.');
    }
    if (expense.type === 'debt' && expense.debtAssetId) {
      notices.push('Non sarà più una rata del mutuo: la quota capitale che aveva ridotto il debito dell’immobile torna sul debito.');
    }
    if (expense.recurringParentId || expense.installmentParentId) {
      notices.push('Fa parte di una serie: il cambio riguarda solo questa voce.');
    }
    return notices.join(' ');
  }, [expense, selectedType, savedFee.fee]);

  const formBodyProps: FormBodyProps = {
    form,
    onSubmit,
    onInvalid,
    selectedType,
    selectedCategoryId,
    watchedSubCategoryId,
    watchedLinkedCashAssetId,
    watchedTransferCashAssetId,
    watchedIsInstallment,
    watchedInstallmentCount,
    watchedInstallmentTotalAmount,
    watchedInstallmentStartDate,
    watchedInstallmentAmounts,
    selectedIsRecurring,
    selectedRecurringFrequency,
    recurrencePreview,
    expense,
    loadingCategories,
    cashAssets,
    costCenters,
    costCentersEnabled,
    selectedCostCenterId,
    setSelectedCostCenterId,
    splitEnabled,
    paymentPortfolios,
    paymentChoice,
    familyMembers,
    personalMemberId,
    setPersonalMemberId,
    availableCategories,
    availableSubCategories,
    onCreateCategory: handleCreateCategory,
    onCreateSubCategory: handleCreateSubCategory,
    isAccrual,
    provisionDue,
    setProvisionDue,
    typeLocked: expense?.provision === 'use',
    jarChoice: canUseJar ? jarPill : null,
    provisionBlock:
      availableProvisions.length > 0 && selectedDate ? (
        <ProvisionUseBlock
          ownerId={ownerId}
          available={availableProvisions}
          chosenIds={chosenProvisionIds}
          onToggle={toggleProvision}
          applied={appliedProvisions}
          total={watchedAmount ?? 0}
          date={selectedDate}
          hasAccount={!!watchedLinkedCashAssetId && watchedLinkedCashAssetId !== '__none__'}
          draft={provisionDraft}
          editingId={expense?.id}
          leftoverChoice={leftoverChoice}
          onLeftoverChoice={setLeftoverChoice}
          moveTargetId={leftoverTargetId}
          onMoveTarget={setLeftoverTargetId}
          categories={categories}
        />
      ) : null,
    onTypeChange: handleTypeChange,
    onBackToTypePicker: isEdit || isRenewal ? undefined : backToPicker,
    isRenewal,
    canStart,
    typeChangeNotice,
    feeEnabled,
    feeHint,
    isFeeRowEdit,
    transferDestinations,
    loans,
    watchedIsDebtPayoff,
    watchedDebtAssetId,
    watchedExcludeFromBudget,
    watchedAskDebitCheck,
    debtRepaymentHint,
    advancedOpen,
    setAdvancedOpen,
  };

  return (
    <>
      <ResponsiveModal
        open={open}
        onClose={onClose}
        eyebrow={dialogEyebrow}
        title={dialogTitle}
        reading={reading}
        width="lg"
        returnFocusTo={returnFocusTo}
        footer={
          /* Step 1 has nothing to submit: picking a card IS the action, so the only footer
             control is the way out. The modal lays the buttons out — «Annulla» then the
             primary in DOM order — so no caller branches on the viewport any more. */
          isTypePicker ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Annulla
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                Annulla
              </Button>
              <Button type="submit" form={inJar ? JAR_FORM_ID : 'expense-form'} disabled={isSubmitting || (inJar && status.phase === 'submitting')}>
                {inJar ? 'Registra' : submitLabel}
              </Button>
            </>
          )
        }
      >
        {isTypePicker ? (
          <ExpenseTypePicker selectedType={selectedType} accrualSelected={isAccrual} onSelect={handleTypeSelect} onSelectJar={() => openJar(null)} />
        ) : inJar && ownerId ? (
          <JarMovementForm
            key={jarKinds.join()}
            id={JAR_FORM_ID}
            ownerId={ownerId}
            kinds={jarKinds}
            initial={{ amount: watchedAmount, date: selectedDate ? getItalyDateIso(selectedDate) : undefined, note: getValues('notes') }}
            header={
              <>
                <button type="button" onClick={backToPicker} className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors duration-150 hover:text-foreground">
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Cambia tipo
                </button>
                {jarKinds.length === 1 && jarPill}
              </>
            }
            onStatus={setStatus}
            onDone={onClose}
          />
        ) : (
          <ExpenseFormBody {...formBodyProps} />
        )}
      </ResponsiveModal>

      <CategoryManagementDialog
        open={categoryDialogOpen}
        onClose={() => { setCategoryDialogOpen(false); setCategoryInitialName(''); setCategoryEditTarget(null); setSubCategoryInitialName(''); }}
        onSuccess={handleCategoryCreated}
        category={categoryEditTarget ?? undefined}
        initialType={selectedType}
        initialName={categoryInitialName}
        initialSubCategoryName={subCategoryInitialName}
        spendingRolesEnabled={spendingRolesEnabled}
      />
    </>
  );
}
