'use client';

/** «Versamento per»: the expense form's choice of the portfolio outside the wealth a row feeds. */

import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { listPaymentChoices, NO_PAYMENT } from '@/lib/utils/externalPaymentChoice';
import type { ExternalPortfolio } from '@/types/externalPortfolios';

interface PaymentFieldProps {
  portfolios: readonly ExternalPortfolio[];
  value: string;
  onChange: (value: string) => void;
  /** A series or an instalment plan: every row buys on its own day. */
  isSeries: boolean;
}

export function PaymentField({ portfolios, value, onChange, isSeries }: PaymentFieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor="externalPayment">Versamento per</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="externalPayment" aria-describedby="externalPayment-hint" className="w-full max-desktop:h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_PAYMENT}>Nessuno, è una spesa e basta</SelectItem>
          {listPaymentChoices(portfolios).map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value !== NO_PAYMENT && (
        <p id="externalPayment-hint" className="text-xs text-muted-foreground">
          {isSeries ? 'Ogni rata resta una spesa, e compra le quote la sera del suo giorno.' : 'Resta una spesa. Le quote si creano al prezzo di quel giorno.'}
        </p>
      )}
    </div>
  );
}
