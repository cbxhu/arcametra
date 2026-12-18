import test from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache } from './cache.js';

test('TtlCache deduplicates concurrent loads', async () => {
  const cache = new TtlCache<string, number>(1000);
  let calls = 0;
  let release!: (value: number) => void;
  const loader = () => {
    calls += 1;
    return new Promise<number>((resolve) => { release = resolve; });
  };

  const first = cache.getOrLoad('key', loader);
  const second = cache.getOrLoad('key', loader);
  assert.equal(calls, 1);
  release(42);
  assert.equal(await first, 42);
  assert.equal(await second, 42);
  assert.equal(cache.get('key'), 42);
});

test('TtlCache evicts least recently used entries at capacity', () => {
  const cache = new TtlCache<string, number>(1000, 2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1); // a becomes most recently used
  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.stats().evictions, 1);
});

test('TtlCache supports per-value TTL selection', async () => {
  const cache = new TtlCache<string, number>(1000);
  await cache.getOrLoad('empty', async () => 0, (value) => value === 0 ? 1 : 1000);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(cache.get('empty'), undefined);
});

test('clearing a cache prevents an in-flight loader from restoring stale data', async () => {
  const cache = new TtlCache<string, number>(1000);
  let release!: (value: number) => void;
  const pending = cache.getOrLoad('key', () => new Promise<number>((resolve) => { release = resolve; }));
  cache.clear();
  release(7);
  assert.equal(await pending, 7);
  assert.equal(cache.get('key'), undefined);
});
