import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { syncExternalPortfolios } from '@/lib/server/externalPortfolios';

/** POST /api/external-portfolios/sync — the operations made to agree with the linked expenses, then the picture. Body: { userId }. */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await syncExternalPortfolios(ownerId as string));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/external-portfolios/sync');
  }
}
