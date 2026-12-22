import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeRequest } from '../src/lib/cache.ts';

test('deduplicates concurrent requests with the same key', async () => {
  let calls = 0;
  let resolveRequest!: (value: string) => void;
  const request = () => {
    calls += 1;
    return new Promise<string>((resolve) => { resolveRequest = resolve; });
  };

  const first = dedupeRequest('same-key', request);
  const second = dedupeRequest('same-key', request);
  assert.equal(calls, 1);
  resolveRequest('shared');
  assert.deepEqual(await Promise.all([first, second]), ['shared', 'shared']);
});

test('does not share requests with different keys', async () => {
  let calls = 0;
  const request = () => Promise.resolve(String(++calls));
  const [first, second] = await Promise.all([
    dedupeRequest('key-a', request),
    dedupeRequest('key-b', request),
  ]);
  assert.equal(first, '1');
  assert.equal(second, '2');
});

test('clears failed in-flight requests so callers can retry', async () => {
  let calls = 0;
  const request = () => {
    calls += 1;
    return calls === 1 ? Promise.reject(new Error('temporary')) : Promise.resolve('recovered');
  };

  await assert.rejects(dedupeRequest('retry-key', request), /temporary/);
  assert.equal(await dedupeRequest('retry-key', request), 'recovered');
  assert.equal(calls, 2);
});
