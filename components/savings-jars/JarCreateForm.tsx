'use client';

/** A new salvadanaio from «Nuova voce»: a name and, if there is any, the money already in it. No movement (D-CF60). */

import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useChangeSavingsJars } from '@/lib/hooks/useSavingsJars';
import { describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';

interface JarCreateFormProps {
  id: string;
  ownerId: string;
  header: ReactNode;
  onStatus: (status: ModalStatus) => void;
  onDone: () => void;
}

export function JarCreateForm({ id, ownerId, header, onStatus, onDone }: Readonly<JarCreateFormProps>) {
  const change = useChangeSavingsJars(ownerId);
  const [name, setName] = useState('');
  const [opening, setOpening] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const already = opening.trim() === '' ? 0 : Number(opening);
    if (!name.trim()) return onStatus({ phase: 'error', message: 'Dai un nome al salvadanaio.' });
    if (!(already >= 0)) return onStatus({ phase: 'error', message: '«Quanto c’è già» non può essere negativo.' });
    onStatus({ phase: 'submitting' });
    try {
      await change.mutateAsync({ action: 'add', jar: { create: { name: name.trim(), opening: already } }, movement: null });
    } catch (error) {
      console.error('Error creating a salvadanaio:', error);
      onStatus({ phase: 'error', message: describeWriteError(error) });
      return;
    }
    toast.success('Salvadanaio creato');
    onStatus({ phase: 'idle' });
    onDone();
  };

  return (
    <form id={id} onSubmit={(event) => void submit(event)} className="space-y-5" noValidate>
      {header}
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>Nome *</Label>
        <Input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="es. Viaggio" />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-opening`}>
          Quanto c’è già (€) <span className="font-normal text-muted-foreground">(opzionale)</span>
        </Label>
        <Input id={`${id}-opening`} type="number" step="0.01" min="0" value={opening} onChange={(event) => setOpening(event.target.value)} placeholder="0,00" aria-describedby={`${id}-opening-hint`} />
        <p id={`${id}-opening-hint`} className="text-xs text-muted-foreground">I soldi messi via prima di oggi: non diventano un’entrata. Lascia vuoto se parte da zero.</p>
      </div>
      <p className="text-xs leading-[1.5] text-muted-foreground">Per aggiungere altri soldi: «Nuova Spesa», Entrata, «Nel salvadanaio».</p>
    </form>
  );
}
