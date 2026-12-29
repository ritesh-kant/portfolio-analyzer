import http from 'node:http';
import { DeltaTickStore } from '../lib/tv/delta-ticks.ts';
import { s3FromEnv } from './archive.ts';
import { checkCrypto, recordGamma } from './crypto-alerts.ts';
import { PushStore, pushNotifier } from './push.ts';
import { ArStore, closeMongo } from './store.ts';

/**
 * The AWS Lambda around crypto-alerts.ts (infrastructure/crypto-alerts.yml). It runs from the trader's own image, whose
 * plain Node has no Lambda runtime in it, so the loop is here: ask for the next call, do it, answer. An event of
 * { "dry": true } checks everything and alerts nobody (the deploy's test).
 *
 * MONGODB_URI is read from SSM by name (MONGODB_URI_PARAM), so the secret is not in the function's settings. No error
 * text is logged: a database error can carry the address.
 */
const log = (line: string) => console.log(line);

async function secrets() {
  const name = process.env.MONGODB_URI_PARAM;
  if (process.env.MONGODB_URI || !name) return;
  const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
  const { Parameter } = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  if (!Parameter?.Value) throw new Error('no database address');
  process.env.MONGODB_URI = Parameter.Value;
}

/** Kept between calls, with the ticks it has read: only the new minutes are fetched the next time. */
let ticks: DeltaTickStore | null = null;

async function handle(event: { dry?: unknown } | null) {
  await secrets();
  if (!ticks) {
    const s3 = await s3FromEnv();
    if (!s3?.list) throw new Error('no recordings');
    ticks = new DeltaTickStore(s3);
  }
  const from = Date.now(), files = ticks;
  try {
    const [store, push] = await Promise.all([ArStore.open(), PushStore.open()]);
    const now = Math.floor(from / 1000), dry = event?.dry === true;
    const gammaOf = (symbol: string, day: string) => store.deltaGammaOf(symbol, day);
    // before the replays, which read it
    const gamma = await recordGamma({ gammaOf, save: (symbol, day, snaps) => store.saveDeltaGamma(symbol, day, snaps), log }, now, dry);
    const found = await checkCrypto(
      { presets: () => store.listPresets(), ticksOf: (day, key) => files.ticks(day, key), gammaOf, once: (id) => push.once(id), send: pushNotifier(push, log).send, log },
      now,
      dry,
    );
    log(`${found.closed} closed today, ${found.sent} new alerts, ${gamma} gamma snapshots, ${Date.now() - from} ms, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
    return found;
  } finally {
    // the function sleeps between calls, and an open connection would be dead when it wakes
    await closeMongo();
  }
}

/** Not fetch: waiting for the next call can take ten minutes, longer than its limit. */
const call = (method: string, path: string, body?: string) =>
  new Promise<{ id: string; text: string }>((resolve, reject) => {
    const req = http.request(`http://${process.env.AWS_LAMBDA_RUNTIME_API}/2018-06-01/runtime/${path}`, { method }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (p: Buffer) => parts.push(p));
      res.on('end', () => resolve({ id: String(res.headers['lambda-runtime-aws-request-id'] ?? ''), text: Buffer.concat(parts).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });

for (;;) {
  const { id, text } = await call('GET', 'invocation/next');
  try {
    await call('POST', `invocation/${id}/response`, JSON.stringify(await handle(JSON.parse(text || 'null'))));
  } catch (e) {
    const { name, message } = e as Error;
    // only our own words, never a library's
    const ours = name === 'Error' && /^(could not check|no recordings|no database address)/.test(message) ? message : name;
    log(`failed: ${ours}`);
    await call('POST', `invocation/${id}/error`, JSON.stringify({ errorType: 'CheckFailed', errorMessage: ours }));
  }
}
