import { NextResponse } from 'next/server';
import { refuseStranger } from '../../../../../lib/auth/user';
import {
  codeVersion,
  compareRecordedSession,
  streamRecordedComparisons,
  listRecordedDelta,
  listRecordedFutures,
  listRecordedStocks,
  validRecordedSession,
  recordedSettings,
} from '../../../../../lib/tv/recorded-futures.server';

export const dynamic = 'force-dynamic';

/** The recorded sessions: futures (default), `?kind=stocks` for the NSE cash stocks, `?kind=crypto` for Delta. POST replays any kind. */
export async function GET(req: Request) {
  const kind = new URL(req.url).searchParams.get('kind');
  const list$ = kind === 'stocks' ? listRecordedStocks() : kind === 'crypto' ? listRecordedDelta() : listRecordedFutures();
  const [list, version] = await Promise.all([list$, codeVersion()]);
  return NextResponse.json({ ...list, version });
}

export async function POST(req: Request) {
  const no = await refuseStranger();
  if (no) return no;
  const request = await req.json().catch(() => null);
  const chart = recordedSettings(request?.chart);
  const variant = recordedSettings(request?.variant);
  // Many sessions in one request: one JSON line per session, streamed as each finishes.
  if (Array.isArray(request?.sessions)) {
    if (request.sessions.length > 500 || !request.sessions.every(validRecordedSession) || !chart || !variant) {
      return NextResponse.json({ error: 'Invalid backtest sessions or settings' }, { status: 400 });
    }
    return new Response(streamRecordedComparisons(request.sessions, chart, variant, req.signal, request.fresh === true), {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!validRecordedSession(request?.session) || !chart || !variant) {
    return NextResponse.json({ error: 'Invalid backtest session or settings' }, { status: 400 });
  }
  try {
    return NextResponse.json(await compareRecordedSession(request.session, chart, variant, request.fresh === true));
  } catch {
    return NextResponse.json({ session: request.session, skipped: 'Could not replay this session' });
  }
}
