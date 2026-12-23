/**
 * «Versamento per …» in the expense form: which portfolio outside the wealth a row feeds, and what it
 * buys there. The field's value is one string; `undefined` = the reader never touched it, so a new row
 * follows its category (doc/portafogli/README.md § Fase 2).
 */

import type { Expense } from '@/types/expenses';
import type { ExternalPortfolio } from '@/types/externalPortfolios';

export const NO_PAYMENT = '__none__';
const SEPARATOR = '|';

type PaymentLink = Pick<Expense, 'externalPortfolioId' | 'externalInstrumentId'>;

export const toPaymentChoice = ({ externalPortfolioId, externalInstrumentId }: PaymentLink): string =>
  externalPortfolioId ? `${externalPortfolioId}${SEPARATOR}${externalInstrumentId ?? ''}` : NO_PAYMENT;

export function fromPaymentChoice(choice: string): PaymentLink {
  if (choice === NO_PAYMENT) return {};
  const [externalPortfolioId, instrumentId] = choice.split(SEPARATOR);
  return { externalPortfolioId, ...(instrumentId ? { externalInstrumentId: instrumentId } : {}) };
}

/** What the category proposes; the sub-category linked on purpose wins over a whole category. */
export function suggestPaymentChoice(portfolios: readonly ExternalPortfolio[], categoryId: string | undefined, subCategoryId: string | undefined): string {
  if (!categoryId) return NO_PAYMENT;
  const linked = portfolios.filter(({ link }) => link?.categoryId === categoryId);
  const match = linked.find(({ link }) => link?.subCategoryId && link.subCategoryId === subCategoryId) ?? linked.find(({ link }) => !link?.subCategoryId);
  return match ? toPaymentChoice({ externalPortfolioId: match.id, externalInstrumentId: match.link?.instrumentId ?? undefined }) : NO_PAYMENT;
}

/** Every portfolio with each of its instruments, and the payment that stays in liquidity. */
export function listPaymentChoices(portfolios: readonly ExternalPortfolio[]): Array<{ value: string; label: string }> {
  return portfolios.flatMap((portfolio) => [
    ...portfolio.instruments.map((instrument) => ({ value: toPaymentChoice({ externalPortfolioId: portfolio.id, externalInstrumentId: instrument.id }), label: `${portfolio.name} · ${instrument.name}` })),
    { value: toPaymentChoice({ externalPortfolioId: portfolio.id }), label: `${portfolio.name} · resta in liquidità` },
  ]);
}
