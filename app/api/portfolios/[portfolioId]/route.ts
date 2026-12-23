import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { deletePortfolio, setPortfolioCashView, updatePortfolio } from '@/lib/server/portfolios';
import { parseOr400, portfolioPatchSchema } from '@/lib/server/validation';
import { getPortfolioErrorResponse } from '../errorResponse';

type Context = { params: Promise<{ portfolioId: string }> };

/** PATCH /api/portfolios/[portfolioId] — the whole form, or the liquidity view alone. Body: { userId, patch }. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; patch?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(portfolioPatchSchema, body.patch);
    if (!parsed.ok) return parsed.response;
    const document =
      'cashView' in parsed.data
        ? await setPortfolioCashView(ownerId as string, portfolioId, parsed.data.cashView)
        : await updatePortfolio(ownerId as string, portfolioId, parsed.data.portfolio);
    return NextResponse.json(document);
  } catch (error) {
    return getPortfolioErrorResponse(error, 'PATCH /api/portfolios/[portfolioId]');
  }
}

/** DELETE /api/portfolios/[portfolioId]?userId=... — its quotas go back outside; no trade is touched. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await deletePortfolio(ownerId as string, portfolioId));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'DELETE /api/portfolios/[portfolioId]');
  }
}
