/**
 * The accumulation plan divided among the portfolios at 390 (doc/portafogli/README.md § Fase 3): the three steps
 * fit the width, the fields are 44px, and Portafogli del piano is a closed row under the month.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

const seed = (mode: 'data' | 'assigned') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(() => seed('assigned'));
test.afterAll(() => seed('data'));

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const tall = async (locator: ReturnType<Page['locator']>) => expect((await locator.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);

test('written, activated and read on a phone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Crea piano' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Medio termine').fill('30');
  await dialog.getByLabel('Lungo termine').fill('70');
  await tall(dialog.getByLabel('Lungo termine'));
  await dialog.getByLabel('Conto Investimenti').click();
  await dialog.getByLabel('Durata (mesi)').fill('5');
  await dialog.getByRole('combobox').first().click();
  await page.getByRole('option').first().click();
  await dialog.getByLabel('Medio termine').scrollIntoViewIfNeeded();
  await shot(page, 'm1-passo1');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await tall(dialog.getByRole('combobox', { name: 'Cosa comprare per Azioni, Lungo termine' }));
  await fits(page);
  await shot(page, 'm2-passo2');
  await dialog.getByRole('button', { name: 'Avanti' }).click();
  await expect(dialog.getByText('1 + 6').first()).toBeVisible();
  await fits(page);
  await shot(page, 'm3-passo3');
  await dialog.getByRole('button', { name: 'Attiva piano' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  await expect(page.getByText('1 a Medio termine · 6 a Lungo termine')).toBeVisible();
  await fits(page);
  await shot(page, 'm4-attivo');
  const row = page.locator('#acc-classi-trigger');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await row.click();
  await expect(page.getByRole('region', { name: 'Medio termine' })).toContainText('30% della rata');
  await page.getByRole('region', { name: 'Medio termine' }).scrollIntoViewIfNeeded();
  await fits(page);
  await shot(page, 'm5-portafogli');
});
