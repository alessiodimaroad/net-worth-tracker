/**
 * The portfolios that count for the FIRE (doc/portafogli/README.md § Fase 4), at 1440 on the portfolios' own account:
 * Medio termine 40.000 € · Lungo termine 16.000 € at 90/10 · Conto 5.000 € in no portfolio. One journey: no choice, the choice
 * previewed and saved, the same capital and weights in the other tabs, back to everything. The arithmetic belongs to Vitest
 * (`firePortfolios`).
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';
import { openFireView } from './fireNav';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

test.describe.configure({ mode: 'serial' });

const seed = (mode: 'data' | 'assigned') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
async function settingsDoc() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT })).collection('assetAllocationTargets').doc('portafogli-user');
}
const PLAN = { userAge: 40, withdrawalRate: 4, plannedAnnualExpenses: 6_000 };
test.beforeAll(async () => {
  seed('data');
  await (await settingsDoc()).set(PLAN, { merge: true });
});
test.afterAll(() => seed('data'));

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
}
const openPlan = (page: Page) => page.goto('/dashboard/fire-simulations?piano=portafogli', { waitUntil: 'load' });
const choice = (page: Page) => page.getByRole('radiogroup', { name: 'Quali portafogli contano per il FIRE' });
const fact = (page: Page, capital: string) => page.getByText(new RegExp(`Capitale ${capital}\\s€ su 61\\.000\\s€ di patrimonio`)).first();

test('without portfolios the plan has no such choice', async ({ page }) => {
  await page.goto('/dashboard/fire-simulations?piano=aperto', { waitUntil: 'load' });
  await expect(page.getByLabel('Spesa del piano')).toBeVisible({ timeout: 60_000 });
  await expect(fact(page, '56\\.000')).toBeVisible({ timeout: 60_000 });
  await expect(choice(page)).toHaveCount(0);
});

test('with portfolios nothing changes until one is chosen; then the figures follow it, and it is saved', async ({ page }) => {
  seed('assigned');
  await (await settingsDoc()).set(PLAN, { merge: true });
  await openPlan(page);
  await expect(choice(page).getByRole('radio', { name: 'Tutto il patrimonio' })).toBeChecked({ timeout: 60_000 });
  await expect(fact(page, '56\\.000')).toBeVisible();
  await choice(page).getByRole('radio', { name: 'Scegli i portafogli' }).click();
  const list = page.getByRole('list', { name: 'Portafogli che contano per il FIRE' });
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(3);
  await list.getByText('Medio termine').click();
  await list.getByText('Fuori dai portafogli').click();
  await expect(fact(page, '16\\.000')).toBeVisible();
  await expect(page.getByText('Il rendimento segue il suo target.')).toBeVisible();
  await shot(page, 'fire-1-scelta');

  // Nothing chosen: said at the field, not saved.
  await list.getByText('Lungo termine').click();
  await expect(page.getByText('Scegli almeno una voce.')).toBeVisible();
  await list.getByText('Lungo termine').click();
  await page.getByRole('button', { name: 'Salva il piano' }).click();
  await expect(page.getByText('Piano FIRE salvato')).toBeVisible();
  expect((await (await settingsDoc()).get()).data()).toMatchObject({ firePortfolioIds: ['pf-lungo'], targets: { equity: { targetPercentage: 60 } } });
});

test('every tab reads the same choice', async ({ page }) => {
  await page.goto('/dashboard/fire-simulations?tab=ese', { waitUntil: 'load' });
  await expect(fact(page, '16\\.000')).toBeVisible({ timeout: 60_000 });
  await openFireView(page, 'Proiezione');
  await page.getByRole('button', { name: /Parametri/ }).first().click({ timeout: 60_000 });
  await expect(page.getByText('Dai target dei portafogli che contano per il FIRE')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel('Azioni %', { exact: true })).toHaveValue('90');
  await expect(page.getByLabel('Oro %')).toHaveValue('10');
  await shot(page, 'fire-2-proiezione');
  await openFireView(page, 'Dopo il FIRE');
  await page.getByRole('button', { name: /Parametri/ }).first().click({ timeout: 60_000 });
  await expect(page.getByText('Dai target dei portafogli che contano per il FIRE')).toBeVisible({ timeout: 60_000 });
  await openFireView(page, 'Coast FIRE');
  await expect(fact(page, '16\\.000')).toBeVisible();
});

test('back to everything, the field is gone', async ({ page }) => {
  await openPlan(page);
  await expect(choice(page).getByRole('radio', { name: 'Scegli i portafogli' })).toBeChecked({ timeout: 60_000 });
  await choice(page).getByRole('radio', { name: 'Tutto il patrimonio' }).click();
  await expect(fact(page, '56\\.000')).toBeVisible();
  await page.getByRole('button', { name: 'Salva il piano' }).click();
  await expect(page.getByText('Piano FIRE salvato')).toBeVisible();
  expect((await (await settingsDoc()).get()).data()).not.toHaveProperty('firePortfolioIds');
});
