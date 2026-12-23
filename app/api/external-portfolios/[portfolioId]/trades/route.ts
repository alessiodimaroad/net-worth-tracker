import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { createExternalTrade } from '@/lib/server/externalPortfolios';
import { externalTradeInputSchema, parseOr400 } from '@/lib/server/validation';

type Context = { params: Promise<{ portfolioId: string }> };

/** POST /api/external-portfolios/[portfolioId]/trades — an operation with no expense behind it. Body: { userId, trade }. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; trade?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(externalTradeInputSchema, body.trade);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await createExternalTrade(ownerId as string, portfolioId, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/external-portfolios/[portfolioId]/trades');
  }
}
