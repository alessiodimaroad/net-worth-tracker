/**
 * Accantonamenti at 390px (doc/guide/accantonamenti.md, D-CF43): the tile is a closed row of «Il resto della
 * pagina» that answers with what is still set aside, and it exists only while an accantonamento is open; its
 * rows are 44px tall and open the dialog. One row planted on the base account, removed at the end.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const ID = 'e2e-accantonamento-mobile';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

test.afterEach(async () => {
  await (await admin()).collection('expenses').doc(ID).delete();
});

test('a closed row with its total, whose rows open the accantonamento', async ({ page }) => {
  const now = new Date();
  await (await admin()).collection('expenses').doc(ID).set({
    userId: 'test-user-1', type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -413, currency: 'EUR',
    date: now, notes: 'Polizza Ornitorinco', provision: 'accrual', createdAt: now, updatedAt: now,
  });
  await page.goto('/dashboard/cashflow');
  const trigger = page.getByRole('button', { name: /^Accantonamenti/ });
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toContainText('413');
  await trigger.click();
  const row = page.locator('[data-provisions]').getByRole('button', { name: /Polizza Ornitorinco/ });
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await row.click();
  await expect(page.getByRole('dialog')).toContainText('Resta');
});
