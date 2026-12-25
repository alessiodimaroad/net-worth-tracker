/**
 * Rendimenti › Portafogli (doc/portafogli/README.md § Fase 5) on the portfolios' own account: without portfolios no such tile, with
 * them the return and gain of each over the page's period. The arithmetic belongs to Vitest (`portfolioReturns`).
 */
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}

const seed = (mode: 'data' | 'assigned' | 'returns') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(() => seed('returns'));
test.afterAll(() => seed('data'));

test('each portfolio says its own return and gain', async ({ page }) => {
  await page.goto('/dashboard/performance', { waitUntil: 'load' });
  await page.getByRole('radio', { name: 'Storico' }).locator('visible=true').click({ timeout: 60_000 });
  const list = page.getByRole('list', { name: 'Rendimento di ogni portafoglio nel periodo' });
  const row = (name: string) => list.getByRole('listitem').filter({ hasText: name });
  await expect(row('Lungo termine')).toContainText('+18,0%');
  await expect(row('Lungo termine')).toContainText(/\+2\.592\s€/);
  await expect(row('Medio termine')).toContainText('+4,8%');
  await expect(row('Medio termine')).toContainText(/\+1\.728\s€/);
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('Lungo termine ha reso di più')).toBeVisible();
  if (process.env.SHOTS) {
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${process.env.SHOTS}/rend-1.png`, fullPage: true });
  }
});

test('the Panoramica says value, gain and status of each, and opens it in Allocazione', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'load' });
  const list = page.getByRole('list', { name: 'Valore e guadagno di ogni portafoglio' });
  const row = (name: string) => list.getByRole('listitem').filter({ hasText: name });
  // Today every price is 100 € on a cost of 90 €: 400 units and 160 units.
  await expect(row('Medio termine')).toContainText(/40\.000\s€/, { timeout: 60_000 });
  await expect(row('Medio termine')).toContainText(/\+4\.000\s€/);
  await expect(row('Medio termine')).toContainText('fuori soglia');
  await expect(row('Lungo termine')).toContainText(/16\.000\s€/);
  await expect(row('Lungo termine')).toContainText(/\+1\.600\s€/);
  await expect(row('Lungo termine')).toContainText('in linea');
  if (process.env.SHOTS) {
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${process.env.SHOTS}/pan-1440.png` });
  }
  await row('Lungo termine').getByRole('link').click();
  await expect(page.getByRole('region', { name: 'Verdetto di Lungo termine' })).toBeVisible({ timeout: 60_000 });
});

test('Patrimonio has the same rows beside Costi, on one line at 1440 (D-CF53)', async ({ page }) => {
  // Costi exists once an instrument says what it costs.
  const db = await admin();
  await db.collection('assets').doc('pf-usa').update({ totalExpenseRatio: 0.2 });
  await db.collection('dashboardOverviewSummaries').doc('portafogli-user').delete();
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  const list = page.getByRole('list', { name: 'Valore e guadagno di ogni portafoglio' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Lungo termine' })).toContainText(/16\.000\s€/, { timeout: 60_000 });
  const costi = page.getByRole('region', { name: 'Costi', exact: true });
  const [left, right] = [(await list.boundingBox())!, (await costi.boundingBox())!];
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
  expect(right.y).toBeLessThan(left.y + left.height);
  if (process.env.SHOTS) {
    await costi.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${process.env.SHOTS}/pat-1440.png` });
  }
});

test('a failed read of the portfolios says so and leaves the page standing', async ({ page }) => {
  await page.route('**/api/portfolios?**', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/dashboard/performance', { waitUntil: 'load' });
  await expect(page.getByText('I portafogli non sono stati letti')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('region', { name: 'Verdetto sui rendimenti' })).toBeVisible();
});
