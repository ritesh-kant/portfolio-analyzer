import { NextResponse } from 'next/server';
import { board } from '../../../lib/board/data.server';

export const dynamic = 'force-dynamic';
/** A cold start fetches the instrument master and ~220 stocks' daily history. */
export const maxDuration = 30;

/** GET → the /board snapshot: market overview, every F&O stock's % change, and the strongest movers as cards. */
export async function GET() {
  try {
    return NextResponse.json(await board(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'board unavailable' },
      { status: 502 },
    );
  }
}
