/**
 * A portfolio outside the wealth must never reach a figure of the wealth (doc/portafogli/README.md,
 * D-PF11). Its data lives in collections of its own; this holds the list of files allowed to read it,
 * so a page, an email or the FIRE that starts to must be added here on purpose.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const ALLOWED = [
  /^types\/externalPortfolios\.ts$/,
  /^types\/expenses\.ts$/, // only names the file in a comment
  /^lib\/utils\/(externalPortfolio(Narrative)?|externalPaymentChoice)\.ts$/,
  /^lib\/(services\/expenseService|utils\/recurringReminders)\.ts$/, // copy the link from row to row
  /^lib\/server\/(externalPortfolios|marketCloses|validation)\.ts$/,
  /^lib\/services\/externalPortfolioService\.ts$/,
  /^lib\/hooks\/useExternalPortfolios\.ts$/,
  /^lib\/query\/queryKeys\.ts$/,
  /^app\/api\/(external-portfolios|portfolios\/\[portfolioId\]\/move)\//,
  /^app\/api\/cron\/daily-dividend-processing\/route\.ts$/,
  /^app\/dashboard\/allocation\//,
  /^components\/external-portfolios\//,
  /^components\/allocation\/portfolios\/(PortfolioEditorDialog|PortfoliosEntryTile|PortfoliosPanel)\.tsx$/,
  /^components\/expenses\/ExpenseDialog\.tsx$/, // the choice «Versamento per»
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(entry) ? [relative(ROOT, full)] : [];
  });
}

describe('the portfolios outside the wealth', () => {
  it('are read only by their own page, the expense form and the evening run', () => {
    const readers = ['app', 'components', 'lib', 'types']
      .flatMap((dir) => filesUnder(join(ROOT, dir)))
      .filter((file) => /externalPortfolios?\b|externalTrades|external-portfolios|ExternalPortfolio/.test(readFileSync(join(ROOT, file), 'utf-8')));
    expect(readers.length).toBeGreaterThan(8);
    expect(readers.filter((file) => !ALLOWED.some((pattern) => pattern.test(file)))).toEqual([]);
  });
});
