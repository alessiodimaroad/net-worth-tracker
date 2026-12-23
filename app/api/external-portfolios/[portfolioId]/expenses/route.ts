import { NextRequest, NextResponse } from 'next/server';
import { getPortfolioErrorResponse } from '@/app/api/portfolios/errorResponse';
import { assertCanAccessAccount, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { linkExpenses, listLinkableExpenses } from '@/lib/server/externalPortfolios';
import { externalLinkSchema, parseOr400 } from '@/lib/server/validation';

type Context = { params: Promise<{ portfolioId: string }> };

/** GET /api/external-portfolios/[portfolioId]/expenses?userId=&categoryId=&subCategoryId= — the past expenses it could be fed by. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const query = request.nextUrl.searchParams;
    const ownerId = query.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    const categoryId = query.get('categoryId');
    if (!categoryId) return NextResponse.json({ error: 'categoryId is required' }, { status: 400 });
    return NextResponse.json({ expenses: await listLinkableExpenses(ownerId as string, portfolioId, categoryId, query.get('subCategoryId') ?? undefined) });
  } catch (error) {
    return getPortfolioErrorResponse(error, 'GET /api/external-portfolios/[portfolioId]/expenses');
  }
}

/** POST /api/external-portfolios/[portfolioId]/expenses — link and unlink past expenses. Body: { userId, link }. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const { portfolioId } = await params;
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; link?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(externalLinkSchema, body.link);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await linkExpenses(ownerId as string, portfolioId, parsed.data));
  } catch (error) {
    return getPortfolioErrorResponse(error, 'POST /api/external-portfolios/[portfolioId]/expenses');
  }
}
