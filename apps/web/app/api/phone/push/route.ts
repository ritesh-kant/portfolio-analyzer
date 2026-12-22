import { type NextRequest, NextResponse } from 'next/server';
import { PushStore, deliver, parsePrefs, parseSubscription } from '../../../../ar-trader/push';
import { currentUser } from '../../../../lib/auth/user';

/**
 * The phone app's Alerts screen.
 *   GET                                  → { key }: the public push key the phone subscribes with
 *   POST { subscription, prefs?, test? } → { prefs, sent? }: add or refresh this phone, set its switches, send it a test
 *   DELETE { endpoint }                  → forget this phone
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const answer = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const failed = (e: unknown) => {
  console.error('phone push:', (e as Error).name);
  return answer({ error: 'Alerts could not be reached' }, 503);
};

export async function GET() {
  if (!(await currentUser())) return answer({ error: 'Unauthorized' }, 401);
  try {
    return answer({ key: (await (await PushStore.open()).vapid()).publicKey });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return answer({ error: 'Unauthorized' }, 401);
  const body = (await req.json().catch(() => null)) as { subscription?: unknown; prefs?: unknown; test?: unknown } | null;
  const sub = parseSubscription(body?.subscription);
  const prefs = body?.prefs === undefined ? null : parsePrefs(body.prefs);
  if (!sub || (body?.prefs !== undefined && !prefs)) return answer({ error: 'Not a valid subscription' }, 400);
  try {
    const store = await PushStore.open();
    // the push service wants an https address of the sender; on localhost there is none
    const site = req.nextUrl.hostname === 'localhost' ? 'https://localhost' : `https://${req.headers.get('host') ?? req.nextUrl.host}`;
    const saved = await store.save(sub, user.email, site, prefs);
    if (body?.test !== true) return answer({ prefs: saved });
    const sent = await deliver(
      store,
      { _id: '', email: user.email, site, prefs: saved, createdAt: 0, ...sub },
      { kind: 'always', title: 'Alerts are working', body: 'This is how a trade alert will look.', ttl: 300 },
      (l) => console.log(l),
      undefined,
      [1000],
    );
    return answer({ prefs: saved, sent });
  } catch (e) {
    return failed(e);
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await currentUser())) return answer({ error: 'Unauthorized' }, 401);
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== 'string') return answer({ error: 'No endpoint' }, 400);
  try {
    await (await PushStore.open()).remove(body.endpoint);
    return answer({ ok: true });
  } catch (e) {
    return failed(e);
  }
}
