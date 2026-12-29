// Run: node --experimental-strip-types --no-warnings --test lib/broker/upstox-instruments.test.mjs
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { gzippedRows } from './upstox-instruments.ts';

const all = () => true;
/** The gzip in pieces of `n` bytes. */
const pieces = (gz, n) => Readable.from(Array.from({ length: Math.ceil(gz.length / n) }, (_, i) => gz.subarray(i * n, (i + 1) * n)));
const ROWS = [
  { name: 'plain', lot: 1, nested: { a: [1, { b: ']' }] } },
  { name: 'brackets } ] { [ and "quotes" and a \\', lot: 2 },
  { name: 'ends with a backslash \\', x: '\\"}' },
  { name: '₹ हिन्दी 😀 }', lot: null },
];

test('reads the same rows as JSON.parse, however the file is cut', async () => {
  const many = Array.from({ length: 3000 }, (_, i) => ({ i, ...ROWS[i % ROWS.length] })); // many unzipped chunks
  for (const [rows, text] of [[ROWS, JSON.stringify(ROWS)], [ROWS, JSON.stringify(ROWS, null, 2)], [[], '[]'], [many, JSON.stringify(many)]])
    for (const n of [7, 100_000]) assert.deepEqual(await gzippedRows(pieces(gzipSync(text), n), all), rows);
});

test('keeps only the rows asked for', async () => {
  assert.deepEqual(await gzippedRows(pieces(gzipSync(JSON.stringify(ROWS)), 50), (r) => r.lot === 2), [ROWS[1]]);
});

test('a cut-short or broken file fails, never a partial list', async () => {
  const text = JSON.stringify(ROWS);
  const gz = gzipSync(text);
  await assert.rejects(gzippedRows(pieces(gz.subarray(0, gz.length - 20), 50), all));
  await assert.rejects(gzippedRows(pieces(gzipSync(text.slice(0, -1)), 50), all), /cut short/);
  await assert.rejects(gzippedRows(pieces(gzipSync(text.slice(0, -5)), 50), all), /cut short/);
  await assert.rejects(gzippedRows(Readable.from([Buffer.from('<html>not gzip')]), all));
});
