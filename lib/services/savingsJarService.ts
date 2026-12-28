/** The salvadanai through /api/savings-jars, the one door (doc/guide/salvadanai.md). */

import { authenticatedFetch } from '@/lib/utils/authFetch';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type { SavingsJarsChange, SavingsJarsDocument } from '@/types/savingsJars';

const PATH = '/api/savings-jars';

export async function readSavingsJars(ownerId: string): Promise<SavingsJarsDocument> {
  const response = await authenticatedFetch(`${PATH}?userId=${encodeURIComponent(ownerId)}`);
  if (!response.ok) throw new Error(`Failed to read the salvadanai (${response.status})`);
  return response.json();
}

export async function writeSavingsJars(ownerId: string, change: SavingsJarsChange): Promise<SavingsJarsDocument> {
  const response = await authenticatedFetch(PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: ownerId, change }) });
  const body = (await response.json().catch(() => null)) as (SavingsJarsDocument & { error?: unknown }) | null;
  if (!response.ok || !body) {
    throw userFacingError(typeof body?.error === 'string' && response.status !== 400 ? body.error : 'Il salvadanaio non è stato salvato. Riprova.');
  }
  return body;
}
