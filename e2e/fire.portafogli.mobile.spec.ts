/** The portfolios that count for the FIRE at 390: the choice fits, every target is a finger's, the page never scrolls sideways. */
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const seed = (mode: 'data' | 'assigned') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(() => seed('assigned'));
test.afterAll(() => seed('data'));

test('the choice at 390', async ({ page }) => {
  await page.goto('/dashboard/fire-simulations?piano=portafogli', { waitUntil: 'load' });
  const group = page.getByRole('radiogroup', { name: 'Quali portafogli contano per il FIRE' });
  await expect(group).toBeVisible({ timeout: 60_000 });
  for (const option of await group.getByRole('radio').all()) expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await group.getByRole('radio', { name: 'Scegli i portafogli' }).click();
  const list = page.getByRole('list', { name: 'Portafogli che contano per il FIRE' });
  await expect(list.getByRole('checkbox')).toHaveCount(3);
  for (const label of await list.locator('label').all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await list.getByText('Medio termine').click();
  await expect(page.getByText('Contano Lungo termine e ciò che è fuori dai portafogli')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) {
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.SHOTS}/fire-3-390.png` });
  }
});
