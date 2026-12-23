/** Rendimenti › Portafogli at 390: a closed row that opens on the returns, with no sideways scroll. */
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

const seed = (mode: 'data' | 'returns') => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', mode], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(() => seed('returns'));
test.afterAll(() => seed('data'));

test('the row at 390', async ({ page }) => {
  await page.goto('/dashboard/performance', { waitUntil: 'load' });
  const trigger = page.locator('#rend-portafogli-trigger');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false', { timeout: 60_000 });
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await trigger.click();
  const list = page.getByRole('list', { name: 'Rendimento di ogni portafoglio nel periodo' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) {
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.SHOTS}/rend-390.png` });
  }
});

test('the Panoramica at 390: a closed row, each portfolio a target one can tap', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'load' });
  const trigger = page.locator('#panoramica-portafogli-trigger');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false', { timeout: 60_000 });
  await trigger.click();
  const list = page.getByRole('list', { name: 'Valore e guadagno di ogni portafoglio' });
  const link = list.getByRole('link', { name: /Medio termine/ });
  await expect(link).toBeVisible();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) {
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.SHOTS}/pan-390.png` });
  }
});
