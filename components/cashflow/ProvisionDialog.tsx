'use client';

/**
 * One accantonamento (doc/guide/accantonamenti.md, D-CF43): what was set aside, which expenses used it and
 * what is left, with the two things to do with the rest — «Rendi risparmio» and «Sposta», both in the month
 * it was set aside in. The consequence is on screen before «Conferma».
 */

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR, formatDate } from '@/lib/utils/formatters';
import { describeLeftoverChoice, describeProvisionRow, provisionName } from '@/lib/utils/provisionNarrative';
import type { ProvisionSummary } from '@/lib/utils/provisions';
import type { Expense, ExpenseCategory } from '@/types/expenses';

type Choice = 'keep' | 'release' | 'move';

const CHOICES = [
  { value: 'keep' as const, label: 'Tieni' },
  { value: 'release' as const, label: 'Rendi risparmio' },
  { value: 'move' as const, label: 'Sposta' },
];

interface ProvisionDialogProps {
  /** The accantonamento opened; null keeps the modal closed. */
  item: ProvisionSummary | null;
  ownerId: string;
  categories: readonly ExpenseCategory[];
  isDemo: boolean;
  onClose: () => void;
  onEdit: (row: Expense) => void;
  onChanged: () => Promise<void>;
}

// Module-level: an `import()` inside the component keeps the React Compiler from compiling it.
const loadExpenseService = () => import('@/lib/services/expenseService');

export function ProvisionDialog({ item, ownerId, categories, isDemo, onClose, onEdit, onChanged }: Readonly<ProvisionDialogProps>) {
  const [choice, setChoice] = useState<Choice>('keep');
  const [targetId, setTargetId] = useState('');
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  // The item stays with its modal after a close, so it animates out on its content.
  const [shown, setShown] = useState<ProvisionSummary | null>(item);
  if (item && item !== shown) {
    if (item.row.id !== shown?.row.id) {
      setChoice('keep');
      setTargetId('');
    }
    setStatus({ phase: 'idle' });
    setShown(item);
  }
  if (!shown) return null;

  const { row } = shown;
  const targets = categories.filter((category) => category.type === 'variable' && category.id !== row.categoryId);
  const target = targets.find((category) => category.id === targetId);
  const submitting = status.phase === 'submitting';

  const write = async () => {
    const { releaseProvision, moveProvision } = await loadExpenseService();
    if (choice === 'release') await releaseProvision(ownerId, row.id);
    else if (target) await moveProvision(ownerId, row.id, { categoryId: target.id, categoryName: target.name });
  };
  const confirm = async () => {
    if (choice === 'move' && !target) {
      setStatus({ phase: 'error', message: 'Scegli la categoria in cui spostare quanto resta.' });
      return;
    }
    const done = choice === 'release' ? 'Accantonamento reso risparmio' : 'Accantonamento spostato';
    setStatus({ phase: 'submitting' });
    try {
      await write();
      toast.success(done);
      onClose();
      await onChanged();
    } catch (error) {
      console.error('Error settling an accantonamento:', error);
      setStatus({ phase: 'error', message: describeWriteError(error) });
    }
  };

  return (
    <ResponsiveModal
      open={item !== null}
      onClose={onClose}
      width="sm"
      eyebrow="Cashflow · Accantonamento"
      title={provisionName(row)}
      reading={describeModalStatus(status, {
        idle: [{ text: `${describeProvisionRow(shown)}.` }],
        submitting: 'Sto salvando.',
      })}
      footer={
        choice === 'keep' ? (
          <Button type="button" onClick={() => onEdit(row)} disabled={isDemo}>
            Modifica
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => setChoice('keep')} disabled={submitting}>
              Annulla
            </Button>
            <Button type="button" onClick={() => void confirm()} disabled={submitting || isDemo}>
              {choice === 'release' ? 'Rendi risparmio' : 'Sposta'}
            </Button>
          </>
        )
      }
    >
      <dl className="divide-y divide-border rounded-lg bg-muted px-4 text-[13px]">
        <Line label={`Accantonato il ${formatDate(row.date)}`} value={shown.accrued} />
        {shown.uses.map((use) => (
          <Line key={use.row.id} label={`${provisionName(use.row)}, ${formatDate(use.row.date)}`} value={-use.amount} />
        ))}
        <Line label="Resta" value={shown.left} strong />
      </dl>

      {shown.left > 0 && !isDemo && (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-medium">Di quanto resta</p>
          <SegmentedPill
            size="sm"
            semantics="radio"
            options={CHOICES}
            value={choice}
            onChange={setChoice}
            layoutId="provision-dialog-choice"
            ariaLabel="Che cosa fare di quanto resta"
            disabled={submitting}
          />
          {choice === 'move' && (
            <div className="space-y-2">
              <Label htmlFor="provisionTarget">Nuova categoria</Label>
              <Select value={targetId} onValueChange={setTargetId}>
                <SelectTrigger id="provisionTarget">
                  <SelectValue placeholder="Scegli la categoria" />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <p className="text-xs leading-[1.5] text-muted-foreground">{describeLeftoverChoice(choice, shown.left, row, target?.name ?? null)}</p>
        </div>
      )}
    </ResponsiveModal>
  );
}

function Line({ label, value, strong = false }: Readonly<{ label: string; value: number; strong?: boolean }>) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className={strong ? 'font-medium text-foreground' : 'text-muted-foreground'}>{label}</dt>
      <dd className="shrink-0 font-mono font-medium tabular-nums text-foreground">{cachedFormatCurrencyEUR(value)}</dd>
    </div>
  );
}
