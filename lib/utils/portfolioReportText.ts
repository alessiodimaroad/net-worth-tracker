/** The portfolios' report in plain lines for a prompt. Apart from `portfolioReport.ts` because a prompt builder must not load the Firebase SDK. */

import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import type { PortfolioReport } from '@/types/portfolios';

/** The report in plain lines, for a prompt. */
export function formatPortfolioReport(report: PortfolioReport): string[] {
  const euro = (value: number) => cachedFormatCurrencyEUR(value, true);
  const lines = [
    '--- PORTAFOGLI SEPARATI (ognuno con il proprio target) ---',
    'Il patrimonio totale NON ha un target: non dire mai se il totale è in linea o fuori target. Ogni portafoglio si giudica solo sul proprio target, con percentuali sui suoi strumenti, senza la liquidità.',
  ];
  for (const row of report.rows) {
    lines.push(`${row.name}${row.horizonLabel && row.horizonLabel !== row.name ? ` (${row.horizonLabel})` : ''}: ${euro(row.value)}, di cui liquidità ${euro(row.cashValue)} | ${row.status}${row.returnPct != null ? ` | rendimento nel periodo ${row.returnPct >= 0 ? '+' : '−'}${formatPercentageIt(Math.abs(row.returnPct), 1)} (strumenti, senza liquidità), guadagno ${(row.gain ?? 0) >= 0 ? '+' : '−'}${euro(Math.abs(row.gain ?? 0))}` : ''}`);
    for (const line of row.lines) {
      lines.push(`  › ${line.label}: attuale ${formatPercentageIt(line.currentPct, 1)} | target ${formatPercentageIt(line.targetPct, 1)} | scarto ${line.differenceValue >= 0 ? '+' : '−'}${euro(Math.abs(line.differenceValue))}${line.offTarget ? ' | fuori soglia' : ''}`);
    }
    if (row.unclassifiedValue > 0) lines.push(`  › Da classificare: ${euro(row.unclassifiedValue)}`);
  }
  lines.push(`${OUTSIDE_LABEL}: ${euro(report.outsideValue)}`, '');
  return lines;
}
