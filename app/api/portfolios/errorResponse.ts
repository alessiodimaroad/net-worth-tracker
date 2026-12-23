import { NextResponse } from 'next/server';
import { getApiAuthErrorResponse } from '@/lib/server/apiAuth';
import { PortfolioError } from '@/lib/server/portfolios';

/** Auth errors as everywhere, a `PortfolioError` with its own Italian sentence, the rest a logged 500. */
export function getPortfolioErrorResponse(error: unknown, operation: string): NextResponse {
  const authResponse = getApiAuthErrorResponse(error);
  if (authResponse) return authResponse;
  if (error instanceof PortfolioError) return NextResponse.json({ error: error.userMessage }, { status: error.status });
  console.error(`[${operation}] Unexpected error:`, error);
  return NextResponse.json({ error: 'Errore durante il salvataggio dei portafogli.' }, { status: 500 });
}
