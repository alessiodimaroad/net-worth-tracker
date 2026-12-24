'use client';

import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { formatCurrency } from '@/lib/utils/formatters';
import { countMealVouchers, describeVoucherTotal, type VoucherValueDraft } from '@/lib/utils/mealVouchers';

interface MealVoucherFieldsProps {
  enabled: boolean;
  drafts: readonly VoucherValueDraft[];
  balance: number;
  error?: string;
  today: string;
  onEnabledChange: (enabled: boolean) => void;
  onDraftsChange: (drafts: VoucherValueDraft[]) => void;
}

/** «Sono buoni pasto»: what one voucher is worth, and from which day it is worth something else (lib/utils/mealVouchers.ts). */
export function MealVoucherFields({ enabled, drafts, balance, error, today, onEnabledChange, onDraftsChange }: MealVoucherFieldsProps) {
  const patch = (index: number, change: Partial<VoucherValueDraft>) => onDraftsChange(drafts.map((draft, i) => (i === index ? { ...draft, ...change } : draft)));
  const onlyValue = drafts.length === 1 ? Number(drafts[0].value.replace(',', '.')) : 0;
  const count = onlyValue > 0 && balance > 0 ? countMealVouchers('', balance, [{ value: onlyValue }], [], today) : null;
  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <Label htmlFor="isMealVoucher">Sono buoni pasto</Label>
          <p className="text-xs text-muted-foreground">Ticket restaurant, non un conto vero: in Cashflow leggi quanti buoni ti restano</p>
        </div>
        <Switch id="isMealVoucher" checked={enabled} onCheckedChange={onEnabledChange} />
      </div>
      {enabled && (
        <div className="mt-4 space-y-3">
          {drafts.map((draft, index) => (
            <div key={index} className="flex items-end gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor={index === 0 ? 'mealVouchers' : `mealVoucherValue-${index}`}>{index === 0 ? 'Valore di un buono (€)' : 'Nuovo valore (€)'}</Label>
                <Input
                  id={index === 0 ? 'mealVouchers' : `mealVoucherValue-${index}`}
                  inputMode="decimal"
                  placeholder="5,50"
                  value={draft.value}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => patch(index, { value: event.target.value })}
                />
              </div>
              {index > 0 && (
                <>
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label htmlFor={`mealVoucherFrom-${index}`}>Per gli accrediti dal</Label>
                    <DateField id={`mealVoucherFrom-${index}`} value={draft.from} onChange={(from) => patch(index, { from })} />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="shrink-0 max-desktop:h-11 max-desktop:w-11" aria-label={`Togli il valore ${index + 1}`} onClick={() => onDraftsChange(drafts.filter((_, i) => i !== index))}>
                    <X className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          ))}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {count && !error && (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">{formatCurrency(balance)}</span> sono {describeVoucherTotal(count.count).toLowerCase()}
              {count.rest > 0 && <> e avanzano <span className="font-mono tabular-nums">{formatCurrency(count.rest)}</span></>}.
            </p>
          )}
          <Button type="button" variant="outline" size="sm" className="max-desktop:h-11" onClick={() => onDraftsChange([...drafts, { value: '', from: today }])}>
            <Plus className="h-4 w-4" />
            Il valore è cambiato
          </Button>
          {drafts.length > 1 && (
            <p className="text-xs text-muted-foreground">I buoni già accreditati tengono il loro valore, e si spendono per primi.</p>
          )}
        </div>
      )}
    </div>
  );
}
