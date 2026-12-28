/**
 * Salvadanai (doc/guide/salvadanai.md): money of the reader the app keeps in sight and never counts. ONE document per
 * account, `savingsJars/{ownerId}`, read and written only by /api/savings-jars: no reader of the
 * expenses or of the assets can meet it by mistake.
 */

export const SAVINGS_JARS_COLLECTION = 'savingsJars';
export const MAX_JARS = 20;
export const MAX_JAR_MOVEMENTS = 3000;

/**
 * `income` = money that arrived and went straight in (no account, not an income of the month);
 * `savings` = money already saved, taken from an account, whose balance goes down: no new one since 2026-12-28 (D-CF60),
 * the ones recorded before are kept, corrected and deleted;
 * `spending` = money taken out for an expense (no account, not a spending of the month).
 */
export type JarMovementKind = 'income' | 'savings' | 'spending';

export type NewJarMovementKind = Exclude<JarMovementKind, 'savings'>;

export interface SavingsJar {
  id: string;
  name: string;
  /** What was already in it when it was created: no movement, no date. */
  opening: number;
  createdAt: string;
}

export interface JarMovementInput {
  jarId: string;
  kind: JarMovementKind;
  /** Euro, always positive: the kind says the direction. */
  amount: number;
  /** 'YYYY-MM-DD', never after today. */
  date: string;
  note?: string;
  /** On `savings` only: the account the money left. */
  accountId?: string;
  /** On `income` and `spending`: the cost center that counts it. The id alone: a center deleted since matches nothing. */
  costCenterId?: string;
}

export interface JarMovement extends JarMovementInput {
  id: string;
  createdAt: string;
}

export interface SavingsJarsDocument {
  jars: SavingsJar[];
  movements: JarMovement[];
}

export interface JarInput {
  name: string;
  opening: number;
}

/** Every write of the feature. A new movement can bring its jar along, and a new jar can come with no movement. */
export type SavingsJarsChange =
  | { action: 'add'; jar: { id: string } | { create: JarInput }; movement: (Omit<JarMovementInput, 'jarId' | 'kind'> & { kind: NewJarMovementKind }) | null }
  | { action: 'updateMovement'; id: string; movement: JarMovementInput }
  | { action: 'deleteMovement'; id: string }
  | { action: 'updateJar'; id: string; jar: JarInput }
  | { action: 'deleteJar'; id: string };
