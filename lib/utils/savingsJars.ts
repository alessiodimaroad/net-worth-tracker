import type { Expense } from '@/types/expenses';
import type { JarMovement, JarMovementInput, JarMovementKind, SavingsJar, SavingsJarsDocument } from '@/types/savingsJars';
import { roundToCents } from '@/lib/utils/cents';
import { cachedFormatCurrencyEUR, formatDate } from '@/lib/utils/formatters';
import type { Narrative } from '@/lib/utils/narrative';
import { pluralize } from '@/lib/utils/dialogNarrative';

/** Every figure and word of the Salvadanai (doc/guide/salvadanai.md). Pure. */

export const JAR_KIND_LABELS: Record<JarMovementKind, string> = {
  income: 'Entrata',
  savings: 'Dai risparmi',
  spending: 'Spesa',
};

/** What the movement adds to its jar, signed. */
export const jarEffect = (movement: Pick<JarMovement, 'kind' | 'amount'>): number =>
  movement.kind === 'spending' ? -movement.amount : movement.amount;

export function jarBalance(jar: SavingsJar, movements: readonly JarMovement[]): number {
  return roundToCents(movements.reduce((sum, movement) => (movement.jarId === jar.id ? sum + jarEffect(movement) : sum), jar.opening));
}

export interface JarSummary {
  jar: SavingsJar;
  balance: number;
  /** Newest first. */
  movements: JarMovement[];
}

export function summarizeJars(document: SavingsJarsDocument | undefined): JarSummary[] {
  if (!document) return [];
  return document.jars.map((jar) => ({
    jar,
    balance: jarBalance(jar, document.movements),
    movements: document.movements
      .filter((movement) => movement.jarId === jar.id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
  }));
}

/** What each account gains (+) or loses (−) going from one state of a movement to the next. */
export function accountDeltas(before: JarMovement | null, after: JarMovement | null): Map<string, number> {
  const deltas = new Map<string, number>();
  const add = (movement: JarMovement | null, sign: 1 | -1) => {
    if (movement?.kind !== 'savings' || !movement.accountId) return;
    deltas.set(movement.accountId, roundToCents((deltas.get(movement.accountId) ?? 0) + sign * movement.amount));
  };
  add(before, 1);
  add(after, -1);
  return new Map([...deltas].filter(([, delta]) => delta !== 0));
}

/**
 * What «Dai risparmi» took off the accounts, for the returns: with the whole net worth as the base no cashflow row says
 * that money left, and the drop would read as a loss (`buildReturnFlowAdjustments`, lib/utils/returnFlows.ts).
 */
export function jarWithdrawals(document: SavingsJarsDocument): Array<{ date: Date; amount: number }> {
  return document.movements
    .filter((movement) => movement.kind === 'savings')
    .map((movement) => ({ date: new Date(`${movement.date}T12:00:00`), amount: movement.amount }));
}

// ─── The rows of Movimenti ────────────────────────────────────────────────────

/**
 * A jar movement as a row of the Movimenti LIST, and of nothing else. It is shaped as a `transfer` on purpose: every
 * sum over a list (the day, the table's foot) already leaves a transfer out. It is never stored and never joins the
 * expenses the page counts.
 */
export interface JarRow extends Expense {
  jarMovement: JarMovement;
  jarName: string;
}

export const isJarRow = (row: Expense): row is JarRow => 'jarMovement' in row;

export function toJarRows(document: SavingsJarsDocument | undefined, ownerId: string): JarRow[] {
  if (!document) return [];
  const names = new Map(document.jars.map((jar) => [jar.id, jar.name]));
  return document.movements.map((movement) => {
    const date = new Date(`${movement.date}T12:00:00`);
    const jarName = names.get(movement.jarId) ?? '';
    return {
      id: `jar-${movement.id}`,
      userId: ownerId,
      type: 'transfer',
      categoryId: '',
      categoryName: jarName,
      amount: movement.amount,
      currency: 'EUR',
      date,
      notes: movement.note || JAR_KIND_LABELS[movement.kind],
      linkedCashAssetId: movement.accountId,
      createdAt: date,
      updatedAt: date,
      jarMovement: movement,
      jarName,
    };
  });
}

/**
 * The movements that name a cost center, as the income and spending rows the CENTERS count (D-CF59): a project cost what
 * it cost, whoever paid. For the Centri tab alone: they never join the expenses of any other page.
 */
export function toCenterJarRows(document: SavingsJarsDocument | undefined, ownerId: string): JarRow[] {
  return toJarRows(document, ownerId)
    .filter(({ jarMovement }) => jarMovement.costCenterId && jarMovement.kind !== 'savings')
    .map((row) => ({
      ...row,
      type: row.jarMovement.kind === 'spending' ? 'variable' : 'income',
      amount: jarEffect(row.jarMovement),
      categoryId: 'salvadanaio',
      categoryName: 'Salvadanaio',
      subCategoryId: row.jarMovement.jarId,
      subCategoryName: row.jarName,
      notes: row.jarMovement.note,
      costCenterId: row.jarMovement.costCenterId,
    }));
}

/** The movement as a write takes it, with or without its center: the center's «Scollega» and its undo. */
export function withCostCenter({ jarId, kind, amount, date, note, accountId }: JarMovement, costCenterId: string | undefined): JarMovementInput {
  return { jarId, kind, amount, date, note, accountId, costCenterId };
}

export const jarChip = (row: JarRow): string => (row.jarMovement.kind === 'spending' ? 'Dal salvadanaio' : 'Nel salvadanaio');

// ─── Words ────────────────────────────────────────────────────────────────────

export const totalInJars = (items: readonly JarSummary[]): number => roundToCents(items.reduce((sum, item) => sum + item.balance, 0));

export const JARS_READING = 'Soldi messi via: non contano nelle entrate, nelle spese e nel patrimonio.';

/** The reading of Movimenti counts what counts: the salvadanai's rows of the same list are named apart. */
export function withJarRows(reading: Narrative | null, count: number): Narrative | null {
  if (count === 0) return reading;
  const words = `${pluralize(count, 'movimento', 'movimenti')} dei salvadanai, fuori dai totali.`;
  return reading ? [...reading, { text: ` Più ${words}` }] : [{ text: words }];
}

export function describeJarRow({ jar, movements }: JarSummary): string {
  if (movements.length === 0) return jar.opening > 0 ? 'quello che c’era già' : 'ancora vuoto';
  return `${pluralize(movements.length, 'movimento', 'movimenti')}, l’ultimo il ${formatDate(new Date(`${movements[0].date}T12:00:00`))}`;
}

const JAR_KIND_HINTS: Record<JarMovementKind, string> = {
  income: 'Come se non l’avessi ricevuta: la vedi nei Movimenti, ma non si somma alle entrate del mese e dell’anno né al patrimonio.',
  savings: 'Soldi che avevi già su un conto: il saldo del conto e il patrimonio scendono, entrate e spese del mese non cambiano.',
  spending: 'La vedi nei Movimenti, ma non si somma alle spese del mese e non tocca i conti.',
};
export const describeJarKind = (kind: JarMovementKind): string => JAR_KIND_HINTS[kind];

/** The refusal of a write that would leave a jar below zero. */
export const describeJarShort = (name: string, available: number): string =>
  `In «${name}» ci sono ${cachedFormatCurrencyEUR(available)}: registra da qui al massimo questa cifra, e il resto come una spesa normale.`;

export function describeJarDelete(count: number): string {
  const rows = count === 0 ? '' : ` Spariscono anche ${count === 1 ? 'il suo movimento' : `i suoi ${count} movimenti`}, e i conti restano come sono.`;
  return `Elimini il salvadanaio e il suo saldo.${rows}`;
}
