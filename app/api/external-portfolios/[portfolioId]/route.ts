import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import {
  deleteExternalPortfolio,
  removeExternalInstrument,
  saveExternalInstrument,
  setExternalCashView,
  updateExternalPortfolio,
} from '@/lib/server/externalPortfolios';
import { externalPortfolioPatchSchema, parseOr400 } from '@/lib/server/validation';

type Context = { params: Promise<{ portfolioId: string }> };

/** PATCH /api/external-portfolios/[portfolioId] — the form, the liquidity view, or one instrument. Body: { userId, patch }. */
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; patch?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(externalPortfolioPatchSchema, body.patch);
    if (!parsed.ok) return parsed.response;
    const patch = parsed.data;
    const owner = ownerId as string;
    if ('cashView' in patch) return NextResponse.json(await setExternalCashView(owner, portfolioId, patch.cashView));
    if ('portfolio' in patch) return NextResponse.json(await updateExternalPortfolio(owner, portfolioId, patch.portfolio));
    if ('instrument' in patch) return NextResponse.json(await saveExternalInstrument(owner, portfolioId, patch.instrument));
    return NextResponse.json(await removeExternalInstrument(owner, portfolioId, patch.removeInstrumentId));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'PATCH /api/external-portfolios/[portfolioId]');
  }
}

/** DELETE /api/external-portfolios/[portfolioId]?userId=... — with its operations; the expenses stay, unlinked. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await deleteExternalPortfolio(ownerId as string, portfolioId));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'DELETE /api/external-portfolios/[portfolioId]');
  }
}
