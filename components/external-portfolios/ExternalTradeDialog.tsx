'use client';

/**
 * One operation of a portfolio outside the wealth. Typed here it creates no expense; one born from an
 * expense changes its quantity and price alone, since day and amount are the expense's.
 */

import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useSaveExternalTrade } from '@/lib/hooks/useExternalPortfolios';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { unitsFor } from '@/lib/utils/externalPortfolio';
import { formatDay, formatUnits } from '@/lib/utils/externalPortfolioNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { parseItalianNumber, toItalianInput } from '@/lib/utils/portfolioShareInput';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { ExternalPortfolio, ExternalPrice, ExternalTrade } from '@/types/externalPortfolios';

interface ExternalTradeDialogProps {
  ownerId: string;
  portfolio: ExternalPortfolio;
  prices: Record<string, ExternalPrice>;
  /** Units held today, by instrument id. */
  heldUnits: Record<string, number>;
  /** Absent = a new one. */
  trade?: ExternalTrade;
  onClose: () => void;
}

export function ExternalTradeDialog({ ownerId, portfolio, prices, heldUnits, trade, onClose }: ExternalTradeDialogProps) {
  const id = useId();
  const isDemo = useDemoMode();
  const save = useSaveExternalTrade(ownerId, portfolio.id);
  const fromExpense = trade?.expenseId !== undefined;
  const [today] = useState(() => getItalyDateIso());
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [type, setType] = useState<'buy' | 'sell'>(trade?.type ?? 'buy');
  const [instrumentId, setInstrumentId] = useState(trade?.instrumentId ?? portfolio.instruments[0]?.id ?? '');
  const [day, setDay] = useState(trade?.day ?? today);
  const [quantityText, setQuantityText] = useState(trade && trade.quantity > 0 ? toItalianInput(trade.quantity, 6) : '');
  const [priceText, setPriceText] = useState(() => {
    const price = trade ? trade.priceEur : prices[instrumentId]?.eur;
    return price ? toItalianInput(price) : '';
  });
  const [feesText, setFeesText] = useState(trade?.fees ? toItalianInput(trade.fees, 2) : '');

  const quantity = parseItalianNumber(quantityText);
  const price = parseItalianNumber(priceText);
  const fees = parseItalianNumber(feesText);
  const problem = !instrumentId ? 'Scegli lo strumento.' : !day ? 'Scegli la data.' : !price ? 'Scrivi il prezzo.' : !quantity ? 'Scrivi le quote.' : fees === null ? 'Le commissioni non sono un numero.' : null;
  // With the price alone, an expense's units are its amount divided by it.
  const suggested = fromExpense && price ? unitsFor(Math.max(0, (trade.contributedEur ?? 0) - (fees ?? 0)), price) : 0;

  const pickInstrument = (next: string) => {
    setInstrumentId(next);
    if (!trade) setPriceText(prices[next] ? toItalianInput(prices[next].eur) : '');
  };

  const handleSave = async () => {
    if (problem || !quantity || !price || isDemo) return;
    setStatus({ phase: 'submitting' });
    const figures = { quantity, priceEur: price, fees: fees ?? 0 };
    const payload = fromExpense ? figures : { instrumentId, type, day, ...figures };
    await runGuarded(
      async () => {
        await save.mutateAsync({ id: trade?.id ?? null, trade: payload });
        toast.success(trade ? 'Operazione corretta' : 'Operazione registrata');
        onClose();
      },
      (error) => setStatus({ phase: 'error', message: describeWriteError(error) })
    );
  };

  return (
    <ResponsiveModal
      open
      onClose={onClose}
      width="md"
      eyebrow={portfolio.name}
      title={trade ? 'Correggi l’operazione' : 'Registra un’operazione'}
      reading={describeModalStatus(status, {
        idle: fromExpense
          ? [{ text: 'Viene da una spesa di ' }, { text: cachedFormatCurrencyEUR(trade.contributedEur ?? 0), mono: true }, { text: ` del ${formatDay(trade.day)}. Dopo una correzione l’app non ricalcola più quote e prezzo.` }]
          : [{ text: 'Per vendite e ribilanciamenti dentro il piano: non crea una spesa e non muove i tuoi conti.' }],
        submitting: 'Sto salvando l’operazione.',
      })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={!!problem || isDemo || save.isPending}>
            {save.isPending ? 'Salvataggio...' : trade ? 'Salva correzione' : 'Registra'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!fromExpense && (
          <>
            <SegmentedPill<'buy' | 'sell'>
              size="sm"
              semantics="radio"
              layoutId="external-trade-type"
              ariaLabel="Tipo di operazione"
              options={[
                { value: 'buy', label: 'Acquisto' },
                { value: 'sell', label: 'Vendita' },
              ]}
              value={type}
              onChange={setType}
            />
            <div className="space-y-2">
              <Label htmlFor={`${id}-instrument`}>Strumento</Label>
              <Select value={instrumentId} onValueChange={pickInstrument}>
                <SelectTrigger id={`${id}-instrument`} className="w-full max-desktop:h-11">
                  <SelectValue placeholder="Da scegliere" />
                </SelectTrigger>
                <SelectContent>
                  {portfolio.instruments.map((instrument) => (
                    <SelectItem key={instrument.id} value={instrument.id}>
                      {instrument.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {type === 'sell' && <p className="text-xs text-muted-foreground">Oggi ne ha {formatUnits(heldUnits[instrumentId] ?? 0)}.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-day`}>Data</Label>
              <DateField id={`${id}-day`} value={day} max={today} onChange={setDay} />
            </div>
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor={`${id}-price`}>Prezzo, in euro</Label>
            <Input id={`${id}-price`} type="text" inputMode="decimal" value={priceText} onChange={(event) => setPriceText(event.target.value)} className="font-mono tabular-nums" />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-quantity`}>Quote</Label>
            <Input id={`${id}-quantity`} type="text" inputMode="decimal" value={quantityText} onChange={(event) => setQuantityText(event.target.value)} className="font-mono tabular-nums" />
          </div>
        </div>
        {suggested > 0 && suggested !== quantity && (
          <Button type="button" variant="outline" size="sm" className="h-11 desktop:h-8" onClick={() => setQuantityText(toItalianInput(suggested, 6))}>
            Usa {formatUnits(suggested)} quote
          </Button>
        )}
        <div className="space-y-2">
          <Label htmlFor={`${id}-fees`}>
            {type === 'sell' ? 'Commissioni e tasse, in euro' : 'Commissioni, in euro'} <span className="font-normal text-muted-foreground">(opzionale)</span>
          </Label>
          <Input id={`${id}-fees`} type="text" inputMode="decimal" value={feesText} onChange={(event) => setFeesText(event.target.value)} className="w-32 font-mono tabular-nums" />
        </div>
        {quantity !== null && quantity > 0 && !!price && (
          <p role="status" className="text-[13px] text-muted-foreground">
            In tutto <span className="font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(quantity * price + (type === 'sell' ? -(fees ?? 0) : (fees ?? 0)))}</span>
          </p>
        )}
      </div>
    </ResponsiveModal>
  );
}
