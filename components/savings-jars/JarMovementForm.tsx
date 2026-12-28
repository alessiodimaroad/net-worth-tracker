'use client';

/**
 * One movement of a salvadanaio (doc/guide/salvadanai.md): what kind it is, how much, when, in which one. The same
 * form records it from «Nuova voce» and corrects it from its row; creating the salvadanaio is a choice of the form,
 * with what was already in it, so the old money needs neither an income nor an accantonamento.
 */

import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAssets } from '@/lib/hooks/useAssets';
import { useChangeSavingsJars, useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { describeJarKind, JAR_KIND_LABELS, summarizeJars } from '@/lib/utils/savingsJars';
import type { JarMovement, JarMovementKind, SavingsJarsChange } from '@/types/savingsJars';

const NEW_JAR = '__new__';
const EVERY_KIND: readonly JarMovementKind[] = ['income', 'savings', 'spending'];

interface JarMovementFormProps {
  id: string;
  ownerId: string;
  /** The kinds offered; one alone hides the choice (the income form offers only the income). */
  kinds?: readonly JarMovementKind[];
  /** The movement being corrected; absent = a new one. */
  editing?: JarMovement;
  /** What the reader had already typed in the ordinary form. */
  initial?: { amount?: number; date?: string; note?: string };
  /** Above the fields: the way back to the ordinary form. */
  header?: ReactNode;
  onStatus: (status: ModalStatus) => void;
  onDone: () => void;
}

export function JarMovementForm({ id, ownerId, kinds = EVERY_KIND, editing, initial, header, onStatus, onDone }: Readonly<JarMovementFormProps>) {
  const { data: document } = useSavingsJars(ownerId);
  const { data: assets } = useAssets(ownerId);
  const change = useChangeSavingsJars(ownerId);
  const items = summarizeJars(document);
  const accounts = (assets ?? []).filter((asset) => asset.type === 'cash' && asset.assetClass === 'cash' && asset.currency === 'EUR' && !asset.mealVouchers?.length);

  const [kind, setKind] = useState<JarMovementKind>(editing?.kind ?? kinds[0]);
  const [amount, setAmount] = useState(() => {
    const start = editing?.amount ?? initial?.amount;
    return start !== undefined && start > 0 ? String(start) : '';
  });
  const [date, setDate] = useState(() => editing?.date ?? initial?.date ?? getItalyDateIso(new Date()));
  const [note, setNote] = useState(editing?.note ?? initial?.note ?? '');
  const [accountId, setAccountId] = useState(editing?.accountId ?? '');
  const [jarChoice, setJarChoice] = useState<string | null>(editing?.jarId ?? null);
  const [name, setName] = useState('');
  const [opening, setOpening] = useState('');

  const jarId = jarChoice ?? (items.length > 0 ? items[0].jar.id : NEW_JAR);
  const isNew = jarId === NEW_JAR;

  const refuse = (message: string) => onStatus({ phase: 'error', message });

  const buildChange = (): SavingsJarsChange | string => {
    if (!document) return 'Non ho ancora letto i salvadanai: riprova tra poco.';
    const already = opening.trim() === '' ? 0 : Number(opening);
    if (isNew && !name.trim()) return 'Dai un nome al salvadanaio.';
    if (isNew && !(already >= 0)) return '«Quanto c’è già» non può essere negativo.';
    const jar = isNew ? { create: { name: name.trim(), opening: already } } : { id: jarId };
    if (amount.trim() === '') return isNew ? { action: 'add', jar, movement: null } : 'Scrivi l’importo.';
    const value = Number(amount);
    if (!(value > 0)) return 'L’importo deve essere maggiore di zero.';
    if (date > getItalyDateIso(new Date())) return 'La data è nel futuro: scegli oggi o un giorno passato.';
    if (kind === 'savings' && !accountId) return 'Scegli il conto da cui prendi i soldi.';
    const movement = { kind, amount: value, date, note: note.trim() || undefined, accountId: kind === 'savings' ? accountId : undefined };
    return editing ? { action: 'updateMovement', id: editing.id, movement: { ...movement, jarId } } : { action: 'add', jar, movement };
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
    toast.success(editing ? 'Movimento aggiornato' : next.action === 'add' && !next.movement ? 'Salvadanaio creato' : 'Registrato nel salvadanaio');
    onStatus({ phase: 'idle' });
    onDone();
  };

  return (
    <form id={id} onSubmit={(event) => void submit(event)} className="space-y-5" noValidate>
      {header}

      {kinds.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Che cosa registri?</p>
          <SegmentedPill
            size="sm"
            semantics="radio"
            options={kinds.map((value) => ({ value, label: JAR_KIND_LABELS[value] }))}
            value={kind}
            onChange={setKind}
            layoutId={`${id}-kind`}
            ariaLabel="Che cosa registri nel salvadanaio"
          />
        </div>
      )}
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
              {!editing && <SelectItem value={NEW_JAR}>Nuovo salvadanaio</SelectItem>}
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
            Importo (euro) {isNew ? <span className="font-normal text-muted-foreground">(vuoto: crei solo il salvadanaio)</span> : '*'}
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

      <div className="space-y-2">
        <Label htmlFor={`${id}-note`}>
          Note <span className="font-normal text-muted-foreground">(opzionale)</span>
        </Label>
        <Input id={`${id}-note`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
      </div>
    </form>
  );
}
