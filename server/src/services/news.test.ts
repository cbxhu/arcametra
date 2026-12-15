import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBiquoteNews } from './news.js';

test('parses wrapped items and drops bad rows', () => {
  const out = parseBiquoteNews({ items: [
    { title: 'A', link: 'https://x.test/a', pubDate: '2026-12-15T10:00:00Z' },
    { title: 'no url' },
  ] });
  assert.equal(out.length, 1);
  assert.equal(out[0].published_at, '2026-12-15T10:00:00.000Z');
});
