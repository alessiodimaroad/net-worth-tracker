import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { movePortfolio } from '@/lib/server/externalPortfolios';
import { parseOr400 } from '@/lib/server/validation';
import { getPortfolioErrorResponse } from '../../errorResponse';

type Context = { params: Promise<{ portfolioId: string }> };

/** POST /api/portfolios/[portfolioId]/move — «Fa parte del mio patrimonio», on an empty one only. Body: { userId, inNetWorth }. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; inNetWorth?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(z.boolean(), body.inNetWorth);
    if (!parsed.ok) return parsed.response;
    await movePortfolio(ownerId as string, portfolioId, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/portfolios/[portfolioId]/move');
  }
}
