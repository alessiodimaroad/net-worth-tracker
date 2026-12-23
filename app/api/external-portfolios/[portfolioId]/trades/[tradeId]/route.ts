import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { deleteExternalTrade, updateExternalTrade } from '@/lib/server/externalPortfolios';
import { externalTradePatchSchema, parseOr400 } from '@/lib/server/validation';

type Context = { params: Promise<{ portfolioId: string; tradeId: string }> };

/** PATCH …/trades/[tradeId] — the whole operation, or its figures alone when it comes from an expense. Body: { userId, trade }. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId, tradeId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; trade?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(externalTradePatchSchema, body.trade);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await updateExternalTrade(ownerId as string, portfolioId, tradeId, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'PATCH /api/external-portfolios/[portfolioId]/trades/[tradeId]');
  }
}

/** DELETE …/trades/[tradeId]?userId=... — refused on one born from an expense: that one follows its expense. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId, tradeId } = await params;
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await deleteExternalTrade(ownerId as string, portfolioId, tradeId));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'DELETE /api/external-portfolios/[portfolioId]/trades/[tradeId]');
  }
}
