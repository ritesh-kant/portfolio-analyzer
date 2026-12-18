import { NextResponse } from 'next/server';
import {
  compareRecordedSession,
  streamRecordedComparisons,
  listRecordedFutures,
  listRecordedStocks,
  validRecordedSession,
  validRecordedSettings,
} from '../../../../../lib/tv/recorded-futures.server';

export const dynamic = 'force-dynamic';

/** The recorded sessions: futures (default), or `?kind=stocks` for the NSE cash stocks. POST replays either kind. */
export async function GET(req: Request) {
  const stocks = new URL(req.url).searchParams.get('kind') === 'stocks';
  return NextResponse.json(await (stocks ? listRecordedStocks() : listRecordedFutures()));
}

export async function POST(req: Request) {
  const request = await req.json().catch(() => null);
  // Many sessions in one request: one JSON line per session, streamed as each finishes.
  if (Array.isArray(request?.sessions)) {
    if (request.sessions.length > 500 || !request.sessions.every(validRecordedSession) ||
      !validRecordedSettings(request?.chart) || !validRecordedSettings(request?.variant)) {
      return NextResponse.json({ error: 'Invalid backtest sessions or settings' }, { status: 400 });
    }
    return new Response(streamRecordedComparisons(request.sessions, request.chart, request.variant, req.signal), {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!validRecordedSession(request?.session) ||
    !validRecordedSettings(request?.chart) || !validRecordedSettings(request?.variant)) {
    return NextResponse.json({ error: 'Invalid backtest session or settings' }, { status: 400 });
  }
  try {
    return NextResponse.json(await compareRecordedSession(request.session, request.chart, request.variant));
  } catch {
    return NextResponse.json({ session: request.session, skipped: 'Could not replay this session' });
  }
}
