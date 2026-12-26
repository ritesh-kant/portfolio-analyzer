import type { NextRequest } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import { finishLogin, zerodhaKeys } from '../../../../../lib/phone/zerodha.server';
import { requestToken } from '../../../../../lib/phone/zerodha';

/** Zerodha sends the browser here after its login page. Always ends back in the app, which says how it went. */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const no = await refuseStranger();
  if (no) return no;
  const keys = zerodhaKeys();
  const code = requestToken(req.nextUrl.searchParams, req.cookies.get('zerodha_state')?.value);
  let how = 'failed';
  if (keys && code) {
    try {
      await finishLogin(keys, code);
      how = 'ok';
    } catch (e) {
      // the name only: a message could repeat what was sent
      console.error('zerodha login:', (e as Error).name, (e as { kind?: string }).kind ?? '');
    }
  }
  return new Response(null, {
    status: 303,
    headers: { Location: `/m?zerodha=${how}`, 'Cache-Control': 'no-store', 'Set-Cookie': 'zerodha_state=; Path=/api/phone/zerodha; Max-Age=0; HttpOnly; SameSite=Lax' },
  });
}
