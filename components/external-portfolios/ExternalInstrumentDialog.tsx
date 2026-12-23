'use client';

/**
 * One instrument of a portfolio outside the wealth: name, ticker, line of the target. It never becomes
 * an asset. Without a ticker the market gives no price, so today's is typed here.
 */

import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { usePatchExternalPortfolio } from '@/lib/hooks/useExternalPortfolios';
import { ASSET_CLASS_LABELS, ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { parseItalianNumber, toItalianInput } from '@/lib/utils/portfolioShareInput';
import { lineKey, lineLabel } from '@/lib/utils/portfolioTargets';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { ExternalInstrument, ExternalPortfolio } from '@/types/externalPortfolios';

interface ExternalInstrumentDialogProps {
  ownerId: string;
  portfolio: ExternalPortfolio;
  /** Absent = a new one. */
  instrument?: ExternalInstrument;
  onClose: () => void;
}

const TICKER = /^[A-Za-z0-9.^=-]{1,20}$/;

export function ExternalInstrumentDialog({ ownerId, portfolio, instrument, onClose }: ExternalInstrumentDialogProps) {
  const id = useId();
  const isDemo = useDemoMode();
  const save = usePatchExternalPortfolio(ownerId, portfolio.id);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [name, setName] = useState(instrument?.name ?? '');
  const [ticker, setTicker] = useState(instrument?.ticker ?? '');
  const [priceText, setPriceText] = useState(instrument?.manualPrice ? toItalianInput(instrument.manualPrice.eur) : '');

  // The target's own lines first: an instrument outside them has no order to follow.
  const targetLines = portfolio.lines.map(({ assetClass, subCategory }) => ({ assetClass, ...(subCategory ? { subCategory } : {}) }));
  const others = ASSET_CLASS_SEQUENCE.filter((assetClass) => assetClass !== 'cash' && !targetLines.some((line) => line.assetClass === assetClass)).map((assetClass) => ({ assetClass }));
  const lines: Array<Pick<ExternalInstrument, 'assetClass' | 'subCategory'>> = [...targetLines, ...others];
  const saved = instrument ? lines.find((line) => lineKey(line) === lineKey(instrument)) : lines[0];
  const [picked, setPicked] = useState(saved ? lineKey(saved) : '');
  const line = lines.find((candidate) => lineKey(candidate) === picked);

  const symbol = ticker.trim().toUpperCase();
  const price = parseItalianNumber(priceText);
  const problem = !name.trim()
    ? 'Manca il nome.'
    : symbol && !TICKER.test(symbol)
      ? 'Il ticker può avere solo lettere, numeri, punto e trattino.'
      : price === null
        ? 'Il prezzo non è un numero.'
        : !line
          ? 'Scegli la voce del target.'
          : null;

  const handleSave = async () => {
    if (problem || !line || isDemo) return;
    setStatus({ phase: 'submitting' });
    const input = { ...(instrument ? { id: instrument.id } : {}), name: name.trim(), ...(symbol ? { ticker: symbol } : {}), ...line, ...(price ? { manualPriceEur: price } : {}) };
    await runGuarded(
      async () => {
        await save.mutateAsync({ instrument: input });
        toast.success(instrument ? 'Strumento aggiornato' : 'Strumento aggiunto');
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
      title={instrument ? 'Modifica strumento' : 'Aggiungi uno strumento'}
      reading={describeModalStatus(status, {
        idle: [{ text: 'Resta in questo piano: non compare tra i tuoi asset e non conta nel tuo patrimonio.' }],
        submitting: 'Sto salvando lo strumento e cercando i suoi prezzi.',
      })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={!!problem || isDemo || save.isPending}>
            {save.isPending ? 'Salvataggio...' : instrument ? 'Salva modifiche' : 'Aggiungi'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>Nome</Label>
          <Input id={`${id}-name`} value={name} maxLength={80} placeholder="es. ETF azionario mondiale" onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-ticker`}>
            Ticker di Yahoo Finance <span className="font-normal text-muted-foreground">(opzionale)</span>
          </Label>
          <Input id={`${id}-ticker`} value={ticker} maxLength={20} placeholder="es. VWCE.DE" autoCapitalize="characters" autoComplete="off" onChange={(event) => setTicker(event.target.value)} />
          <p className="text-xs leading-[1.45] text-muted-foreground">Con il ticker l’app trova il prezzo di ogni giorno. Senza, lo scrivi tu a ogni versamento.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-line`}>Voce del target</Label>
          <Select value={picked} onValueChange={setPicked}>
            <SelectTrigger id={`${id}-line`} className="w-full max-desktop:h-11">
              <SelectValue placeholder="Da scegliere" />
            </SelectTrigger>
            <SelectContent>
              {lines.map((option, index) => (
                <SelectItem key={lineKey(option)} value={lineKey(option)}>
                  {index < targetLines.length ? lineLabel(option) : `${ASSET_CLASS_LABELS[option.assetClass]} (fuori dal target)`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!symbol && (
          <div className="space-y-2">
            <Label htmlFor={`${id}-price`}>
              Prezzo di oggi, in euro <span className="font-normal text-muted-foreground">(opzionale)</span>
            </Label>
            <Input id={`${id}-price`} type="text" inputMode="decimal" value={priceText} onChange={(event) => setPriceText(event.target.value)} className="w-32 font-mono tabular-nums" />
          </div>
        )}
        {problem && name.trim() && (
          <p role="status" className="text-[13px] text-warning-foreground">
            {problem}
          </p>
        )}
      </div>
    </ResponsiveModal>
  );
}
