/**
 * A portfolio outside the wealth at 390 (doc/portafogli/README.md § Fase 2): the page fits the width, its controls are
 * 44px, and a price the market does not have is typed by hand. Written straight to the database: the creation is
 * the desktop journey's.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';
const UID = 'portafogli-user';

const seedData = () => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', 'data'], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(async () => {
  seedData();
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
  const now = new Date().toISOString();
  await db.collection('externalPortfolios').doc(UID).set({
    userId: UID,
    portfolios: [{
      id: 'gift', name: 'Regalo', lines: [{ assetClass: 'equity', percent: 90 }, { assetClass: 'bonds', percent: 10 }], createdAt: now, updatedAt: now,
      instruments: [{ id: 'fund', name: 'Azionario Fenicottero', ticker: 'FEN.MI', assetClass: 'equity' }, { id: 'mute', name: 'Obbligazionario Senza Ticker', assetClass: 'bonds' }],
      link: { categoryId: 'pf-altro', subCategoryId: 'pf-regalo', instrumentId: 'fund' },
    }],
  });
  for (let index = 1; index <= 5; index += 1) {
    await db.collection('expenses').doc(`pf-regalo-${index}`).update({ externalPortfolioId: 'gift', externalInstrumentId: index === 5 ? 'mute' : 'fund' });
  }
});
test.afterAll(seedData);

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('read, and a missing price typed, on a phone', async ({ page }) => {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  const link = page.getByRole('region', { name: 'Fuori dal tuo patrimonio', exact: true }).getByRole('link', { name: /Regalo/ });
  await link.scrollIntoViewIfNeeded({ timeout: 60_000 });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await link.click();
  const verdict = page.getByRole('region', { name: 'Verdetto di Regalo' });
  await expect(verdict).toContainText('Un versamento è senza prezzo', { timeout: 60_000 });
  await fits(page);
  await shot(page, 'y1-pagina');

  // 4 × 150 € at 100 € = 6 quote; the fifth has no market.
  await expect(page.locator('[data-trade]')).toHaveCount(5);
  const missing = page.locator('[data-trade]').filter({ hasText: 'prezzo non trovato' });
  const write = missing.getByRole('button', { name: /^Scrivi il prezzo/ });
  await write.scrollIntoViewIfNeeded();
  expect((await write.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await shot(page, 'y2-operazioni');
  await write.click();
  const dialog = page.getByRole('dialog', { name: 'Correggi l’operazione' });
  await dialog.getByLabel('Prezzo, in euro').fill('75');
  await dialog.getByRole('button', { name: 'Usa 2 quote' }).click();
  await shot(page, 'y3-correggi');
  await dialog.getByRole('button', { name: 'Salva correzione' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(missing).toHaveCount(0);
  // 6 × 125 € + 2 × 75 € = 900 €.
  await expect(verdict).toContainText('Regalo vale 900 €');
  await fits(page);
});
