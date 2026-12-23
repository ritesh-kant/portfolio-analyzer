import assert from 'node:assert/strict';
import test from 'node:test';
import { nseCompany } from './filings.ts';

test('a stock and its futures share the company filings', () => {
  for (const s of ['TCS.NS', 'TCS1!.NFO', 'TCS26DECFUT.NFO']) assert.deepEqual(nseCompany(s), { company: 'TCS' }, s);
  assert.deepEqual(nseCompany('M&M1!.NFO'), { company: 'M&M' });
  assert.deepEqual(nseCompany('BAJAJ-AUTO26DECFUT.NFO'), { company: 'BAJAJ-AUTO' });
});

test('index futures have no company; other charts are not NSE', () => {
  for (const s of ['NIFTY1!.NFO', 'BANKNIFTY26DECFUT.NFO', 'FINNIFTY1!.NFO', 'MIDCPNIFTY1!.NFO', 'NIFTYNXT501!.NFO']) assert.equal(nseCompany(s), 'index', s);
  for (const s of ['AAPL', 'GC=F', 'GOLDM1!.MCX', '^NSEI', 'BTC-USD', 'RELIANCE.BO']) assert.equal(nseCompany(s), null, s);
});
