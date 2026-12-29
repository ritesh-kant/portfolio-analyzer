import { randomBytes } from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { loginUrl, zerodhaKeys } from '../../../../../lib/phone/zerodha.server';

/** GET → Zerodha's login page. It answers to ./callback, the redirect address of the Kite Connect app. */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const no = await refuseStranger();
  if (no) return no;
  const keys = zerodhaKeys();
  if (!keys) return new Response(null, { status: 303, headers: { Location: '/m?zerodha=failed' } });
  const state = randomBytes(16).toString('hex');
  const res = NextResponse.redirect(loginUrl(keys, state), 303);
  res.headers.set('Cache-Control', 'no-store');
  // lax: it must come along when Zerodha sends the browser back
  res.cookies.set('zerodha_state', state, { httpOnly: true, sameSite: 'lax', secure: req.nextUrl.hostname !== 'localhost', maxAge: 600, path: '/api/phone/zerodha' });
  return res;
}
