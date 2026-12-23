import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { createPortfolio, getPortfoliosAdmin, patchPortfolios } from '@/lib/server/portfolios';
import { parseOr400, portfolioInputSchema, portfoliosPatchSchema } from '@/lib/server/validation';
import { getPortfolioErrorResponse } from './errorResponse';

/** GET /api/portfolios?userId=... — the account's separate portfolios; empty lists when it has none. */
export async function GET(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await getPortfoliosAdmin(ownerId as string));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'GET /api/portfolios');
  }
}

/** POST /api/portfolios — create one. Body: { userId, portfolio: PortfolioInput }. */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; portfolio?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(portfolioInputSchema, body.portfolio);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await createPortfolio(ownerId as string, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/portfolios');
  }
}

/** PATCH /api/portfolios — «Tutto»'s liquidity view, or the split of assets without trades. Body: { userId, patch }. */
export async function PATCH(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; patch?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(portfoliosPatchSchema, body.patch);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await patchPortfolios(ownerId as string, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'PATCH /api/portfolios');
  }
}
