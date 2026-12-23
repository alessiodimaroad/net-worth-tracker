/**
 * Separate portfolios at 390 (doc/guide/portafogli.md): the whole creation, the assignment and one portfolio's view
 * fit the width, the controls are 44px, and the account starts from the fixture with no portfolio.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

const seedData = () => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', 'data'], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(seedData);
test.afterAll(seedData);

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const tall = async (locator: ReturnType<Page['locator']>) => expect((await locator.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);

test('created, filled and read on a phone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  const start = page.getByRole('button', { name: 'Crea un portafoglio' });
  await start.click({ timeout: 60_000 });
  const editor = page.getByRole('dialog', { name: 'Nuovo portafoglio' });
  await editor.getByLabel('Nome').fill('Medio termine');
  await tall(editor.getByLabel('Large cap, percentuale'));
  await shot(page, 'm1-nuovo');
  await editor.getByRole('button', { name: 'Crea portafoglio' }).click();
  await expect(editor).toBeHidden({ timeout: 30_000 });
  await fits(page);
  await shot(page, 'm2-strategia');

  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Assegna operazioni e conti' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Assegna ai portafogli' });
  await dialog.getByRole('button', { name: 'Seleziona tutte (7)' }).click();
  await tall(dialog.getByRole('button', { name: 'Tutto a Medio termine' }));
  await dialog.getByRole('button', { name: 'Tutto a Medio termine' }).click();
  await shot(page, 'm3-assegna');
  await dialog.getByRole('button', { name: 'Assegna (7)' }).click();
  await expect(dialog.getByText('Nessuna operazione da assegnare.')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Chiudi' }).last().click();
  await fits(page);
  await shot(page, 'm4-tutto');

  const pill = page.getByRole('radiogroup', { name: 'Portafoglio' }).getByRole('radio', { name: 'Medio termine' });
  await pill.click();
  await page.getByRole('button', { name: 'Classifica gli strumenti' }).click();
  const classify = page.getByRole('dialog', { name: 'Classifica i tuoi strumenti' });
  await shot(page, 'm5-classifica');
  for (const [name, voice] of [['Azioni USA Large Cap', 'Large cap'], ['Small Cap Value', 'Small cap value'], ['Titoli di Stato 20+', 'Obbligazioni lunghe'], ['Titoli di Stato 1-3', 'Obbligazioni brevi'], ['Oro Fisico', 'Gold']]) {
    await classify.getByRole('combobox', { name: `Voce di ${name}` }).click();
    await page.getByRole('option', { name: voice, exact: true }).click();
  }
  await classify.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(classify).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Voci del target' })).toBeVisible();
  await fits(page);
  await shot(page, 'm6-medio');
  await page.getByText('Ordini', { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, 'm7-ordini');

  // «Investito nel {anno}» on a phone: a closed row on both pages, its pill inside once open.
  for (const [path, id] of [['/dashboard/assets', 'patrimonio-investito'], ['/dashboard', 'panoramica-investito']] as const) {
    await page.goto(path, { waitUntil: 'load' });
    const row = page.locator(`section#${id}`);
    await row.getByRole('button').first().click({ timeout: 60_000 });
    const portfolios = row.getByRole('radio', { name: 'Portafogli' });
    await tall(portfolios);
    await portfolios.click();
    await expect(row.getByText('Medio termine')).toBeVisible();
    await fits(page);
    await row.scrollIntoViewIfNeeded();
    await shot(page, `m8-${id}`);
  }
});
