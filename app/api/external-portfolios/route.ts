import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { createExternalPortfolio, getExternalPortfolios } from '@/lib/server/externalPortfolios';
import { parseOr400, portfolioInputSchema } from '@/lib/server/validation';

/** GET /api/external-portfolios?userId=... — the portfolios outside the wealth as they stand; nothing is synced (the demo). */
export async function GET(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await getExternalPortfolios(ownerId as string));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'GET /api/external-portfolios');
  }
}

/** POST /api/external-portfolios — create one. Body: { userId, portfolio: PortfolioInput }. */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; portfolio?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(portfolioInputSchema, body.portfolio);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await createExternalPortfolio(ownerId as string, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/external-portfolios');
  }
}
