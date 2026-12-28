import { NextRequest, NextResponse } from 'next/server';
import { assertCanAccessAccount, getApiAuthErrorResponse, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { changeSavingsJars, getSavingsJars, SavingsJarError } from '@/lib/server/savingsJars';
import { parseOr400, savingsJarsChangeSchema } from '@/lib/server/validation';

function errorResponse(error: unknown, operation: string): NextResponse {
  const authResponse = getApiAuthErrorResponse(error);
  if (authResponse) return authResponse;
  if (error instanceof SavingsJarError) return NextResponse.json({ error: error.userMessage }, { status: error.status });
  console.error(`[${operation}] Unexpected error:`, error);
  return NextResponse.json({ error: 'Errore durante il salvataggio del salvadanaio.' }, { status: 500 });
}

/** GET /api/savings-jars?userId=... — the account's salvadanai and their movements. */
export async function GET(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const ownerId = request.nextUrl.searchParams.get('userId');
    await assertCanAccessAccount(decodedToken, ownerId);
    return NextResponse.json(await getSavingsJars(ownerId as string));
  } catch (error) {
    return errorResponse(error, 'GET /api/savings-jars');
  }
}

/** POST /api/savings-jars — one change, answered with the whole document. Body: { userId, change }. */
export async function POST(request: NextRequest) {
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const body = (await request.json().catch(() => ({}))) as { userId?: unknown; change?: unknown };
    const ownerId = typeof body.userId === 'string' ? body.userId : null;
    await assertCanAccessAccount(decodedToken, ownerId);
    const parsed = parseOr400(savingsJarsChangeSchema, body.change);
    if (!parsed.ok) return parsed.response;
    return NextResponse.json(await changeSavingsJars(ownerId as string, parsed.data));
  } catch (error) {
    return errorResponse(error, 'POST /api/savings-jars');
  }
}
