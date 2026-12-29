import { NextResponse } from 'next/server';
import { PushStore, pushNotifier } from '../../../../ar-trader/push';
import { ArStore } from '../../../../ar-trader/store';
import { type WatchBeat, watchProblem } from '../../../../lib/phone/watch';
import { loginReminder } from '../../../../lib/phone/zerodha';
import { wantsReminder } from '../../../../lib/phone/zerodha.server';

/**
 * POST → alert the phone when the trader should be running and is not (lib/phone/watch.ts), and before the open, when
 * that switch is on, that nobody has logged in to Zerodha today (lib/phone/zerodha.ts). Called by
 * infrastructure/ar-trader-watch.yml without a sign-in, so it says nothing about what it found, and each alert goes
 * out once a day however often it is called. 503 = the check itself failed (the scheduled call then fails and retries).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  try {
    const nowMs = Date.now();
    // outside these hours this answers without touching the database
    const login = loginReminder(nowMs);
    if (login && (await wantsReminder())) {
      const store = await PushStore.open();
      if (await store.once(login.id)) await pushNotifier(store, (l) => console.log(l)).send(login.alert);
    }
    if (watchProblem([], nowMs)) {
      const beats = await (await ArStore.open()).heartbeat.find({ _id: { $regex: '^live(:|$)' } }, { projection: { at: 1, status: 1, detail: 1 } }).toArray();
      const found = watchProblem(beats as unknown as WatchBeat[], nowMs);
      const store = await PushStore.open();
      if (found && (await store.once(found.id))) await pushNotifier(store, (l) => console.log(l)).send(found.alert);
    }
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('phone watch:', (e as Error).name);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
