import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionDay, wallClock } from './timeframes.ts';

/** The old exact computation: Intl for every second. */
function reference(sec, timeZone) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(sec * 1000)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000);
}

test('wallClock: the per-15-minute offset cache equals Intl for every zone, across DST changes', () => {
  // US, UK and Australian (Lord Howe: 30-minute DST) changes, India, Nepal (+5:45), Chatham (+12:45 / +13:45)
  const zones = ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kolkata', 'Asia/Kathmandu', 'Pacific/Chatham', 'UTC'];
  const t0 = Date.parse('2026-01-01T00:00:00Z') / 1000;
  for (const tz of zones) {
    // every 7 minutes 13 seconds for a year, plus every second around each 15-minute edge on the DST days
    for (let t = t0; t < t0 + 366 * 86400; t += 433) assert.equal(wallClock(t, tz), reference(t, tz), `${tz} ${t}`);
  }
  for (const [tz, iso] of [
    ['America/New_York', '2026-03-08T07:00:00Z'],
    ['America/New_York', '2026-11-01T06:00:00Z'],
    ['Europe/London', '2026-03-29T01:00:00Z'],
    ['Australia/Lord_Howe', '2026-04-04T15:00:00Z'],
    ['Pacific/Chatham', '2026-04-04T14:00:00Z'],
  ]) {
    const edge = Date.parse(iso) / 1000;
    for (let t = edge - 1800; t <= edge + 1800; t++) assert.equal(wallClock(t, tz), reference(t, tz), `${tz} ${t}`);
  }
  assert.equal(wallClock(1795000000.7, 'Asia/Kolkata'), reference(1795000000, 'Asia/Kolkata'), 'fractions of a second drop, as before');
});

test('sessionDay: the exchange-zone date', () => {
  const t = Date.parse('2026-11-25T23:30:00Z') / 1000;
  assert.equal(sessionDay(t, 'Asia/Kolkata'), '2026-11-26');
  assert.equal(sessionDay(t, 'America/New_York'), '2026-11-25');
});
