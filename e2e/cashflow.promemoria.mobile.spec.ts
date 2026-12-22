/**
 * Cashflow › Tracciamento at 390px — the tile «Da controllare» (doc/promemoria-ricorrenze § 6.1, § 10.5): it sits
 * BETWEEN the verdict's strip and THE tile (Andamento), is not one of the closed rows of «Il resto della pagina»,
 * and its buttons are 44px tall. Rows planted on the base account relative to today, `createdAt` in the past,
 * removed in `finally`.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const PARENT = 'e2e-promemoria-mobile';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

function italyDay(offset = 0): string {
  const base = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
}

async function cleanup(db: FirebaseFirestore.Firestore) {
  const rows = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(rows.docs.filter((d) => d.data().recurringParentId === PARENT).map((d) => d.ref.delete()));
}

test.beforeEach(async () => cleanup(await admin()));
test.afterEach(async () => cleanup(await admin()));

test('the tile is open between the strip and the Andamento, with 44px buttons', async ({ page }) => {
  const db = await admin();
  await db.collection('expenses').add({
    userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -6.99, currency: 'EUR',
    date: new Date(`${italyDay(0)}T12:00:00+01:00`), notes: 'Ornitorinco Plus', isRecurring: true, recurringFrequency: 'monthly',
    recurringParentId: PARENT, createdAt: new Date(`${italyDay(-40)}T12:00:00+01:00`), updatedAt: new Date(`${italyDay(-40)}T12:00:00+01:00`),
  });
  for (const offset of [31, 62]) {
    await db.collection('expenses').add({
      userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -6.99, currency: 'EUR',
      date: new Date(`${italyDay(offset)}T12:00:00+01:00`), notes: 'Ornitorinco Plus', isRecurring: true, recurringFrequency: 'monthly',
      recurringParentId: PARENT, createdAt: new Date(`${italyDay(-40)}T12:00:00+01:00`), updatedAt: new Date(`${italyDay(-40)}T12:00:00+01:00`),
    });
  }
  await page.goto('/dashboard/cashflow');
  const tile = page.getByRole('region', { name: 'Da controllare' });
  await expect(tile).toBeVisible({ timeout: 30_000 });

  // Open, not a closed row: no collapse trigger carries its name.
  await expect(page.locator('[id$="-trigger"]').filter({ hasText: 'Da controllare' })).toHaveCount(0);

  const verdict = page.getByRole('region', { name: 'Verdetto del periodo' });
  const andamento = page.locator('#trk-andamento, [id^="trk-andamento"]').first();
  const boxes = {
    verdict: await verdict.boundingBox(),
    tile: await tile.boundingBox(),
    andamento: await andamento.boundingBox(),
  };
  expect(boxes.tile!.y).toBeGreaterThan(boxes.verdict!.y);
  expect(boxes.andamento!.y).toBeGreaterThan(boxes.tile!.y);

  for (const name of [/^È arrivato Ornitorinco Plus/, /^Non è arrivato: elimina Ornitorinco Plus/]) {
    const box = await tile.getByRole('button', { name }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  // Nothing scrolls sideways.
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    return main.scrollWidth - main.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});
