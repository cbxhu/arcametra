import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCalendarSnapshot,
  normalizeEvents,
  eventId,
  filterEvents,
  FRED_MAPPINGS,
  type CalendarEvent,
} from './calendar.js';

const NOW = new Date('2026-12-08T12:00:00Z');

const RAW_FEED: Array<Record<string, unknown>> = [
  {
    title: 'Non-Farm Payrolls',
    country: 'USD',
    date: '2026-12-11T13:30:00-05:00',
    impact: 'High',
    forecast: '200K',
    previous: '180K',
  },
  {
    title: 'Consumer Price Index',
    country: 'USD',
    date: '2026-12-10T13:30:00-05:00',
    impact: 'High',
    forecast: '0.2%',
    previous: '0.3%',
  },
  {
    title: 'Unemployment Rate',
    country: 'USD',
    date: '2026-12-11T13:30:00-05:00',
    impact: 'High',
    forecast: '4.0%',
    previous: '4.1%',
  },
  {
    title: 'German Factory Orders m/m',
    country: 'EUR',
    date: '2026-12-07T02:00:00-05:00',
    impact: 'Low',
    forecast: '0.9%',
    previous: '4.4%',
  },
  {
    title: 'ECB President Speaks',
    country: 'EUR',
    date: '2026-12-07T08:30:00-05:00',
    impact: 'High',
    forecast: '',
    previous: '',
  },
  {
    title: '', // invalid: no title
    country: 'USD',
    date: '2026-12-07T08:30:00-05:00',
    impact: 'Low',
    forecast: '1.0%',
    previous: '0.9%',
  },
  {
    title: 'Invalid Date Event',
    country: 'USD',
    date: 'not-a-date',
    impact: 'Low',
    forecast: '1.0%',
    previous: '0.9%',
  },
  {
    title: 'Duplicate Event',
    country: 'USD',
    date: '2026-12-11T13:30:00-05:00',
    impact: 'Low',
    forecast: '1.0%',
    previous: '0.9%',
  },
];

test.beforeEach(() => {
  // No state to clear between tests for pure functions.
});

test('normalizeEvents: valid rows are parsed with correct fields', () => {
  const events = normalizeEvents(RAW_FEED, NOW);

  const nfp = events.find((e) => e.title === 'Non-Farm Payrolls');
  assert.ok(nfp, 'NFP should exist');
  assert.equal(nfp.id, eventId('Non-Farm Payrolls', 'USD', nfp.timestamp));
  assert.equal(nfp.currency, 'USD');
  assert.equal(nfp.country, 'United States');
  assert.equal(nfp.impact, 'high');
  assert.equal(nfp.previous, '180');
  assert.equal(nfp.forecast, '200');
  assert.equal(nfp.actual, null);
  assert.equal(nfp.source, 'ForexFactory');
  assert.ok(nfp.timestamp.endsWith('Z'), 'timestamp should be UTC ISO');
});

test('normalizeEvents: percent signs and B/M/K suffixes are stripped', () => {
  const events = normalizeEvents(RAW_FEED, NOW);
  const cpi = events.find((e) => e.title === 'Consumer Price Index');
  assert.ok(cpi, 'CPI should exist');
  assert.equal(cpi.forecast, '0.2');
  assert.equal(cpi.previous, '0.3');
});

test('normalizeEvents: empty forecast/previous become null', () => {
  const events = normalizeEvents(RAW_FEED, NOW);
  const ecb = events.find((e) => e.title === 'ECB President Speaks');
  assert.ok(ecb, 'ECB should exist');
  assert.equal(ecb.forecast, null);
  assert.equal(ecb.previous, null);
});

test('normalizeEvents: invalid rows are dropped', () => {
  const events = normalizeEvents(RAW_FEED, NOW);

  // Empty title dropped
  assert.equal(events.find((e) => e.title === ''), undefined);
  // Invalid date dropped
  assert.equal(events.find((e) => e.title === 'Invalid Date Event'), undefined);
  // Duplicate (same title+currency+timestamp) dropped
  const dupes = events.filter((e) => e.title === 'Duplicate Event');
  assert.equal(dupes.length, 1, 'duplicate should be deduped');
});

test('normalizeEvents: old events are kept (no 24h filter)', () => {
  const oldFeed: Array<Record<string, unknown>> = [
    {
      title: 'Old Event',
      country: 'USD',
      date: '2026-12-05T12:00:00-05:00', // 3 days before NOW
      impact: 'Low',
      forecast: '1.0%',
      previous: '0.9%',
    },
  ];
  const events = normalizeEvents(oldFeed, NOW);
  assert.equal(events.length, 1, 'old events should be kept (no 24h filter)');
});

test('normalizeEvents: events are sorted by timestamp ascending', () => {
  const events = normalizeEvents(RAW_FEED, NOW);
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(
      new Date(events[i - 1].timestamp).getTime() <= new Date(events[i].timestamp).getTime(),
      'events should be sorted by timestamp',
    );
  }
});

test('normalizeEvents: currency codes are uppercased', () => {
  const mixedFeed: Array<Record<string, unknown>> = [
    {
      title: 'Test Event',
      country: 'eur',
      date: '2026-12-09T10:00:00-05:00',
      impact: 'Low',
      forecast: '1.0%',
      previous: '0.9%',
    },
  ];
  const events = normalizeEvents(mixedFeed, NOW);
  assert.equal(events[0].currency, 'EUR');
  assert.equal(events[0].country, 'Eurozone');
});

test('eventId: same inputs produce same id, different inputs differ', () => {
  const a = eventId('NFP', 'USD', '2026-12-04T13:30:00.000Z');
  const b = eventId('NFP', 'USD', '2026-12-04T13:30:00.000Z');
  const c = eventId('NFP', 'EUR', '2026-12-04T13:30:00.000Z');
  assert.equal(a, b, 'same inputs should produce same id');
  assert.notEqual(a, c, 'different currency should produce different id');
  assert.match(a, /^evt_[0-9a-f]{8}$/, 'id should match evt_ + 8 hex chars');
});

test('filterEvents: caps at 200 events', () => {
  const many: CalendarEvent[] = Array.from({ length: 250 }, (_, i) => ({
    id: `evt_${i}`,
    title: `Event ${i}`,
    currency: 'USD',
    country: 'United States',
    timestamp: new Date(Date.now() + i * 60000).toISOString(),
    impact: 'low',
    previous: null,
    forecast: null,
    actual: null,
    source: 'ForexFactory',
  }));
  const filtered = filterEvents(many, {});
  assert.equal(filtered.length, 200, 'should cap at 200 events');
});

test('filterEvents: impact filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'H', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'high', previous: null, forecast: null, actual: null, source: 'F' },
    { id: 'b', title: 'L', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'F' },
  ];
  assert.equal(filterEvents(events, { impact: 'high' }).length, 1);
  assert.equal(filterEvents(events, { impact: 'low' }).length, 1);
  assert.equal(filterEvents(events, { impact: 'medium' }).length, 0);
});

test('filterEvents: currency filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'USD event', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'F' },
    { id: 'b', title: 'EUR event', currency: 'EUR', country: 'EU', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'F' },
  ];
  assert.equal(filterEvents(events, { currency: 'USD' }).length, 1);
  assert.equal(filterEvents(events, { currency: 'EUR' }).length, 1);
  assert.equal(filterEvents(events, { currency: 'GBP' }).length, 0);
});

test('filterEvents: date range filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'Before', currency: 'USD', country: 'US', timestamp: new Date('2026-12-01T00:00:00Z').toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'F' },
    { id: 'b', title: 'After', currency: 'USD', country: 'US', timestamp: new Date('2026-12-10T00:00:00Z').toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'F' },
  ];
  const filtered = filterEvents(events, { from: '2026-12-05T00:00:00Z', to: '2026-12-08T00:00:00Z' });
  assert.equal(filtered.length, 0, 'no events in range');
});

test('FRED_MAPPINGS: contains expected US series', () => {
  const titles = FRED_MAPPINGS.map((m) => m.title);
  assert.ok(titles.includes('Non-Farm Payrolls'));
  assert.ok(titles.includes('Unemployment Rate'));
  assert.ok(titles.includes('Consumer Price Index'));
  assert.ok(titles.includes('Core CPI'));
  assert.ok(titles.includes('Gross Domestic Product'));
  assert.ok(titles.includes('Retail Sales'));
  // All mappings should be USD-only relevant
  for (const m of FRED_MAPPINGS) {
    assert.ok(m.seriesId, `${m.title} should have a seriesId`);
    assert.ok(m.unit, `${m.title} should have a unit`);
  }
});

test('getCalendarSnapshot: returns shape even before any refresh', () => {
  const snap = getCalendarSnapshot();
  assert.ok(Array.isArray(snap.events));
  assert.equal(typeof snap.count, 'number');
  assert.ok(snap.lastRefreshedAt === null || typeof snap.lastRefreshedAt === 'string');
  assert.ok(typeof snap.stale === 'boolean');
});
