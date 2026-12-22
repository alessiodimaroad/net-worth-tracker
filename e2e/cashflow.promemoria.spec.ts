/**
 * Cashflow › Tracciamento — the tile «Da controllare» (doc/promemoria-ricorrenze/README.md § 5.4, § 5.5, § 5.8,
 * § 10.5), in a real browser.
 *
 * What only a browser and the database can prove: that an answer WRITES what the dossier says (read back
 * from Firestore, never from the look), that «Non è arrivato» deletes the row and «Annulla» puts the SAME
 * document back, that «Rinnova» adds N rows into the SAME series and that the tile is not there with nothing
 * to answer. The rules (which rows ask, the words) belong to Vitest (`recurringReminders.test.ts`).
 *
 * Runs on the base seed (`test@example.com`). The rows are planted RELATIVE TO TODAY with `createdAt` in the
 * past (a row written after its own day never asks) and every one is removed in `finally`. Invented decoy
 * names (Ornitorinco…) so the planted rows are found by them.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const PREFIX = 'e2e-promemoria-';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

/** The Italian calendar day `offset` days from today, as YYYY-MM-DD. */
function italyDay(offset = 0): string {
  const base = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
}

/** Noon of an Italian day as a Date: fixtures sit at noon, which hides no timezone bug here. */
function noon(iso: string): Date {
  return new Date(`${iso}T12:00:00+01:00`);
}

type Planted = { id: string; ref: FirebaseFirestore.DocumentReference };

async function plant(
  db: FirebaseFirestore.Firestore,
  iso: string,
  parent: string,
  notes: string,
  extra: Record<string, unknown> = {},
): Promise<Planted> {
  const ref = db.collection('expenses').doc();
  await ref.set({
    userId: UID,
    type: 'variable',
    categoryId: 'seed-cat-home',
    categoryName: 'Casa',
    amount: -6.99,
    currency: 'EUR',
    date: noon(iso),
    notes,
    isRecurring: true,
    recurringFrequency: 'monthly',
    recurringDay: Number(iso.slice(8, 10)),
    recurringParentId: `${PREFIX}${parent}`,
    createdAt: noon(italyDay(-40)),
    updatedAt: noon(italyDay(-40)),
    ...extra,
  });
  return { id: ref.id, ref };
}

/**
 * A series of three rows: the one of today (the one that asks) and two later. A series of ONE row is, by
 * the rules, a series that ends — it would ask «la rinnovi?» as well.
 */
async function plantSeries(db: FirebaseFirestore.Firestore, parent: string, notes: string, extra: Record<string, unknown> = {}) {
  const today = await plant(db, italyDay(0), parent, notes, extra);
  await plant(db, italyDay(31), parent, notes, extra);
  await plant(db, italyDay(62), parent, notes, extra);
  return today;
}

async function cleanup(db: FirebaseFirestore.Firestore) {
  const rows = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(
    rows.docs
      .filter((d) => String(d.data().recurringParentId ?? '').startsWith(PREFIX))
      .map((d) => d.ref.delete()),
  );
}

async function openTracciamento(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
}

test.beforeEach(async () => cleanup(await admin()));
test.afterEach(async () => cleanup(await admin()));

test('«È arrivato» writes the answer on the row and the row leaves the tile', async ({ page }) => {
  const db = await admin();
  const netflix = await plantSeries(db, 'nf', 'Ornitorinco Plus');
  await openTracciamento(page);

  const tile = page.getByRole('region', { name: 'Da controllare' });
  await expect(tile).toBeVisible();
  await expect(tile.getByText("È arrivato l'addebito di Ornitorinco Plus?")).toBeVisible();

  await tile.getByRole('button', { name: /^È arrivato Ornitorinco Plus/ }).click();
  await expect(tile).toBeHidden();

  // The row leaves at once, the write follows: read the database, not the look.
  await expect.poll(async () => (await netflix.ref.get()).data()!.debitCheck, { timeout: 15_000 }).toBe('arrived');
  const written = (await netflix.ref.get()).data()!;
  expect(written.debitCheckOn).toBe(italyDay(0));
  // An answer changes no figure of the row.
  expect(written.amount).toBe(-6.99);
});

test('«Non è arrivato» deletes the row and «Annulla» puts the SAME document back', async ({ page }) => {
  const db = await admin();
  const spotify = await plantSeries(db, 'sp', 'Fenicottero Music', { amount: -11.99 });
  await openTracciamento(page);

  const tile = page.getByRole('region', { name: 'Da controllare' });
  await tile.getByRole('button', { name: /^Non è arrivato: elimina Fenicottero Music/ }).click();
  await expect(tile).toBeHidden();
  await expect.poll(async () => (await spotify.ref.get()).exists, { timeout: 15_000 }).toBe(false);

  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect.poll(async () => (await spotify.ref.get()).exists, { timeout: 15_000 }).toBe(true);
  const back = (await spotify.ref.get()).data()!;
  expect(back.amount).toBe(-11.99);
  expect(back.notes).toBe('Fenicottero Music');
  expect(back.recurringParentId).toBe(`${PREFIX}sp`);
  // The tile asks again: the restored row has no answer.
  await expect(page.getByRole('region', { name: 'Da controllare' })).toBeVisible();
});

test('three rows offer «Sono tutti arrivati», which answers all of them', async ({ page }) => {
  const db = await admin();
  const rows = [
    await plantSeries(db, 'a', 'Ornitorinco Uno', { amount: -30 }),
    await plantSeries(db, 'b', 'Ornitorinco Due', { amount: -20 }),
    await plantSeries(db, 'c', 'Ornitorinco Tre', { amount: -10 }),
  ];
  await openTracciamento(page);

  const tile = page.getByRole('region', { name: 'Da controllare' });
  await tile.getByRole('button', { name: 'Sono tutti arrivati' }).click();
  await expect(tile).toBeHidden();
  for (const row of rows) {
    await expect.poll(async () => (await row.ref.get()).data()!.debitCheck, { timeout: 15_000 }).toBe('all');
  }
});

test('a series about to end: «Rinnova per 12 mesi» adds 12 rows to the SAME series, «Lascia finire» marks the last', async ({ page }) => {
  const db = await admin();
  // Penultimate today (it already answered), last in 25 days: the series asks «la rinnovi?».
  await plant(db, italyDay(0), 'gym', 'Palestra Fenicottero', { debitCheck: 'arrived', recurringTerm: 12, amount: -39 });
  const last = await plant(db, italyDay(25), 'gym', 'Palestra Fenicottero', { recurringTerm: 12, amount: -45 });
  await plant(db, italyDay(0), 'club', 'Club Ornitorinco', { debitCheck: 'arrived', recurringTerm: 6 });
  const clubLast = await plant(db, italyDay(25), 'club', 'Club Ornitorinco', { recurringTerm: 6 });
  await openTracciamento(page);

  const tile = page.getByRole('region', { name: 'Da controllare' });
  await expect(tile.getByText(/Palestra Fenicottero finisce a/)).toBeVisible();

  await tile.getByRole('button', { name: 'Rinnova per 12 mesi' }).click();
  await expect.poll(async () => (await db.collection('expenses').where('userId', '==', UID).where('recurringParentId', '==', `${PREFIX}gym`).get()).size, { timeout: 20_000 }).toBe(14);
  const gym = await db.collection('expenses').where('userId', '==', UID).where('recurringParentId', '==', `${PREFIX}gym`).get();
  const renewed = gym.docs.filter((d) => d.id !== last.id && d.data().amount === -45);
  // 12 new rows copied from the LAST row (−45, not the −39 of the first), each with its length.
  expect(renewed).toHaveLength(12);
  expect(renewed.every((d) => d.data().recurringTerm === 12)).toBe(true);
  expect((await last.ref.get()).data()!.seriesEndConfirmedOn).toBeUndefined();

  await tile.getByRole('button', { name: 'Lascia finire Club Ornitorinco' }).click();
  await expect.poll(async () => (await clubLast.ref.get()).data()!.seriesEndConfirmedOn).toBe(italyDay(0));
});

test('with nothing to answer there is no tile', async ({ page }) => {
  const db = await admin();
  const done = await plantSeries(db, 'done', 'Ornitorinco Fatto', { debitCheck: 'arrived' });
  expect(done.id).toBeTruthy();
  await openTracciamento(page);
  await expect(page.getByRole('region', { name: 'Da controllare' })).toHaveCount(0);
});
