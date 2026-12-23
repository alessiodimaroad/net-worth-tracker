/**
 * The accumulation plan divided among the portfolios (doc/portafogli/README.md § Fase 3), at 1440 on the portfolios'
 * own account with its trades already divided. One journey: the plan is written 30/70, activated, its merged purchase
 * registered already divided, the target of a portfolio changed and the plan reviewed. The arithmetic belongs to
 * Vitest (`accumulationPlanSplit`); here a figure per view proves the wiring.
 *
 * 1.000 € a month for five months, from the account: Medio termine (40.000 €) is behind on Large cap and Lunghe, Lungo termine is on
 * its target. Month 1 buys 7 USAX — 1 for Medio, 6 for Lungo — and 1 LNGX for Medio.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

test.describe.configure({ mode: 'serial' });

const seed = (mode: 'data' | 'assigned') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(() => seed('assigned'));
test.afterAll(() => seed('data'));

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}
const storedPlan = async () => {
  const rows = await (await admin()).collection('accumulationPlans').where('userId', '==', 'portafogli-user').get();
  expect(rows.size).toBe(1);
  return rows.docs[0].data();
};
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const open = (page: Page) => page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name }).filter({ has: page.getByRole('button') });

test('a plan is written divided 30/70 and activated', async ({ page }) => {
  await open(page);
  await expect(page.getByText('verso i target dei tuoi portafogli').first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '1-vuoto');
  await page.getByRole('button', { name: 'Crea piano' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio', { name: 'Tra i portafogli' })).toBeChecked();
  await dialog.getByLabel('Medio termine').fill('30');
  await expect(dialog.getByText('deve essere 100%')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Avanti' })).toBeDisabled();
  await dialog.getByLabel('Lungo termine').fill('70');
  await dialog.getByLabel('Conto Investimenti').click();
  await dialog.getByLabel('Durata (mesi)').fill('5');
  await dialog.getByRole('combobox').first().click();
  await page.getByRole('option').first().click();
  await expect(dialog.getByText('300 € al mese')).toBeVisible();
  await shot(page, '2-passo1');

  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Cosa comprare per Azioni, Lungo termine' })).toContainText('Azioni USA Large Cap');
  await shot(page, '3-passo2');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await expect(dialog.getByText('1 + 6').first()).toBeVisible();
  await expect(dialog.getByText('Aggiorna anche il portafoglio modello')).toHaveCount(0);
  await shot(page, '4-passo3');
  await dialog.getByRole('button', { name: 'Attiva piano' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  await expect(row(page, 'Azioni USA Large Cap').getByText('1 a Medio termine · 6 a Lungo termine')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Lungo termine' })).toContainText('70% della rata');
  await expect(page.getByText('Classi del piano')).toHaveCount(0);
  // The money is there and no price moved: nothing to recalculate.
  await expect(page.getByText('I prezzi sono cambiati')).toHaveCount(0);
  await shot(page, '5-attivo');
  const plan = await storedPlan();
  expect(plan.split).toEqual([{ portfolioId: 'pf-medio', percent: 30 }, { portfolioId: 'pf-lungo', percent: 70 }]);
  expect(plan.installments[0].lines.map((line: { positionId: string }) => line.positionId)).toEqual(['buy:pf-usa', 'buy:pf-lunghe']);
});

test('«Registra» opens the purchase already divided, and the trade keeps it', async ({ page }) => {
  await open(page);
  await row(page, 'Azioni USA Large Cap').getByRole('button', { name: 'Registra' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Medio termine')).toHaveValue(/^14,28/);
  await expect(dialog.getByLabel('Lungo termine')).toHaveValue(/^85,71/);
  await dialog.locator('#trade-price').fill('100');
  await dialog.getByLabel('Lungo termine').scrollIntoViewIfNeeded();
  await shot(page, '6-registra');
  await dialog.getByRole('button', { name: /Registra/ }).last().click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row(page, 'Azioni USA Large Cap').getByText('Registrato')).toBeVisible({ timeout: 30_000 });
  const trades = await (await admin()).collection('assetTransactions').where('userId', '==', 'portafogli-user').where('assetId', '==', 'pf-usa').get();
  const made = trades.docs.map((doc) => doc.data()).find((trade) => trade.quantity === 7);
  expect(made?.portfolioShares).toHaveLength(2);
});

test('a purchase already in the Registro takes the division when it is confirmed', async ({ page }) => {
  const db = await admin();
  const at = new Date();
  await db.collection('assetTransactions').doc('pf-lunghe-extra').set({ userId: 'portafogli-user', assetId: 'pf-lunghe', type: 'buy', date: at, quantity: 1, pricePerUnit: 100, currency: 'EUR', priceEur: 100, createdAt: at, updatedAt: at });
  await open(page);
  const bonds = row(page, 'Titoli di Stato 20+');
  await expect(bonds.getByText('prende anche la divisione')).toBeVisible({ timeout: 60_000 });
  await bonds.getByRole('button', { name: 'Conferma' }).click();
  await expect(bonds.getByText('Registrato')).toBeVisible({ timeout: 30_000 });
  expect((await db.collection('assetTransactions').doc('pf-lunghe-extra').get()).data()?.portfolioShares).toEqual([{ portfolioId: 'pf-medio', percent: 100 }]);
});

test('a target changed since is said, and the review writes the plan on the new one', async ({ page }) => {
  const ref = (await admin()).collection('portfolios').doc('portafogli-user');
  const data = (await ref.get()).data()!;
  data.portfolios[1].lines[0].percent = 80;
  data.portfolios[1].lines[1].percent = 20;
  await ref.set(data);
  await open(page);
  await expect(page.getByText('Il target di Lungo termine è cambiato')).toBeVisible({ timeout: 60_000 });
  // Everything of the month is registered: nothing to recalculate.
  await expect(page.getByText('I prezzi sono cambiati')).toHaveCount(0);
  await shot(page, '7-target-cambiato');
  await page.getByRole('button', { name: 'Rivedi il piano' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Lungo termine')).toHaveValue('70');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await dialog.getByRole('button', { name: 'Salva la revisione' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Il target di Lungo termine è cambiato')).toHaveCount(0);
  const plan = await storedPlan();
  expect(plan.positions.filter((position: { portfolioId: string }) => position.portfolioId === 'pf-lungo').map((position: { targetPercentage: number }) => position.targetPercentage)).toEqual([80, 20]);
  await page.getByRole('button', { name: 'Calendario' }).click();
  await expect(page.getByRole('dialog').getByText('Azioni', { exact: true })).toHaveCount(0);
  await shot(page, '8-calendario');
});

test('back to one plan, the division is gone from the stored plan', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Rivedi il piano' }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Un piano solo' }).click();
  await expect(dialog.getByLabel('Lungo termine')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await shot(page, '9-un-piano-solo');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await dialog.getByRole('button', { name: 'Salva la revisione' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const plan = await storedPlan();
  expect(plan.split).toBeUndefined();
  expect(plan.positions.some((position: { portfolioId?: string }) => position.portfolioId)).toBe(false);
});
