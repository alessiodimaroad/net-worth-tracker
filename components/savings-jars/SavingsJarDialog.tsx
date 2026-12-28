'use client';

/**
 * A salvadanaio, or one of its movements, opened from the tile or from Movimenti (doc/guide/salvadanai.md). The
 * salvadanaio lists what went in and out and lets its name and its starting money be corrected; a movement is
 * corrected with the form that recorded it.
 */

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { JarMovementForm } from '@/components/savings-jars/JarMovementForm';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useChangeSavingsJars, useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR, formatDate } from '@/lib/utils/formatters';
import { describeJarDelete, JAR_KIND_LABELS, jarEffect, summarizeJars, type JarSummary } from '@/lib/utils/savingsJars';
import type { JarMovement, SavingsJarsChange } from '@/types/savingsJars';

export type JarTarget = { kind: 'jar'; id: string } | { kind: 'movement'; id: string };

interface SavingsJarDialogProps {
  target: JarTarget | null;
  ownerId: string;
  isDemo: boolean;
  onTarget: (target: JarTarget | null) => void;
}

const FORM_ID = 'jar-dialog-form';
const signedEuro = (movement: JarMovement): string => `${jarEffect(movement) > 0 ? '+' : '−'}${cachedFormatCurrencyEUR(movement.amount)}`;

export function SavingsJarDialog({ target, ownerId, isDemo, onTarget }: Readonly<SavingsJarDialogProps>) {
  const items = summarizeJars(useSavingsJars(ownerId).data);
  // The content stays with its modal after a close, so it animates out on it.
  const [shown, setShown] = useState<{ item: JarSummary; movement: JarMovement | null } | null>(null);
  const item = target ? items.find(({ jar, movements }) => (target.kind === 'jar' ? jar.id === target.id : movements.some((entry) => entry.id === target.id))) : undefined;
  const movement = item && target?.kind === 'movement' ? (item.movements.find((entry) => entry.id === target.id) ?? null) : null;
  if (item && (shown?.item.jar !== item.jar || shown.item.movements.length !== item.movements.length || shown.movement !== movement)) setShown({ item, movement });
  if (!shown) return null;
  const open = target !== null && item !== undefined;
  return shown.movement ? (
    <MovementModal key={shown.movement.id} open={open} item={shown.item} movement={shown.movement} ownerId={ownerId} isDemo={isDemo} onClose={() => onTarget(null)} />
  ) : (
    <JarModal key={shown.item.jar.id} open={open} item={shown.item} ownerId={ownerId} isDemo={isDemo} onTarget={onTarget} />
  );
}

/** One write from a modal: the refusal lands on its reading line. */
function useJarWrite(ownerId: string) {
  const change = useChangeSavingsJars(ownerId);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const write = async (next: SavingsJarsChange, done: string): Promise<boolean> => {
    setStatus({ phase: 'submitting' });
    try {
      await change.mutateAsync(next);
    } catch (error) {
      console.error('Error saving a salvadanaio:', error);
      setStatus({ phase: 'error', message: describeWriteError(error) });
      return false;
    }
    setStatus({ phase: 'idle' });
    toast.success(done);
    return true;
  };
  return { status, setStatus, write, busy: status.phase === 'submitting' };
}

function DeleteButton({ onDelete, disabled, describedBy, onArmed }: Readonly<{ onDelete: () => void; disabled: boolean; describedBy: string; onArmed: string }>) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick, onBlur } = useArmedDelete(ref, onDelete);
  return (
    <>
      <Button ref={ref} type="button" variant={armed ? 'destructive' : 'outline'} onClick={onClick} onBlur={onBlur} disabled={disabled} aria-pressed={armed} aria-describedby={describedBy}>
        {armed ? 'Conferma' : 'Elimina'}
      </Button>
      <p id={describedBy} role="status" className="text-xs leading-[1.5] text-destructive">
        {armed ? onArmed : ''}
      </p>
    </>
  );
}

function MovementModal({ open, item, movement, ownerId, isDemo, onClose }: Readonly<{ open: boolean; item: JarSummary; movement: JarMovement; ownerId: string; isDemo: boolean; onClose: () => void }>) {
  const { status, setStatus, write, busy } = useJarWrite(ownerId);
  const remove = async () => {
    if (await write({ action: 'deleteMovement', id: movement.id }, 'Movimento eliminato')) onClose();
  };
  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="lg"
      eyebrow={`Salvadanaio · ${item.jar.name}`}
      title={movement.note || JAR_KIND_LABELS[movement.kind]}
      reading={describeModalStatus(status, { idle: [{ text: `${signedEuro(movement)} il ${formatDate(new Date(`${movement.date}T12:00:00`))}.` }], submitting: 'Sto salvando.' })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Annulla
          </Button>
          <Button type="submit" form={FORM_ID} disabled={busy || isDemo}>
            Salva modifiche
          </Button>
        </>
      }
    >
      <JarMovementForm id={FORM_ID} ownerId={ownerId} editing={movement} onStatus={setStatus} onDone={onClose} />
      <div className="mt-5 space-y-2 border-t border-border pt-4">
        <DeleteButton
          onDelete={() => void remove()}
          disabled={busy || isDemo}
          describedBy="jar-movement-delete"
          onArmed={movement.kind === 'savings' ? 'Il movimento sparisce e i soldi tornano sul conto da cui li avevi presi.' : 'Il movimento sparisce e il saldo del salvadanaio si ricalcola.'}
        />
      </div>
    </ResponsiveModal>
  );
}

function JarModal({ open, item, ownerId, isDemo, onTarget }: Readonly<{ open: boolean; item: JarSummary; ownerId: string; isDemo: boolean; onTarget: (target: JarTarget | null) => void }>) {
  const { jar, balance, movements } = item;
  const { status, setStatus, write, busy } = useJarWrite(ownerId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(jar.name);
  const [opening, setOpening] = useState(String(jar.opening));
  const close = () => onTarget(null);

  const save = async () => {
    const already = opening.trim() === '' ? 0 : Number(opening);
    if (!name.trim() || !(already >= 0)) {
      setStatus({ phase: 'error', message: 'Servono un nome e un importo da zero in su.' });
      return;
    }
    if (await write({ action: 'updateJar', id: jar.id, jar: { name: name.trim(), opening: already } }, 'Salvadanaio aggiornato')) setEditing(false);
  };
  const remove = async () => {
    if (await write({ action: 'deleteJar', id: jar.id }, 'Salvadanaio eliminato')) close();
  };

  return (
    <ResponsiveModal
      open={open}
      onClose={close}
      width="sm"
      eyebrow="Cashflow · Salvadanaio"
      title={jar.name}
      reading={describeModalStatus(status, { idle: [{ text: 'Dentro ci sono ' }, { text: cachedFormatCurrencyEUR(balance), mono: true }, { text: '.' }], submitting: 'Sto salvando.' })}
      footer={
        editing ? (
          <>
            <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={busy}>
              Annulla
            </Button>
            <Button type="button" onClick={() => void save()} disabled={busy || isDemo}>
              Salva
            </Button>
          </>
        ) : (
          <Button type="button" onClick={() => setEditing(true)} disabled={isDemo}>
            Modifica
          </Button>
        )
      }
    >
      {editing ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="jar-edit-name">Nome</Label>
            <Input id="jar-edit-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="jar-edit-opening">Quanto c’era già (€)</Label>
            <Input id="jar-edit-opening" type="number" step="0.01" min="0" value={opening} onChange={(event) => setOpening(event.target.value)} />
          </div>
          <div className="space-y-2 border-t border-border pt-4">
            <DeleteButton onDelete={() => void remove()} disabled={busy || isDemo} describedBy="jar-delete" onArmed={describeJarDelete(movements.length)} />
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg bg-muted px-4 text-[13px]" data-jar-movements="">
          {movements.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onTarget({ kind: 'movement', id: entry.id })}
                className="flex min-h-11 w-full items-center justify-between gap-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0">
                  <span className="block truncate text-foreground">{entry.note || JAR_KIND_LABELS[entry.kind]}</span>
                  <span className="block text-xs text-muted-foreground">{formatDate(new Date(`${entry.date}T12:00:00`))}</span>
                </span>
                <span className="shrink-0 font-mono font-medium tabular-nums text-jar-figure">{signedEuro(entry)}</span>
              </button>
            </li>
          ))}
          <li className="flex min-h-11 items-center justify-between gap-4">
            <span className="text-muted-foreground">C’era già</span>
            <span className="font-mono font-medium tabular-nums text-foreground">{cachedFormatCurrencyEUR(jar.opening)}</span>
          </li>
        </ul>
      )}
    </ResponsiveModal>
  );
}
