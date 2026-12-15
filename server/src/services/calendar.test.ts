import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCalendarSnapshot,
  normalizeEvents,
  eventId,
  filterEvents,
  refreshCalendar,
  resetCalendarStateForTests,
  type CalendarEvent,
  type BiquoteCalendarEvent,
} from './calendar.js';

const NOW = new Date('2026-12-08T12:00:00Z');

// Sample biquote calendar response format
const RAW_BIQUOTE_FEED: BiquoteCalendarEvent[] = [
  {
    id: 'a:1',
    eventId: 'a:100',
    time: '2026-12-11T13:30:00Z',
    period: '2026-12-01T00:00:00Z',
    countryCode: 'US',
    currency: 'USD',
    name: 'Non-Farm Payrolls',
    importance: 'high',
    type: 'indicator',
    sector: 'jobs',
    unit: 'job',
    multiplier: 'thousands',
    digits: 0,
    actual: 152000,
    forecast: 145000,
    previous: 147000,
    revisedPrevious: 149000,
    revision: 1,
    timeMode: 'exact',
    sourceUrl: 'https://www.bls.gov/',
    source: 'biquote',
  },
  {
    id: 'a:2',
    eventId: 'a:101',
    time: '2026-12-10T13:30:00Z',
    period: '2026-11-01T00:00:00Z',
    countryCode: 'US',
    currency: 'USD',
    name: 'Consumer Price Index',
    importance: 'high',
    type: 'indicator',
    sector: 'inflation',
    unit: 'percent',
    multiplier: '',
    digits: 1,
    actual: 3.1,
    forecast: 3.0,
    previous: 3.2,
    revisedPrevious: null,
    revision: 0,
    timeMode: 'exact',
    sourceUrl: 'https://www.bls.gov/',
    source: 'biquote',
  },
  {
    id: 'a:3',
    eventId: 'a:102',
    time: '2026-12-11T13:30:00Z',
    period: '2026-12-01T00:00:00Z',
    countryCode: 'US',
    currency: 'USD',
    name: 'Unemployment Rate',
    importance: 'high',
    type: 'indicator',
    sector: 'jobs',
    unit: 'percent',
    multiplier: '',
    digits: 1,
    actual: 4.1,
    forecast: 4.0,
    previous: 4.2,
    revisedPrevious: null,
    revision: 0,
    timeMode: 'exact',
    sourceUrl: 'https://www.bls.gov/',
    source: 'biquote',
  },
  {
    id: 'b:1',
    eventId: 'b:200',
    time: '2026-12-07T07:00:00Z',
    period: '2026-10-01T00:00:00Z',
    countryCode: 'EU',
    currency: 'EUR',
    name: 'ECB Interest Rate Decision',
    importance: 'high',
    type: 'event',
    sector: 'monetary',
    unit: 'percent',
    multiplier: '',
    digits: 2,
    actual: 4.5,
    forecast: 4.5,
    previous: 4.5,
    revisedPrevious: null,
    revision: 0,
    timeMode: 'exact',
    sourceUrl: 'https://www.ecb.europa.eu/',
    source: 'biquote',
  },
  {
    id: 'b:2',
    eventId: 'b:201',
    time: '2026-12-09T09:30:00Z',
    period: '2026-11-01T00:00:00Z',
    countryCode: 'GB',
    currency: 'GBP',
    name: 'UK GDP',
    importance: 'medium',
    type: 'indicator',
    sector: 'growth',
    unit: 'percent',
    multiplier: '',
    digits: 1,
    actual: null,
    forecast: 0.2,
    previous: 0.1,
    revisedPrevious: null,
    revision: 0,
    timeMode: 'exact',
    sourceUrl: 'https://www.ons.gov.uk/',
    source: 'biquote',
  },
  {
    id: 'b:3',
    eventId: 'b:202',
    time: '2026-12-08T08:50:00Z',
    period: '2026-11-01T00:00:00Z',
    countryCode: 'JP',
    currency: 'JPY',
    name: 'BoJ Policy Rate',
    importance: 'high',
    type: 'event',
    sector: 'monetary',
    unit: 'percent',
    multiplier: '',
    digits: 2,
    actual: null,
    forecast: -0.1,
    previous: -0.1,
    revisedPrevious: null,
    revision: 0,
    timeMode: 'exact',
    sourceUrl: 'https://www.boj.or.jp/',
    source: 'biquote',
  },
];

test.beforeEach(() => {
  resetCalendarStateForTests();
});

test('normalizeEvents: valid biquote rows are parsed with correct fields', () => {
  const events = normalizeEvents(RAW_BIQUOTE_FEED, NOW);

  const nfp = events.find((e) => e.title === 'Non-Farm Payrolls');
  assert.ok(nfp, 'NFP should exist');
  assert.equal(nfp.id, eventId('Non-Farm Payrolls', 'USD', nfp.timestamp));
  assert.equal(nfp.currency, 'USD');
  assert.equal(nfp.country, 'United States');
  assert.equal(nfp.impact, 'high');
  assert.equal(nfp.previous, '147000');
  assert.equal(nfp.forecast, '145000');
  assert.equal(nfp.actual, '152000');
  assert.equal(nfp.source, 'biquote');
  assert.ok(nfp.timestamp.endsWith('Z'), 'timestamp should be UTC ISO');
});

test('normalizeEvents: different importance levels map correctly', () => {
  const events = normalizeEvents(RAW_BIQUOTE_FEED, NOW);

  const ecb = events.find((e) => e.title === 'ECB Interest Rate Decision');
  assert.ok(ecb, 'ECB should exist');
  assert.equal(ecb.impact, 'high');

  const gdp = events.find((e) => e.title === 'UK GDP');
  assert.ok(gdp, 'UK GDP should exist');
  assert.equal(gdp.impact, 'medium');

  const boj = events.find((e) => e.title === 'BoJ Policy Rate');
  assert.ok(boj, 'BoJ should exist');
  assert.equal(boj.impact, 'high');
});

test('normalizeEvents: null actual/forecast/previous become null strings', () => {
  const events = normalizeEvents(RAW_BIQUOTE_FEED, NOW);

  const gdp = events.find((e) => e.title === 'UK GDP');
  assert.ok(gdp, 'UK GDP should exist');
  assert.equal(gdp.actual, null, 'future event should have null actual');
  assert.equal(gdp.forecast, '0.2');
  assert.equal(gdp.previous, '0.1');
});

test('normalizeEvents: currency codes are uppercased and mapped to countries', () => {
  const mixedFeed: BiquoteCalendarEvent[] = [
    {
      id: 't:1',
      eventId: 't:1',
      time: '2026-12-09T10:00:00Z',
      period: '2026-11-01T00:00:00Z',
      countryCode: 'TR',
      currency: 'try',
      name: 'Turkey Rate Decision',
      importance: 'high',
      type: 'event',
      sector: 'monetary',
      unit: 'percent',
      multiplier: '',
      digits: 2,
      actual: null,
      forecast: 50.0,
      previous: 50.0,
      revisedPrevious: null,
      revision: 0,
      timeMode: 'exact',
      sourceUrl: '',
      source: 'biquote',
    },
  ];
  const events = normalizeEvents(mixedFeed, NOW);
  assert.equal(events[0].currency, 'TRY');
  assert.equal(events[0].country, 'Türkiye');
});

test('normalizeEvents: events are sorted by timestamp ascending', () => {
  const events = normalizeEvents(RAW_BIQUOTE_FEED, NOW);
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(
      new Date(events[i - 1].timestamp).getTime() <= new Date(events[i].timestamp).getTime(),
      'events should be sorted by timestamp',
    );
  }
});

test('normalizeEvents: duplicate events are deduped by id', () => {
  const duplicateFeed: BiquoteCalendarEvent[] = [
    RAW_BIQUOTE_FEED[0],
    { ...RAW_BIQUOTE_FEED[0], id: 'different-id' }, // same content, different id
  ];
  const events = normalizeEvents(duplicateFeed, NOW);
  const nfpCount = events.filter((e) => e.title === 'Non-Farm Payrolls').length;
  assert.equal(nfpCount, 1, 'duplicates with same title+currency+timestamp should be deduped');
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
    source: 'biquote',
  }));
  const filtered = filterEvents(many, {});
  assert.equal(filtered.length, 200, 'should cap at 200 events');
});

test('filterEvents: impact filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'H', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'high', previous: null, forecast: null, actual: null, source: 'b' },
    { id: 'b', title: 'L', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'b' },
  ];
  assert.equal(filterEvents(events, { impact: 'high' }).length, 1);
  assert.equal(filterEvents(events, { impact: 'low' }).length, 1);
  assert.equal(filterEvents(events, { impact: 'medium' }).length, 0);
});

test('filterEvents: currency filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'USD event', currency: 'USD', country: 'US', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'b' },
    { id: 'b', title: 'EUR event', currency: 'EUR', country: 'EU', timestamp: NOW.toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'b' },
  ];
  assert.equal(filterEvents(events, { currency: 'USD' }).length, 1);
  assert.equal(filterEvents(events, { currency: 'EUR' }).length, 1);
  assert.equal(filterEvents(events, { currency: 'GBP' }).length, 0);
});

test('filterEvents: date range filter works', () => {
  const events: CalendarEvent[] = [
    { id: 'a', title: 'Before', currency: 'USD', country: 'US', timestamp: new Date('2026-12-01T00:00:00Z').toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'b' },
    { id: 'b', title: 'After', currency: 'USD', country: 'US', timestamp: new Date('2026-12-10T00:00:00Z').toISOString(), impact: 'low', previous: null, forecast: null, actual: null, source: 'b' },
  ];
  const filtered = filterEvents(events, { from: '2026-12-05T00:00:00Z', to: '2026-12-08T00:00:00Z' });
  assert.equal(filtered.length, 0, 'no events in range');
});

test('getCalendarSnapshot: returns shape even before any refresh', () => {
  const snap = getCalendarSnapshot();
  assert.ok(Array.isArray(snap.events));
  assert.equal(typeof snap.count, 'number');
  assert.ok(snap.lastRefreshedAt === null || typeof snap.lastRefreshedAt === 'string');
  assert.ok(typeof snap.stale === 'boolean');
});

// --- fetch-throttle / backoff tests ---

/** Tracks how many times the mocked fetch was called (shared between mock and test). */
interface FetchCounter {
  count: number;
}

function mockFetchBiquoteCalendar(
  status: number,
  body: string,
  counter: FetchCounter,
): typeof globalThis.fetch {
  const origFetch = globalThis.fetch.bind(globalThis);
  const mock = async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    counter.count += 1;
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  };
  globalThis.fetch = mock as typeof globalThis.fetch;
  return origFetch;
}

test('refreshCalendar: fetches feed at most once per 60 minutes (TTL respected)', async () => {
  const counter: FetchCounter = { count: 0 };
  const origFetch = mockFetchBiquoteCalendar(200, JSON.stringify(RAW_BIQUOTE_FEED), counter);
  try {
    const first = await refreshCalendar(NOW);
    assert.equal(counter.count, 1, 'first call should fetch');
    assert.equal(first.fetched, true);

    // Second call 30 minutes later — still within 60-min TTL, should NOT refetch.
    const later = new Date(NOW.getTime() + 30 * 60 * 1000);
    const second = await refreshCalendar(later);
    assert.equal(counter.count, 1, 'second call within TTL should not refetch');
    assert.equal(second.fetched, false);

    // Third call 61 minutes later — outside TTL, should refetch.
    const muchLater = new Date(NOW.getTime() + 61 * 60 * 1000);
    const third = await refreshCalendar(muchLater);
    assert.equal(counter.count, 2, 'third call outside TTL should refetch');
    assert.equal(third.fetched, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('refreshCalendar: after HTTP 429, waits at least 10 minutes before retry', async () => {
  const counter: FetchCounter = { count: 0 };
  const origFetch = mockFetchBiquoteCalendar(429, 'Too Many Requests', counter);
  try {
    const first = await refreshCalendar(NOW);
    assert.equal(counter.count, 1);
    assert.equal(first.fetched, false);
    assert.equal(first.snapshot.unavailable, true);

    // Immediate retry — backoff active, no new fetch.
    const second = await refreshCalendar(NOW);
    assert.equal(counter.count, 1, 'immediate retry should not fetch (backoff)');
    assert.equal(second.fetched, false);

    // Retry 9 minutes later — still within 10-min backoff, no fetch.
    const nineMinLater = new Date(NOW.getTime() + 9 * 60 * 1000);
    const third = await refreshCalendar(nineMinLater);
    assert.equal(counter.count, 1, '9-min retry should not fetch (backoff)');
    assert.equal(third.fetched, false);

    // Retry 10 minutes later — backoff elapsed, fetch is allowed (but 429s again).
    const tenMinLater = new Date(NOW.getTime() + 10 * 60 * 1000);
    const fourth = await refreshCalendar(tenMinLater);
    assert.equal(counter.count, 2, '10-min retry should attempt fetch (backoff elapsed)');
    assert.equal(fourth.fetched, false, '429 again: fetch attempted but not successful');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('refreshCalendar: on fetch failure keeps last good copy and marks stale', async () => {
  // First: successful fetch populates snapshot.
  const counter1: FetchCounter = { count: 0 };
  const orig1 = mockFetchBiquoteCalendar(200, JSON.stringify(RAW_BIQUOTE_FEED), counter1);
  try {
    const first = await refreshCalendar(NOW);
    assert.equal(first.fetched, true);
    assert.equal(first.snapshot.stale, false);
    assert.equal(first.snapshot.events.length, 6);
  } finally {
    globalThis.fetch = orig1;
  }

  // Then: TTL expired (61 min later), fetch fails (500). Last good copy should be served, stale=true.
  const counter2: FetchCounter = { count: 0 };
  const orig2 = mockFetchBiquoteCalendar(500, 'Server Error', counter2);
  try {
    const second = await refreshCalendar(new Date(NOW.getTime() + 61 * 60 * 1000));
    assert.equal(counter2.count, 1, 'fetch was attempted after TTL expiry');
    assert.equal(second.fetched, false);
    assert.equal(second.snapshot.stale, true, 'should mark stale on failure');
    assert.equal(second.snapshot.events.length, 6, 'should keep last good events');
    assert.ok(second.snapshot.lastError, 'should record last error');
  } finally {
    globalThis.fetch = orig2;
  }
});