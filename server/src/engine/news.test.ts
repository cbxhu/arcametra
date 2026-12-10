import assert from 'node:assert/strict';
import test from 'node:test';
import { newsState, type NewsEventLike, type NewsState } from './news.js';

const NOW = new Date('2026-12-08T12:00:00Z');

function ev(title: string, currency: string, impact: 'high' | 'medium' | 'low' | 'holiday', offsetMinutes: number): NewsEventLike {
  return {
    title,
    currency,
    impact,
    timestamp: new Date(NOW.getTime() + offsetMinutes * 60 * 1000).toISOString(),
  };
}

function stateName(result: { state: NewsState }): NewsState {
  return result.state;
}

// ---------------------------------------------------------------------------
// none
// ---------------------------------------------------------------------------

test('newsState: none when no events at all', () => {
  const r = newsState(NOW, []);
  assert.equal(r.state, 'none');
  assert.equal(r.blocked, false);
  assert.equal(r.event, null);
});

test('newsState: none when no events match impact/currency filters', () => {
  const events: NewsEventLike[] = [
    ev('ECB Speaks', 'EUR', 'high', -60),
    ev('Small Event', 'USD', 'low', -30),
  ];
  const r = newsState(NOW, events); // defaults: high + USD only
  assert.equal(r.state, 'none');
  assert.equal(r.blocked, false);
});

test('newsState: none when nearest future event is beyond upcoming window', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', 45)]; // 45 min in future, > 30 min window
  const r = newsState(NOW, events);
  assert.equal(r.state, 'none');
  assert.equal(r.blocked, false);
});

// ---------------------------------------------------------------------------
// upcoming
// ---------------------------------------------------------------------------

test('newsState: upcoming when high-impact USD event is within 30 min', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', 20)]; // 20 min in future
  const r = newsState(NOW, events);
  assert.equal(r.state, 'upcoming');
  assert.equal(r.blocked, true);
  assert.equal(r.event?.title, 'CPI');
  assert.equal(r.event?.currency, 'USD');
  assert.equal(r.minutesUntil, 20);
});

test('newsState: upcoming boundary — exactly 30 min is still upcoming', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', 30)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'upcoming');
  assert.equal(r.minutesUntil, 30);
  assert.equal(r.blocked, true);
});

test('newsState: upcoming boundary — 31 min is NOT upcoming', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', 31)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'none');
  assert.equal(r.blocked, false);
});

test('newsState: upcoming ignores non-USD and non-high events', () => {
  const events: NewsEventLike[] = [
    ev('ECB Speaks', 'EUR', 'high', 10),   // wrong currency
    ev('Retail Sales', 'USD', 'medium', 10), // wrong impact (default: high only)
    ev('CPI', 'USD', 'high', 20),           // matches
  ];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'upcoming');
  assert.equal(r.event?.title, 'CPI');
  assert.equal(r.minutesUntil, 20);
});

test('newsState: upcoming with custom currencies includes EUR', () => {
  const events: NewsEventLike[] = [ev('ECB Speaks', 'EUR', 'high', 10)];
  const r = newsState(NOW, events, { currencies: new Set(['EUR']) });
  assert.equal(r.state, 'upcoming');
  assert.equal(r.event?.title, 'ECB Speaks');
});

// ---------------------------------------------------------------------------
// active
// ---------------------------------------------------------------------------

test('newsState: active within first 15 min after release', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', -10)]; // 10 min ago
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
  assert.equal(r.blocked, true);
  assert.equal(r.event?.title, 'CPI');
});

test('newsState: active boundary — exactly at release time (0 min since)', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', 0)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
  assert.equal(r.blocked, true);
});

test('newsState: active boundary — exactly 15 min after is still active', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', -15)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
  assert.equal(r.blocked, true);
});

test('newsState: active ignores older events when a newer one is active', () => {
  const events: NewsEventLike[] = [
    ev('Old Event', 'USD', 'high', -100),   // 100 min ago — cleared/settling
    ev('CPI', 'USD', 'high', -5),            // 5 min ago — active
  ];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
  assert.equal(r.event?.title, 'CPI');
});

// ---------------------------------------------------------------------------
// settling
// ---------------------------------------------------------------------------

test('newsState: settling between 15 and 30 min after release', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', -20)]; // 20 min ago
  const r = newsState(NOW, events);
  assert.equal(r.state, 'settling');
  assert.equal(r.blocked, true);
  assert.equal(r.event?.title, 'CPI');
});

test('newsState: settling boundary — exactly 15 min after is active, not settling', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', -15)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
});

test('newsState: settling boundary — exactly 30 min after is cleared, not settling', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', -30)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'cleared');
});

// ---------------------------------------------------------------------------
// cleared
// ---------------------------------------------------------------------------

test('newsState: cleared more than 30 min after release', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', -45)];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'cleared');
  assert.equal(r.blocked, false);
  assert.equal(r.event?.title, 'CPI');
});

// ---------------------------------------------------------------------------
// unknown
// ---------------------------------------------------------------------------

test('newsState: unknown with invalid date input', () => {
  const r = newsState('not-a-date' as any, [ev('CPI', 'USD', 'high', 20)]);
  assert.equal(r.state, 'unknown');
  assert.equal(r.blocked, false);
});

// ---------------------------------------------------------------------------
// multiple events
// ---------------------------------------------------------------------------

test('newsState: picks the nearest upcoming event when multiple are in the future', () => {
  const events: NewsEventLike[] = [
    ev('NFP', 'USD', 'high', 25),  // nearer
    ev('CPI', 'USD', 'high', 10),  // nearest
  ];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'upcoming');
  assert.equal(r.event?.title, 'CPI');
  assert.equal(r.minutesUntil, 10);
});

test('newsState: past event wins over distant future event', () => {
  const events: NewsEventLike[] = [
    ev('Old CPI', 'USD', 'high', -5),   // active
    ev('Future NFP', 'USD', 'high', 25), // upcoming but active is more immediate
  ];
  const r = newsState(NOW, events);
  assert.equal(r.state, 'active');
  assert.equal(r.event?.title, 'Old CPI');
});

// ---------------------------------------------------------------------------
// custom options
// ---------------------------------------------------------------------------

test('newsState: custom upcoming window of 60 min includes event at 45 min', () => {
  const events: NewsEventLike[] = [ev('NFP', 'USD', 'high', 45)];
  const r = newsState(NOW, events, { upcomingWindowMinutes: 60 });
  assert.equal(r.state, 'upcoming');
  assert.equal(r.minutesUntil, 45);
});

test('newsState: custom active window of 5 min excludes event at 10 min ago', () => {
  const events: NewsEventLike[] = [ev('CPI', 'USD', 'high', -10)];
  const r = newsState(NOW, events, { activeMinutes: 5 });
  assert.equal(r.state, 'settling'); // 10 min ago, outside 5-min active, within 5+15=20 settling
});
