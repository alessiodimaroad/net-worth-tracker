'use client';

/**
 * One movement of a salvadanaio (doc/guide/salvadanai.md): how much, when, in which one, for which cost center.
 * The same form records it from «Nuova voce» (an income or a spending) and corrects it from its row. The salvadanaio can
 * be created here too; alone, it is `JarCreateForm`. `savings` is only corrected: nothing records a new one (D-CF60).
 */

import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CostCenterSelect, NO_COST_CENTER } from '@/components/cashflow/cost-centers/CostCenterSelect';
import { useAssets } from '@/lib/hooks/useAssets';
import { useChangeSavingsJars, useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { useCostCenters } from '@/lib/hooks/useCostCenters';
import { useSettings } from '@/lib/hooks/useSettings';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { describeJarKind, summarizeJars } from '@/lib/utils/savingsJars';
import type { JarMovement, NewJarMovementKind, SavingsJarsChange } from '@/types/savingsJars';

const NEW_JAR = '__new__';

interface JarMovementFormProps {
  id: string;
  ownerId: string;
  /** What a new movement is; one being corrected keeps its own. */
  kind?: NewJarMovementKind;
  /** The movement being corrected; absent = a new one. */
  editing?: JarMovement;
  /** What the reader had already typed in the ordinary form. */
  initial?: { amount?: number; date?: string; note?: string; costCenterId?: string };
  /** Above the fields: the way back to the ordinary form. */
  header?: ReactNode;
  onStatus: (status: ModalStatus) => void;
  onDone: () => void;
}

export function JarMovementForm({ id, ownerId, kind: newKind = 'income', editing, initial, header, onStatus, onDone }: Readonly<JarMovementFormProps>) {
  const { data: document } = useSavingsJars(ownerId);
  const { data: assets } = useAssets(ownerId);
  const { data: centers } = useCostCenters(ownerId);
  const centersEnabled = useSettings(ownerId).data?.costCentersEnabled ?? false;
  const change = useChangeSavingsJars(ownerId);
  const items = summarizeJars(document);
  const accounts = (assets ?? []).filter((asset) => asset.type === 'cash' && asset.assetClass === 'cash' && asset.currency === 'EUR' && !asset.mealVouchers?.length);

  const kind = editing?.kind ?? newKind;
  const [amount, setAmount] = useState(() => {
    const start = editing?.amount ?? initial?.amount;
    return start !== undefined && start > 0 ? String(start) : '';
  });
  const [date, setDate] = useState(() => editing?.date ?? initial?.date ?? getItalyDateIso(new Date()));
  const [note, setNote] = useState(editing?.note ?? initial?.note ?? '');
  const [accountId, setAccountId] = useState(editing?.accountId ?? '');
  const [centerId, setCenterId] = useState(editing?.costCenterId ?? initial?.costCenterId ?? NO_COST_CENTER);
  const [jarChoice, setJarChoice] = useState<string | null>(editing?.jarId ?? null);
  const [name, setName] = useState('');
  const [opening, setOpening] = useState('');

  const jarId = jarChoice ?? (items.length > 0 ? items[0].jar.id : NEW_JAR);
  const isNew = jarId === NEW_JAR;

  const linkableCenters = (centers ?? []).filter((center) => !center.archivedAt || center.id === centerId);
  // A center deleted since reads as none, and the next save drops it; not yet read, it is kept.
  const shownCenterId = !centers || linkableCenters.some((center) => center.id === centerId) ? centerId : NO_COST_CENTER;

  const refuse = (message: string) => onStatus({ phase: 'error', message });

  const buildChange = (): SavingsJarsChange | string => {
    if (!document) return 'Non ho ancora letto i salvadanai: riprova tra poco.';
    const already = opening.trim() === '' ? 0 : Number(opening);
    if (isNew && !name.trim()) return 'Dai un nome al salvadanaio.';
    if (isNew && !(already >= 0)) return '«Quanto c’è già» non può essere negativo.';
    const jar = isNew ? { create: { name: name.trim(), opening: already } } : { id: jarId };
    if (amount.trim() === '') return 'Scrivi l’importo.';
    const value = Number(amount);
    if (!(value > 0)) return 'L’importo deve essere maggiore di zero.';
    if (date > getItalyDateIso(new Date())) return 'La data è nel futuro: scegli oggi o un giorno passato.';
    if (kind === 'savings' && !accountId) return 'Scegli il conto da cui prendi i soldi.';
    const movement = { kind, amount: value, date, note: note.trim() || undefined, accountId: kind === 'savings' ? accountId : undefined, costCenterId: kind === 'savings' || shownCenterId === NO_COST_CENTER ? undefined : shownCenterId };
    return editing ? { action: 'updateMovement', id: editing.id, movement: { ...movement, jarId } } : { action: 'add', jar, movement: { ...movement, kind: newKind } };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next = buildChange();
    if (typeof next === 'string') return refuse(next);
    onStatus({ phase: 'submitting' });
    try {
      await change.mutateAsync(next);
    } catch (error) {
      console.error('Error saving a salvadanaio:', error);
      refuse(describeWriteError(error));
      return;
    }
    toast.success(editing ? 'Movimento aggiornato' : kind === 'spending' ? 'Spesa pagata dal salvadanaio' : 'Entrata messa nel salvadanaio');
    onStatus({ phase: 'idle' });
    onDone();
  };

  return (
    <form id={id} onSubmit={(event) => void submit(event)} className="space-y-5" noValidate>
      {header}

      <p className="text-xs leading-[1.5] text-muted-foreground">{describeJarKind(kind)}</p>

      <div className="space-y-2">
        <Label htmlFor={`${id}-jar`}>Salvadanaio *</Label>
        {items.length > 0 && (
          <Select value={jarId} onValueChange={setJarChoice}>
            <SelectTrigger id={`${id}-jar`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map(({ jar, balance }) => (
                <SelectItem key={jar.id} value={jar.id}>
                  {jar.name} ({cachedFormatCurrencyEUR(balance)})
                </SelectItem>
              ))}
              {!editing && kind === 'income' && <SelectItem value={NEW_JAR}>Nuovo salvadanaio</SelectItem>}
            </SelectContent>
          </Select>
        )}
        {isNew && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input id={items.length > 0 ? `${id}-name` : `${id}-jar`} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="es. Viaggio" aria-label="Nome del salvadanaio" />
            <div className="space-y-2">
              <Input id={`${id}-opening`} type="number" step="0.01" min="0" value={opening} onChange={(event) => setOpening(event.target.value)} placeholder="Quanto c’è già (€)" aria-label="Quanto c’è già (€)" aria-describedby={`${id}-opening-hint`} />
              <p id={`${id}-opening-hint`} className="text-xs text-muted-foreground">I soldi messi via prima di oggi: non diventano un’entrata.</p>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${id}-amount`}>
            Importo (euro) *
          </Label>
          <Input id={`${id}-amount`} type="number" step="0.01" min="0" placeholder="0,00" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${id}-date`}>Data *</Label>
          <DateField id={`${id}-date`} value={date} onChange={(iso) => iso && setDate(iso)} />
        </div>
      </div>

      {kind === 'savings' && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-account`}>Da quale conto *</Label>
          {accounts.length > 0 ? (
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger id={`${id}-account`}>
                <SelectValue placeholder="Scegli il conto" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-xs text-muted-foreground">Non hai conti in euro: creane uno in Patrimonio.</p>
          )}
        </div>
      )}

      {kind !== 'savings' && centersEnabled && linkableCenters.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-center`}>
            Centro di Costo <span className="font-normal text-muted-foreground">(opzionale)</span>
          </Label>
          <CostCenterSelect id={`${id}-center`} centers={linkableCenters} value={shownCenterId} onChange={setCenterId} />
          <p className="text-xs text-muted-foreground">Nel centro si conta, nel mese no.</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor={`${id}-note`}>
          Note <span className="font-normal text-muted-foreground">(opzionale)</span>
        </Label>
        <Input id={`${id}-note`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
      </div>
    </form>
  );
}
