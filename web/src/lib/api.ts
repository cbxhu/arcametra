import { webEnv } from '../config/env';
import { ClientTtlCache, clientCacheKey } from './cache.js';

export type PlanTier = 'free' | 'pro' | 'max';

/**
 * Client-side caches keyed by request parameters.
 * - candles: 5 minutes (matches server TTL, avoids refetching same chart)
 * - me: 1 minute (user plan/quota doesn't change second to second)
 * - adminUsers: 1 minute (admin dashboard lists change infrequently)
 */
const candlesCache = new ClientTtlCache<CandlesResponse>(30 * 1000);
const meCache = new ClientTtlCache<MeResponse>(60 * 1000);
const adminUsersCache = new ClientTtlCache<AdminListResponse>(60 * 1000);
/** Short-lived cache for live prices (~30s TTL) so polling doesn't hammer the server. */
const livePriceCache = new ClientTtlCache<LivePriceEntry>(30 * 1000);

/**
 * Clears all client-side API caches (call on sign-out or major state change).
 */
export function clearClientApiCaches(): void {
  candlesCache.clear();
  meCache.clear();
  adminUsersCache.clear();
  livePriceCache.clear();
}

/**
 * Clears only the client-side admin users cache (call after plan or ban changes
 * so the dashboard immediately reflects the update instead of showing stale data).
 */
export function clearAdminUsersCache(): void {
  adminUsersCache.clear();
}

/**
 * Clears the client-side candle cache (call after /tick or when the user switches markets).
 */
export function clearClientCandlesCache(): void {
  candlesCache.clear();
}

/**
 * Clears the client-side live price cache (call on symbol switch).
 */
export function clearClientLivePriceCache(): void {
  livePriceCache.clear();
}

export interface MeResponse {
  profile: {
    id: string;
    email: string;
    telegramUserId: number | null;
    createdAt: string;
  };
  plan: {
    stored: PlanTier;
    effective: PlanTier;
    planExpiresAt: string | null;
    monthlyLimit: number | null;
    isSuperAdmin: boolean;
  };
  quota: {
    month: string;
    limit: number | null;
    used: number;
    remaining: number | null;
    unlimited: boolean;
  };
  liveSessionQuota: {
    windowMinutes: number;
    limit: number | null;
    used: number;
    remaining: number | null;
    unlimited: boolean;
  };
}

export interface CandleItem {
  symbol: string;
  timeframe: string;
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  delayed?: boolean;
}

export interface EngineLevel {
  type: string;
  price: number;
}

export interface EngineZone {
  type: 'fvg' | 'ob';
  top: number;
  bottom: number;
  direction: 'long' | 'short';
  mitigated: boolean;
  startTs: string;
}

export interface EngineLiquidity {
  price: number;
  swept: boolean;
}

export interface EngineStructure {
  type: 'BOS' | 'CHoCH';
  price: number;
  ts: string;
}

export interface EngineSetup {
  direction: 'long' | 'short';
  entry: number;
  stop: number;
  targets: number[];
  rr: number;
}

export interface EngineOutput {
  symbol: string;
  timeframe: string;
  trend: 'bullish' | 'bearish' | 'range';
  levels: EngineLevel[];
  zones: EngineZone[];
  liquidity: EngineLiquidity[];
  structure: EngineStructure[];
  setups: EngineSetup[];
}

export interface CandlesResponse {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  cached: boolean;
  delayed?: boolean;
  /** ISO timestamp of the newest candle (for freshness indicator). */
  lastCandleTime?: string | null;
  /** ISO timestamp when data was fetched from provider. */
  fetchedAt?: string | null;
}

export interface LivePriceEntry {
  symbol: string;
  price: number;
  ts: string;
  timeframe: string;
  source: string;
}

export interface MultiTfTimeframeOutput {
  symbol: string;
  timeframe: string;
  trend: 'bullish' | 'bearish' | 'range';
  htfTrend: 'bullish' | 'bearish' | 'range';
  levels: EngineLevel[];
  zones: EngineZone[];
  liquidity: EngineLiquidity[];
  structure: EngineStructure[];
  setups: EngineSetup[];
}

export interface EngineMarker {
  id: string;
  kind: string;
  timeframe: string;
  direction: 'long' | 'short' | 'neutral';
  priceRange: { top: number; bottom: number; mid: number };
  timeRange: { start: string; end: string | null };
  status: 'fresh' | 'tested' | 'mitigated' | 'invalidated';
  confirmedAt: string;
  reason: string;
  htfAligned?: boolean;
  htfTrend?: 'bullish' | 'bearish' | 'range';
  poolWeight?: number;
  poolStatus?: 'untouched' | 'swept' | 'taken';
  poolTouches?: number;
  poolSource?: string;
}

export interface MultiTfMeta {
  lastCandleTime: Record<string, string>;
  cpuTimeMs: number;
  lookbackUsed: number;
}

export interface MultiTfLiquidityPool {
  id: string;
  price: number;
  timeframe: string;
  source: string;
  weight: number;
  status: 'untouched' | 'swept' | 'taken';
  touches: number;
  formedAt: string;
  sweptAt?: string;
  takenAt?: string;
  reason: string;
}

export interface MultiTfContext {
  timeframe: string;
  bias: 'bullish' | 'bearish' | 'range' | 'limited';
  dealingRange: { high: number; low: number; equilibrium: number } | null;
  limitedData: boolean;
}

export interface MultiTfSetupFlow {
  symbol: string;
  timeframe: string;
  direction: 'long' | 'short';
  entry: number;
  stop: number;
  target: number;
  rr: number;
  confidence: number;
  htfAlignment: { '1d': boolean; '4h': boolean; '1h': boolean };
  sweptPool: MultiTfLiquidityPool | null;
  entryPOI: { type: 'ob' | 'fvg'; priceRange: { top: number; bottom: number }; startTs: string } | null;
}

export interface MultiTfLiquidity {
  pools: MultiTfLiquidityPool[];
  contexts: Record<string, MultiTfContext>;
  setupFlow: MultiTfSetupFlow | null;
}

export interface MultiTfResult {
  timeframes: Record<string, MultiTfTimeframeOutput>;
  markers: Record<string, EngineMarker[]>;
  meta: MultiTfMeta;
  liquidity: MultiTfLiquidity;
}

export interface AnalyzeSuccessResponse {
  analysis: {
    id: string;
    symbol: string;
    timeframe: string;
    result_json?: EngineOutput;
    explanation: string | null;
    created_at: string;
  };
  plan: PlanTier;
  quota: MeResponse['quota'];
  disclaimer: string;
  multiTf?: MultiTfResult;
  liveSessionQuota?: MeResponse['liveSessionQuota'];
}

export interface ScreenshotAnalysisResponse {
  analysis: {
    id: string;
    symbol: string;
    timeframe: string;
    result_json?: EngineOutput;
    explanation: string | null;
    created_at: string;
  };
  plan: PlanTier;
  quota: MeResponse['quota'];
  extractedLevels: {
    recentHigh: number | null;
    recentLow: number | null;
    currentPrice: number | null;
    trend: 'bullish' | 'bearish' | 'range';
  };
  source: string;
  disclaimer: string;
}

export interface ApiErrorPayload {
  error: string;
  message: string;
  plan?: PlanTier;
  quota?: MeResponse['quota'];
}

export class ApiError extends Error {
  status: number;
  payload: ApiErrorPayload;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message || payload.error || `Request failed (${status})`);
    this.status = status;
    this.payload = payload;
  }
}

export async function fetchMe(accessToken: string): Promise<MeResponse> {
  const key = clientCacheKey('me', accessToken);
  const cached = meCache.get(key);
  if (cached) return cached;

  const res = await fetch(`${webEnv.apiUrl}/api/me`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as MeResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  meCache.set(key, data);
  return data;
}

export async function fetchCandles(
  accessToken: string,
  symbol: string,
  timeframe: string,
  options?: { forceFresh?: boolean },
): Promise<CandlesResponse> {
  const key = clientCacheKey('candles', symbol, timeframe);
  if (!(options?.forceFresh)) {
    const cached = candlesCache.get(key);
    if (cached) return cached;
  }

  const params = new URLSearchParams({ symbol, timeframe });
  if (options?.forceFresh) params.set('force', '1');
  const res = await fetch(`${webEnv.apiUrl}/api/candles?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Cache-Control': 'no-cache',
    },
  });
  const data = (await res.json()) as CandlesResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  if (!(options?.forceFresh)) {
    candlesCache.set(key, data);
  }
  return data;
}

export type PaidPlanTier = 'pro' | 'max';
export type PaymentNetwork = 'bep20' | 'trc20' | 'erc20';
export type InvoiceStatus = 'pending' | 'paid' | 'expired' | 'review';

export interface CryptoInvoice {
  id: string;
  plan: PaidPlanTier;
  network: PaymentNetwork;
  amountUsdt: number;
  amountUsdtFormatted: string;
  wallet: string;
  status: InvoiceStatus;
  isExpired: boolean;
  expiresAt: string;
  txHash: string | null;
  createdAt: string;
}

export interface InvoiceResponse {
  invoice: CryptoInvoice;
  warning: string | null;
  disclaimer: string;
}

export interface InvoiceListResponse {
  invoices: CryptoInvoice[];
  disclaimer: string;
}

export async function runAnalysis(
  accessToken: string,
  symbol: string,
  timeframe: string,
): Promise<AnalyzeSuccessResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/analyze`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ symbol, timeframe }),
  });
  const data = (await res.json()) as AnalyzeSuccessResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function createInvoice(
  accessToken: string,
  plan: PaidPlanTier,
  network: PaymentNetwork,
): Promise<InvoiceResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/invoices`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ plan, network }),
  });
  const data = (await res.json()) as InvoiceResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function fetchInvoice(
  accessToken: string,
  invoiceId: string,
): Promise<InvoiceResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/invoices/${encodeURIComponent(invoiceId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as InvoiceResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function fetchInvoices(accessToken: string): Promise<InvoiceListResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/invoices`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as InvoiceListResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export interface AdminUser {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  is_super_admin: boolean;
  is_banned: boolean;
  banned_at: string | null;
  banned_reason: string | null;
  created_at: string;
  updated_at: string | null;
  monthly_usage: number;
  monthly_limit: number | null;
}

export interface AdminListResponse {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UpdatePlanBody {
  plan: PlanTier;
  plan_expires_at: string | null;
}

export interface BanUserBody {
  is_banned: boolean;
  reason?: string | null;
}

export async function fetchAdminUsers(
  accessToken: string,
  params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    plan?: string;
    banned?: string;
  },
): Promise<AdminListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set('page', String(params.page));
  if (params?.pageSize) searchParams.set('pageSize', String(params.pageSize));
  if (params?.search) searchParams.set('search', params.search);
  if (params?.plan) searchParams.set('plan', params.plan);
  if (params?.banned !== undefined) searchParams.set('banned', params.banned);

  const key = clientCacheKey(
    'admin:users',
    accessToken,
    searchParams.get('page') ?? 'null',
    searchParams.get('pageSize') ?? 'null',
    searchParams.get('search') ?? 'null',
    searchParams.get('plan') ?? 'null',
    searchParams.get('banned') ?? 'null',
  );
  const cached = adminUsersCache.get(key);
  if (cached) return cached;

  const res = await fetch(`${webEnv.apiUrl}/api/admin/users?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as AdminListResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  adminUsersCache.set(key, data);
  return data;
}

export async function fetchAdminUser(
  accessToken: string,
  userId: string,
): Promise<AdminUser> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as AdminUser & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function updateAdminUserPlan(
  accessToken: string,
  userId: string,
  body: UpdatePlanBody,
): Promise<AdminUser> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/plan`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as AdminUser & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function setAdminUserBan(
  accessToken: string,
  userId: string,
  body: BanUserBody,
): Promise<AdminUser> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/ban`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as AdminUser & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export interface SymbolHealthEntry {
  symbol: string;
  lastTickAt: string | null;
  newestCandleTime: string | null;
  newestCandleAgeMinutes: number | null;
  rowsFetched: number;
  rowsUpserted: number;
  upstreamStatus: string;
  lastError: string | null;
  twelveDataCreditsUsedToday: number | null;
}

export interface DataHealthResponse {
  ok: boolean;
  symbols: SymbolHealthEntry[];
  serverTime: string;
}

export async function fetchDataHealth(accessToken: string): Promise<DataHealthResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/data-health`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as DataHealthResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function uploadScreenshot(
  accessToken: string,
  imageBase64: string,
  mimeType: string,
): Promise<ScreenshotAnalysisResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/analyze-screenshot`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ image: imageBase64, mimeType }),
  });
  const data = (await res.json()) as ScreenshotAnalysisResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export interface NewsItem {
  id: string;
  source: string;
  title: string;
  url: string;
  summary: string | null;
  markets: string[];
  lean: 'bullish' | 'bearish' | 'neutral';
  importance: number;
  published_at: string;
  event_time: string | null;
  created_at: string;
}

export interface NewsListResponse {
  items: NewsItem[];
  total: number;
  cached: boolean;
}

export async function fetchNews(
  accessToken: string,
  params?: {
    markets?: string;
    lean?: 'bullish' | 'bearish' | 'neutral';
    importance?: number;
    limit?: number;
    offset?: number;
  },
): Promise<NewsListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.markets) searchParams.set('markets', params.markets);
  if (params?.lean) searchParams.set('lean', params.lean);
  if (params?.importance !== undefined) searchParams.set('importance', String(params.importance));
  if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
  if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));

  const res = await fetch(`${webEnv.apiUrl}/api/news?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as NewsListResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

/**
 * Fetch the latest live price for a single symbol.
 * Backed by a short client TTL cache (~30s) so rapid re-fetches don't hit the server.
 */
export async function fetchLivePrice(
  accessToken: string,
  symbol: string,
): Promise<LivePriceEntry> {
  const key = clientCacheKey('live-price', symbol);
  const cached = livePriceCache.get(key);
  if (cached) return cached;

  const res = await fetch(`${webEnv.apiUrl}/api/live-price/${encodeURIComponent(symbol)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Cache-Control': 'no-cache',
    },
  });
  const data = (await res.json()) as LivePriceEntry & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  livePriceCache.set(key, data);
  return data;
}

/**
 * Fetch all currently cached live prices (one request, no per-symbol calls).
 */
export async function fetchLivePrices(
  accessToken: string,
): Promise<{ prices: LivePriceEntry[]; count: number; timestamp: string }> {
  const res = await fetch(`${webEnv.apiUrl}/api/live-prices`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Cache-Control': 'no-cache',
    },
  });
  const data = (await res.json()) as { prices: LivePriceEntry[]; count: number; timestamp: string } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export interface TelegramChannelLink {
  ok: boolean;
  link: string;
  createdAt: string | null;
  expiresAt: string | null;
  source: 'stored' | 'created';
}

export interface LinkTelegramUserBody {
  telegramUserId: number;
}

export async function fetchChannelLink(
  accessToken: string,
): Promise<TelegramChannelLink> {
  const res = await fetch(`${webEnv.apiUrl}/api/telegram/channel-link`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as TelegramChannelLink & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function linkTelegramUser(
  accessToken: string,
  body: LinkTelegramUserBody,
): Promise<{ ok: boolean; telegramUserId: number }> {
  const res = await fetch(`${webEnv.apiUrl}/api/telegram/link-user`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean; telegramUserId: number } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

/**
 * Export all of the current user's profile data as JSON.
 */
export async function fetchExportMe(accessToken: string): Promise<{
  profile: { id: string; email: string; plan: string; created_at: string; is_super_admin: boolean } | null;
  analyses: Array<{ id: string; symbol: string; timeframe: string; explanation: string | null; created_at: string }>;
  usage: Array<{ month: string; count: number }>;
  invoices: Array<{ id: string; plan: string; network: string; amount_usdt: number; status: string; created_at: string }>;
  exportedAt: string;
}> {
  const res = await fetch(`${webEnv.apiUrl}/api/me/export`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data as never;
}

/**
 * Permanently delete the current user's profile and auth account.
 */
export async function fetchDeleteMe(accessToken: string): Promise<{ ok: boolean; message: string; deletedUserId: string }> {
  const res = await fetch(`${webEnv.apiUrl}/api/me`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data as never;
}

export interface CalendarEvent {
  id: string;
  title: string;
  currency: string;
  country: string;
  timestamp: string;
  impact: 'high' | 'medium' | 'low' | 'holiday';
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  source: string;
}

export interface CalendarResponse {
  events: CalendarEvent[];
  from: string;
  to: string;
  cacheAgeMinutes: number;
  cached: boolean;
}

export async function fetchCalendar(
  accessToken: string,
  params?: {
    from?: string;
    to?: string;
    impact?: string;
    currency?: string;
  },
): Promise<CalendarResponse> {
  const searchParams = new URLSearchParams();
  if (params?.from) searchParams.set('from', params.from);
  if (params?.to) searchParams.set('to', params.to);
  if (params?.impact) searchParams.set('impact', params.impact);
  if (params?.currency) searchParams.set('currency', params.currency);

  const res = await fetch(`${webEnv.apiUrl}/api/calendar?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as CalendarResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}
