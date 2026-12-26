import { type NextRequest, NextResponse } from 'next/server';
import { refuseStranger } from '../../../../lib/auth/user';
import { logOut, setReminder, zerodhaState } from '../../../../lib/phone/zerodha.server';

/**
 * The phone app's Zerodha screen. No answer holds the login itself.
 *   GET               → is there a login for today (asks Zerodha), the reminder switch
 *   POST { remind }   → the 8:45 reminder on or off
 *   DELETE            → log out; refused while real orders are on
 * Logging in is ./login, which leaves for Zerodha's own page and comes back to ./callback.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const answer = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const run = async (fn: () => Promise<Response>) => {
  const no = await refuseStranger();
  if (no) return no;
  try {
    return await fn();
  } catch (e) {
    console.error('phone zerodha:', (e as Error).name);
    return answer({ error: 'The server could not answer' }, 503);
  }
};

export const GET = () => run(async () => answer(await zerodhaState()));

export const POST = (req: NextRequest) =>
  run(async () => {
    const { remind } = ((await req.json().catch(() => null)) ?? {}) as { remind?: unknown };
    if (typeof remind !== 'boolean') return answer({ error: 'remind must be true or false' }, 400);
    await setReminder(remind);
    return answer(await zerodhaState());
  });

export const DELETE = () =>
  run(async () => ((await logOut()) ? answer(await zerodhaState()) : answer({ error: 'Real orders are on, so auto needs this login.' }, 409)));
