/** Salvadanai at 390px (doc/guide/salvadanai.md): a closed row that answers with the total, and a feed row that opens its own window. */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

async function jarsDoc() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app).collection('savingsJars').doc('test-user-1');
}
test.afterEach(async () => {
  await (await jarsDoc()).delete();
});

test('the closed row and the movement in the feed', async ({ page }) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await (await jarsDoc()).set({
    userId: 'test-user-1',
    jars: [{ id: 'j1', name: 'Viaggio', opening: 1000, createdAt: now.toISOString() }],
    movements: [{ id: 'm1', jarId: 'j1', kind: 'income', amount: 50, date: today, note: 'Regalo Ornitorinco', createdAt: now.toISOString() }],
  });
  await page.goto('/dashboard/cashflow');
  const trigger = page.getByRole('button', { name: /^Salvadanai/ });
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await expect(trigger).toContainText('1.050');
  await trigger.click();
  const jar = page.locator('[data-savings-jars]').getByRole('button', { name: /Viaggio/ });
  await expect(jar).toBeVisible();
  expect((await jar.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: /^Movimenti/ }).click();
  const row = page.getByRole('button', { name: /Regalo Ornitorinco.*Nel salvadanaio/ });
  await row.click();
  await expect(page.getByRole('dialog')).toContainText('Salvadanaio');
  await expect(page.getByRole('dialog').getByLabel(/^Importo/)).toHaveValue('50');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
