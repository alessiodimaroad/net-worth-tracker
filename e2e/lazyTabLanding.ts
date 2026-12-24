/**
 * «Nothing moves when a lazy Cashflow tab's chunk lands» (2026-10-06): the placeholder the page
 * draws while the chunk is on its way (`components/cashflow/CashflowTabSkeletons.tsx`) must have
 * the geometry of what the tab draws first — its own loading state. Until that day Divisione's fallback
 * lacked the period picker rows, so on a deep link the grid jumped down when the tab mounted. (Dividendi had
 * the same guard until it became a page, 2026-12-24.)
 *
 * The routine holds the tab's chunk, measures the first cell of the placeholder grid, then puts the
 * tab itself in its loading state and measures the same cell again. A helper, not a spec: the
 * FILENAME chooses the account (AGENTS.md § 5), so the specs that run it are `cashflow.split{,.mobile}.spec.ts`.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { holdChunks, holdRequests } from './chunkProbe';

/** A function only the tab's own module defines (a dev chunk keeps the names; the page's chunk names only the path). */
const SPLIT_TAB_SIGNATURE = 'function ExpenseSplitTab(';

/** The first cell of the tile grid inside the panel's loading state (`TileGridSkeleton`). */
function firstSkeletonCell(panel: Locator): Locator {
  return panel.getByRole('status', { name: 'Caricamento' }).locator('.grid > div').first();
}

async function topOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!.y;
}

/**
 * The top once it has stopped moving: a panel enters with `tabPanelSwitch` (6px of rise in 200ms),
 * and a reading taken during it differs from a settled one by a few pixels (2,4 seen 2026-10-06).
 */
async function settledTopOf(locator: Locator): Promise<number> {
  // Two readings 250ms apart (longer than the whole entrance) that agree. `expect.poll` would take
  // its first reading at once, beside the one before it, and call a moving cell still.
  let previous = await topOf(locator);
  for (let attempt = 0; attempt < 20; attempt++) {
    await locator.page().waitForTimeout(250);
    const current = await topOf(locator);
    if (Math.abs(current - previous) < 0.1) return current;
    previous = current;
  }
  throw new Error('the cell never stopped moving');
}

/**
 * Divisione keeps its LIVE period picker while it reads, so its fallback can only mirror it. The
 * chunk is held to measure the fallback; then the tab, ready, is sent to a period not read yet
 * («Quest'anno», a new window) with Firestore's channel held, and its own loading state is measured.
 */
export async function expectSplitTabLandsInPlace(page: Page): Promise<void> {
  const tabChunk = await holdChunks(page, SPLIT_TAB_SIGNATURE);
  await page.goto('/dashboard/cashflow?tab=split', { waitUntil: 'domcontentloaded' });

  const panel = page.getByRole('tabpanel', { name: 'Divisione' });
  const cell = firstSkeletonCell(panel);
  await expect(cell).toBeVisible({ timeout: 60_000 });
  const placeholderTop = await settledTopOf(cell);

  tabChunk.release();
  await expect(panel.getByRole('heading', { name: 'In comune' })).toBeVisible({ timeout: 45_000 });

  const firestore = await holdRequests(page, '**/google.firestore.v1.Firestore/**');
  try {
    await panel.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: /^Tutto il \d{4}$/ }).filter({ visible: true }).first().click();
    await expect(cell).toBeVisible({ timeout: 15_000 });
    expect(Math.abs((await settledTopOf(cell)) - placeholderTop)).toBeLessThan(1);
  } finally {
    await firestore.release();
  }
  await expect(panel.getByRole('heading', { name: 'In comune' })).toBeVisible({ timeout: 30_000 });
}
