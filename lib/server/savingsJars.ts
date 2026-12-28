import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { roundToCents } from '@/lib/utils/cents';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { accountDeltas, describeJarShort, jarBalance } from '@/lib/utils/savingsJars';
import {
  MAX_JARS,
  MAX_JAR_MOVEMENTS,
  SAVINGS_JARS_COLLECTION,
  type JarInput,
  type JarMovement,
  type JarMovementInput,
  type SavingsJar,
  type SavingsJarsChange,
  type SavingsJarsDocument,
} from '@/types/savingsJars';

/**
 * The salvadanai, `savingsJars/{ownerId}` (doc/guide/salvadanai.md). The Admin SDK is the only door. A write is ONE
 * transaction over the document and the account a «Dai risparmi» movement takes from, so the two never disagree.
 */

export class SavingsJarError extends Error {
  constructor(public status: number, public userMessage: string) {
    super(userMessage);
    this.name = 'SavingsJarError';
    Object.setPrototypeOf(this, SavingsJarError.prototype);
  }
}

function toDocument(data: Record<string, unknown> | undefined): SavingsJarsDocument {
  return { jars: (data?.jars ?? []) as SavingsJar[], movements: (data?.movements ?? []) as JarMovement[] };
}

export async function getSavingsJars(ownerId: string): Promise<SavingsJarsDocument> {
  return toDocument((await adminDb.collection(SAVINGS_JARS_COLLECTION).doc(ownerId).get()).data());
}

function assertFreeName(jars: readonly SavingsJar[], name: string, exceptId?: string): void {
  if (jars.some((jar) => jar.id !== exceptId && jar.name.toLowerCase() === name.toLowerCase())) {
    throw new SavingsJarError(422, `Hai già un salvadanaio «${name}»: scegli un altro nome.`);
  }
}

function buildJar(input: JarInput, now: string): SavingsJar {
  return { id: crypto.randomUUID(), name: input.name, opening: roundToCents(input.opening), createdAt: now };
}

/** The stored shape: cents, the account on a `savings` movement alone, the center on the other two. */
function buildMovement(input: JarMovementInput, id: string, createdAt: string): JarMovement {
  if (input.date > getItalyDateIso(new Date())) throw new SavingsJarError(422, 'La data è nel futuro: scegli oggi o un giorno passato.');
  if (input.kind === 'savings' && !input.accountId) throw new SavingsJarError(422, 'Scegli il conto da cui prendi i soldi.');
  return {
    id,
    createdAt,
    jarId: input.jarId,
    kind: input.kind,
    amount: roundToCents(input.amount),
    date: input.date,
    note: input.note || undefined,
    accountId: input.kind === 'savings' ? input.accountId : undefined,
    costCenterId: input.kind === 'savings' ? undefined : input.costCenterId,
  };
}

interface Outcome {
  next: SavingsJarsDocument;
  before: JarMovement | null;
  after: JarMovement | null;
}

function movementOrThrow(current: SavingsJarsDocument, id: string): JarMovement {
  const movement = current.movements.find((entry) => entry.id === id);
  if (!movement) throw new SavingsJarError(404, 'Movimento non trovato: forse è già stato eliminato.');
  return movement;
}

function apply(current: SavingsJarsDocument, change: SavingsJarsChange, now: string): Outcome {
  const untouched = { before: null, after: null };
  switch (change.action) {
    case 'add': {
      let { jars } = current;
      let jarId = 'id' in change.jar ? change.jar.id : '';
      if ('create' in change.jar) {
        if (jars.length >= MAX_JARS) throw new SavingsJarError(422, `Puoi avere al massimo ${MAX_JARS} salvadanai.`);
        assertFreeName(jars, change.jar.create.name);
        const jar = buildJar(change.jar.create, now);
        jars = [...jars, jar];
        jarId = jar.id;
      }
      if (!change.movement) return { next: { ...current, jars }, ...untouched };
      if (current.movements.length >= MAX_JAR_MOVEMENTS) throw new SavingsJarError(422, 'Hai raggiunto il numero massimo di movimenti dei salvadanai.');
      const after = buildMovement({ ...change.movement, jarId }, crypto.randomUUID(), now);
      return { next: { jars, movements: [...current.movements, after] }, before: null, after };
    }
    case 'updateMovement': {
      const before = movementOrThrow(current, change.id);
      if (change.movement.kind === 'savings' && before.kind !== 'savings') throw new SavingsJarError(422, 'Un salvadanaio si riempie solo da un’entrata.');
      const after = buildMovement(change.movement, before.id, before.createdAt);
      return { next: { ...current, movements: current.movements.map((entry) => (entry.id === before.id ? after : entry)) }, before, after };
    }
    case 'deleteMovement': {
      const before = movementOrThrow(current, change.id);
      return { next: { ...current, movements: current.movements.filter((entry) => entry.id !== before.id) }, before, after: null };
    }
    case 'updateJar': {
      assertFreeName(current.jars, change.jar.name, change.id);
      if (!current.jars.some((jar) => jar.id === change.id)) throw new SavingsJarError(404, 'Salvadanaio non trovato.');
      const jars = current.jars.map((jar) => (jar.id === change.id ? { ...jar, name: change.jar.name, opening: roundToCents(change.jar.opening) } : jar));
      return { next: { ...current, jars }, ...untouched };
    }
    case 'deleteJar': {
      if (!current.jars.some((jar) => jar.id === change.id)) throw new SavingsJarError(404, 'Salvadanaio non trovato.');
      const next = { jars: current.jars.filter((jar) => jar.id !== change.id), movements: current.movements.filter((entry) => entry.jarId !== change.id) };
      return { next, ...untouched };
    }
  }
}

function assertSound(current: SavingsJarsDocument, { next, after }: Outcome): void {
  if (after && !next.jars.some((jar) => jar.id === after.jarId)) throw new SavingsJarError(404, 'Salvadanaio non trovato.');
  for (const jar of next.jars) {
    if (jarBalance(jar, next.movements) >= 0) continue;
    if (after?.kind === 'spending') {
      // What this spending could take at most: the balance without it.
      throw new SavingsJarError(422, describeJarShort(jar.name, jarBalance(jar, next.movements.filter((entry) => entry.id !== after.id))));
    }
    throw new SavingsJarError(422, `«${jar.name}» andrebbe sotto zero: ne sono già usciti più soldi di quanti ne resterebbero.`);
  }
}

export async function changeSavingsJars(ownerId: string, change: SavingsJarsChange): Promise<SavingsJarsDocument> {
  const ref = adminDb.collection(SAVINGS_JARS_COLLECTION).doc(ownerId);
  let saved: SavingsJarsDocument | undefined;
  let accountsMoved = false;
  await adminDb.runTransaction(async (tx) => {
    accountsMoved = false;
    const current = toDocument((await tx.get(ref)).data());
    const outcome = apply(current, change, new Date().toISOString());
    assertSound(current, outcome);

    // All reads before any write (Firestore transactions).
    const deltas = [...accountDeltas(outcome.before, outcome.after)];
    const accountRefs = deltas.map(([accountId]) => adminDb.collection('assets').doc(accountId));
    const accounts = await Promise.all(accountRefs.map((accountRef) => tx.get(accountRef)));
    deltas.forEach(([accountId, delta], index) => {
      const data = accounts[index].data();
      const usable = accounts[index].exists && data?.userId === ownerId && data.type === 'cash' && (data.currency ?? 'EUR') === 'EUR';
      if (!usable) {
        // Taking from an account that is not there is refused; giving back to one deleted since is skipped.
        if (outcome.after?.accountId === accountId) throw new SavingsJarError(422, 'Il conto scelto non esiste più o non è in euro: scegline un altro.');
        return;
      }
      tx.update(accountRefs[index], { quantity: roundToCents(((data.quantity as number) ?? 0) + delta), updatedAt: new Date() });
      accountsMoved = true;
    });

    saved = removeUndefinedDeep(outcome.next) as SavingsJarsDocument;
    tx.set(ref, { ...saved, userId: ownerId, updatedAt: new Date() });
  });
  if (accountsMoved) await invalidateDashboardOverviewSummaryServer(ownerId, 'savings_jar_moved');
  return saved!;
}
