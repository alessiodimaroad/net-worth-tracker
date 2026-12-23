import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { assignPortfolioShares } from '@/lib/server/assetTransactionUseCase';
import { assignPortfolioSharesSchema, parseOr400 } from '@/lib/server/validation';
import { getTradeErrorResponse } from '../errorResponse';

/**
 * POST /api/asset-transactions/assign — one split among the portfolios for many purchases already
 * registered. Body: { userId, assignment: { transactionIds, portfolioShares } }.
 */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; assignment?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(assignPortfolioSharesSchema, body.assignment);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await assignPortfolioShares(ownerId as string, parsed.data.transactionIds, parsed.data.portfolioShares));
  } catch (error) {
    return getTradeErrorResponse(error, 'POST /api/asset-transactions/assign');
  }
}
