import { webEnv } from '../config/env.ts';
import { ClientTtlCache, clientCacheKey, dedupeRequest } from './cache.ts';

export type PlanTier = 'free' | 'pro' | 'max';

/**
 * Client-side caches keyed by request parameters.
 * - candles: 5 minutes (matches server TTL, avoids refetching same chart)
 * - me: 1 minute (user plan/quota doesn't change second to second)
 * - adminUsers: 1 minute (admin dashboard lists change infrequently)
 */
const candlesCache = new ClientTtlCache<CandlesResponse>(30 * 1000);
const adminUsersCache = new ClientTtlCache<AdminListResponse>(60 * 1000);
/** Short-lived cache for live prices (~30s TTL) so polling doesn't hammer the server. */
const livePriceCache = new ClientTtlCache<LivePriceEntry>(30 * 1000);

/**
 * Clears all client-side API caches (call on sign-out or major state change).
 */
export function clearClientApiCaches(): void {
  candlesCache.clear();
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
    quotaConfig: {
      period: 'day' | 'month' | null;
      limit: number | null;
    };
    isSuperAdmin: boolean;
    isAdmin: boolean;
    adminPermissions: string[];
  };
  quota: {
    period: string;
    periodType: 'day' | 'month';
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
  side?: 'high' | 'low';
  timeframe?: string;
  source?: 'equal' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'swing';
  classification?: 'internal' | 'external';
}

export interface EngineStructure {
  type: 'BOS' | 'CHoCH';
  price: number;
  ts: string;
  direction?: 'long' | 'short';
}

export interface EngineSetup {
  direction: 'long' | 'short';
  entry: number;
  entryZone?: { top: number; bottom: number };
  formedAt?: string;
  stop: number;
  targets: number[];
  rr: number;
  targetSource?: { timeframe: string; classification: 'internal' | 'external'; source?: string };
  confidence?: number;
  postNews?: boolean;
}

export type EntryModelId =
  | 'sweep_mss_fvg'
  | 'sweep_rejection_engulf'
  | 'fvg_mitigation'
  | 'deep_fvg_ob'
  | 'ob_retest'
  | 'breaker_retest'
  | 'unicorn'
  | 'turtle_soup'
  | 'silver_bullet'
  | 'ote_displacement';

export interface EntryModelCandidate {
  model: EntryModelId;
  label: string;
  direction: 'long' | 'short';
  status: 'confirmed' | 'developing';
  /** Heuristic ranking score; not a probability or historical win rate. */
  score: number;
  entryZone: { top: number; bottom: number } | null;
  invalidation: number | null;
  target: number | null;
  targetSource?: { timeframe: string; classification: 'internal' | 'external'; source?: string };
  reasons: string[];
}

export interface FibonacciLevel {
  ratio: number;
  price: number;
  label: string;
}

export interface FibonacciAnalysis {
  direction: 'long' | 'short';
  swingStart: { price: number; ts: string };
  swingEnd: { price: number; ts: string };
  levels: FibonacciLevel[];
  oteZone: { top: number; bottom: number };
  touchedRatios: number[];
  inOte: boolean;
}

export type CandlestickPattern =
  | 'hammer'
  | 'inverted_hammer'
  | 'shooting_star'
  | 'bullish_engulfing'
  | 'bearish_engulfing'
  | 'morning_star'
  | 'evening_star';

export interface IctDirectionalConfirmation {
  direction: 'long' | 'short';
  status: 'confirmed' | 'developing';
  score: number;
  liquiditySweep: boolean;
  structureShift: boolean;
  displacement: boolean;
  fibonacci: boolean;
  fvg: boolean;
  candlestickPatterns: CandlestickPattern[];
  chartPatternSupport: ChartPatternName[];
  reasons: string[];
}

export type ChartPatternName =
  | 'xabcd_harmonic' | 'cypher' | 'head_and_shoulders' | 'inverse_head_and_shoulders'
  | 'abcd' | 'ascending_triangle' | 'descending_triangle' | 'symmetrical_triangle'
  | 'three_drives' | 'elliott_impulse' | 'elliott_correction' | 'elliott_triangle';

export interface ChartPatternDetection {
  pattern: ChartPatternName;
  direction: 'long' | 'short';
  status: 'developing' | 'confirmed';
  score: number;
  startTs: string;
  endTs: string;
  completionZone: { top: number; bottom: number } | null;
  reasons: string[];
}

export interface ChartPatternOutput {
  patterns: ChartPatternDetection[];
  timeCycle: { periodBars: number; confidence: number; nextWindow: { startTs: string; endTs: string }; note: string } | null;
}

export interface IctConfluenceOutput {
  fibonacci: FibonacciAnalysis | null;
  candlestickPatterns: Array<{ pattern: CandlestickPattern; direction: 'long' | 'short'; ts: string }>;
  confirmations: IctDirectionalConfirmation[];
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
  entryModelCandidates?: EntryModelCandidate[];
  marketQuote?: {
    status: 'normal' | 'wide' | 'stale' | 'closed' | 'unavailable';
  };
  confluence?: IctConfluenceOutput;
  chartPatterns?: ChartPatternOutput;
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
  entryModelCandidates?: EntryModelCandidate[];
  marketQuote?: {
    status: 'normal' | 'wide' | 'stale' | 'closed' | 'unavailable';
  };
  confluence?: IctConfluenceOutput;
  chartPatterns?: ChartPatternOutput;
}

export interface ProjectedEntryCandidate {
  id: string;
  model: 'fvg' | 'order_block' | 'ote';
  label: string;
  /** Timeframe that formed the POI. */
  timeframe: string;
  /** Selected chart timeframe requiring its own execution confirmation. */
  executionTimeframe: string;
  role: 'context_poi';
  direction: 'long' | 'short';
  status: 'at_price' | 'pending';
  entryZone: { top: number; bottom: number };
  invalidation: number;
  target: number | null;
  distance: number;
  snapshotPrice: number;
  snapshotAt: string;
  snapshotSource: 'live_quote' | 'last_closed_candle';
  priority: 'major' | 'context';
  reasons: string[];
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

export interface MultiTfFractalConcept {
  id: string;
  kind: 'structure' | 'order_block' | 'fair_value_gap' | 'liquidity' | 'level' | 'breaker' | 'premium' | 'discount' | 'equilibrium' | 'session_level' | 'internal_trigger' | 'cisd' | 'mss' | 'swing' | 'equal_level' | 'pd_array';
  timeframe: string;
  priceHigh: number;
  priceLow: number;
  timestamp: string | null;
  direction: 'long' | 'short' | null;
  status: 'active' | 'mitigated' | 'swept' | 'taken' | 'unknown';
  label: string;
  parentTimeframe: string | null;
  scopeRangeTimeframe: string | null;
  scope: 'internal' | 'external' | 'overlapping' | 'unknown';
  alignment: 'aligned' | 'countertrend' | 'neutral';
  parentTrend: 'bullish' | 'bearish' | 'range' | null;
}

export interface MultiTfFractal {
  primaryTimeframe: string;
  contexts: Record<string, {
    timeframe: string;
    trend: 'bullish' | 'bearish' | 'range';
    dealingRange: { high: number; low: number; equilibrium: number } | null;
    scopeRange: { high: number; low: number; equilibrium: number } | null;
    rangeTimeframe: string | null;
    parentTimeframe: string | null;
    concepts: MultiTfFractalConcept[];
  }>;
  concepts: MultiTfFractalConcept[];
}

export interface MultiTfResult {
  timeframes: Record<string, MultiTfTimeframeOutput>;
  markers: Record<string, EngineMarker[]>;
  projectedEntries: ProjectedEntryCandidate[];
  meta: MultiTfMeta;
  liquidity: MultiTfLiquidity;
  fractal: MultiTfFractal;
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
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  };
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
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  };
  vision?: {
    symbol: string;
    timeframe: string | null;
    lastPrice: number | null;
    axisMin: number | null;
    axisMax: number | null;
    swingHighs: { price: number; confidence: 'low' | 'medium' | 'high' }[];
    swingLows: { price: number; confidence: 'low' | 'medium' | 'high' }[];
    trend: 'up' | 'down' | 'range';
  };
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

export function fetchMe(accessToken: string): Promise<MeResponse> {
  // Keep the response fresh (quota changes after analysis), but coalesce
  // simultaneous account loads from React effects/routes into one request.
  return dedupeRequest(clientCacheKey('me-in-flight', accessToken), async () => {
    const res = await fetch(`${webEnv.apiUrl}/api/me`, {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Cache-Control': 'no-cache',
      },
    });
    const data = (await res.json()) as MeResponse & ApiErrorPayload;
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  });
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

  const request = async (): Promise<CandlesResponse> => {
    const params = new URLSearchParams({ symbol, timeframe });
    if (options?.forceFresh) params.set('force', '1');
    const res = await fetch(`${webEnv.apiUrl}/api/candles?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Cache-Control': 'no-cache',
      },
    });
    const data = (await res.json()) as CandlesResponse & ApiErrorPayload;
    if (!res.ok) throw new ApiError(res.status, data);
    if (!(options?.forceFresh)) candlesCache.set(key, data);
    return data;
  };

  // Forced refreshes are deliberately never coalesced or served from cache.
  return options?.forceFresh ? request() : dedupeRequest(key, request);
}

export interface LiveSetupRefreshResponse {
  symbol: string;
  timeframe: string;
  scannedAt: string;
  sourceCandleAt: string | null;
  marketQuote?: {
    bid: number;
    ask: number;
    mid: number;
    spread: number;
    timestamp: string;
    ageMs: number;
    status: 'normal' | 'wide' | 'stale' | 'closed' | 'unavailable';
  };
  setups: EngineSetup[];
  entryModelCandidates: EntryModelCandidate[];
  signalCreated?: number;
  confluence?: IctConfluenceOutput;
  chartPatterns?: ChartPatternOutput;
  rejectedSetups: number;
  rejectedCandidates: number;
  setupLifecycle: Array<{
    setupIndex: number;
    direction: 'long' | 'short';
    status: 'pending' | 'poi_touched' | 'invalidated' | 'stop_hit' | 'target_hit' | 'expired' | 'ambiguous' | 'unavailable';
    terminal: boolean;
  }>;
}

export async function refreshLiveSetups(
  accessToken: string,
  analysisId: string,
  symbol: string,
  timeframe: string,
): Promise<LiveSetupRefreshResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/analyze/refresh`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    },
    body: JSON.stringify({ analysisId, symbol, timeframe }),
  });
  const data = (await res.json()) as LiveSetupRefreshResponse & ApiErrorPayload;
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export async function runAnalysis(
  accessToken: string,
  symbol: string,
  timeframe: string,
  analysisMode: 'standard' | 'deep' = 'standard',
): Promise<AnalyzeSuccessResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/analyze`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ symbol, timeframe, ...(analysisMode === 'deep' ? { analysisMode: 'deep' } : {}) }),
  });
  const data = (await res.json()) as AnalyzeSuccessResponse & ApiErrorPayload;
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
  trial_ends_at: string | null;
  signup_ip: string | null;
}

export interface AdminUserDetail extends AdminUser {
  admin_note: string | null;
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
  reason: string;
}

export interface BanUserBody {
  is_banned: boolean;
  reason?: string | null;
}

export interface ExtendPlanBody {
  days: number;
  reason: string;
}

export interface ResetQuotaBody {
  reason: string;
}

export interface RevokeSessionsBody {
  reason: string;
}

export interface SetNoteBody {
  note: string;
}

function transformAdminUser(data: Record<string, unknown>): AdminUser {
  const camel = toCamelCase(data);
  return {
    id: (camel.id as string) ?? '',
    email: (camel.email as string) ?? '',
    plan: ((camel.plan as string) ?? 'free') as PlanTier,
    plan_expires_at: (camel.planExpiresAt as string | null) ?? null,
    is_super_admin: (camel.isSuperAdmin as boolean) ?? false,
    is_banned: (camel.isBanned as boolean) ?? false,
    banned_at: (camel.bannedAt as string | null) ?? null,
    banned_reason: (camel.bannedReason as string | null) ?? null,
    created_at: (camel.createdAt as string) ?? '',
    updated_at: (camel.updatedAt as string | null) ?? null,
    monthly_usage: (camel.monthlyUsage as number) ?? 0,
    monthly_limit: (camel.monthlyLimit as number | null) ?? null,
    trial_ends_at: (camel.trialEndsAt as string | null) ?? null,
    signup_ip: (camel.signupIp as string | null) ?? null,
  };
}

export async function fetchAdminUsers(
  accessToken: string,
  params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    plan?: string;
    banned?: string;
    trial?: string;
  },
  forceRefresh = false,
): Promise<AdminListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set('page', String(params.page));
  if (params?.pageSize) searchParams.set('pageSize', String(params.pageSize));
  if (params?.search) searchParams.set('search', params.search);
  if (params?.plan) searchParams.set('plan', params.plan);
  if (params?.banned !== undefined) searchParams.set('banned', params.banned);
  if (params?.trial) searchParams.set('trial', params.trial);

  const key = clientCacheKey(
    'admin:users',
    accessToken,
    searchParams.get('page') ?? 'null',
    searchParams.get('pageSize') ?? 'null',
    searchParams.get('search') ?? 'null',
    searchParams.get('plan') ?? 'null',
    searchParams.get('banned') ?? 'null',
    searchParams.get('trial') ?? 'null',
  );
  if (!forceRefresh) {
    const cached = adminUsersCache.get(key);
    if (cached) return cached;
  }

  const res = await fetch(`${webEnv.apiUrl}/api/admin/users?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as { items: Record<string, unknown>[]; total: number; page: number; pageSize: number } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  const result: AdminListResponse = {
    users: (data.items || []).map(transformAdminUser),
    total: (data.total as number) ?? 0,
    page: (data.page as number) ?? 1,
    pageSize: (data.pageSize as number) ?? 20,
  };
  adminUsersCache.set(key, result);
  return result;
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
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUser(data);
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
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUser(data);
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
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUser(data);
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
  providerCreditsUsedToday: number | null;
}

export interface DataHealthResponse {
  ok: boolean;
  symbols: SymbolHealthEntry[];
  cache?: {
    storedCandles: {
      size: number;
      inFlight: number;
      hits: number;
      misses: number;
      loads: number;
      evictions: number;
    };
  };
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
  count: number;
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
  total: number;
  count: number;
  cacheAgeMs: number | null;
  lastRefreshedAt: string | null;
  stale: boolean;
  unavailable: boolean;
  lastError: string | null;
  source: string;
  disclaimer: string;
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

// Transform snake_case server responses to camelCase
function toCamelCase<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    result[camelKey] = value;
  }
  return result;
}

export interface AdminOverview {
  usersByPlan: { free: number; pro: number; max: number };
  signups24h: number;
  signups7d: number;
  activeTrials: number;
  trialsEndingIn7Days: number;
  analysesThisMonth: number;
  lastTickTime: string | null;
}

export interface AuditLogEntry {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string;
  created_at: string;
}

export interface AuditLogResponse {
  items: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
}

function transformAdminOverview(data: Record<string, unknown>): AdminOverview {
  const camel = toCamelCase(data);
  return {
    usersByPlan: {
      free: (camel.usersByPlan as { free: number; pro: number; max: number } | undefined)?.free ?? 0,
      pro: (camel.usersByPlan as { free: number; pro: number; max: number } | undefined)?.pro ?? 0,
      max: (camel.usersByPlan as { free: number; pro: number; max: number } | undefined)?.max ?? 0,
    },
    signups24h: (camel.signups24h as number) ?? 0,
    signups7d: (camel.signups7d as number) ?? 0,
    activeTrials: (camel.activeTrials as number) ?? 0,
    trialsEndingIn7Days: (camel.trialsEndingIn7Days as number) ?? 0,
    analysesThisMonth: (camel.analysesThisMonth as number) ?? 0,
    lastTickTime: (camel.lastTickTime as string | null) ?? null,
  };
}

export async function fetchAdminOverview(
  accessToken: string,
): Promise<AdminOverview> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/overview`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminOverview(data);
}

export interface AdminRow {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  is_banned: boolean;
  is_super_admin: boolean;
  monthly_usage: number;
  monthly_limit: number | null;
  created_at: string;
  permissions?: string[];
  created_by?: string;
}

function transformAdminRow(data: Record<string, unknown>): AdminRow {
  const camel = toCamelCase(data);
  return {
    id: (camel.userId as string) ?? '',
    email: (camel.email as string) ?? '',
    plan: 'free' as PlanTier,
    plan_expires_at: (camel.planExpiresAt as string | null) ?? null,
    is_banned: (camel.isBanned as boolean) ?? false,
    is_super_admin: (camel.role as string) === 'super_admin',
    monthly_usage: 0,
    monthly_limit: null,
    created_at: (camel.createdAt as string) ?? '',
    permissions: camel.permissions ? (camel.permissions as string[]) : undefined,
    created_by: (camel.createdBy as string | undefined),
  };
}

export async function fetchAdminAdmins(
  accessToken: string,
): Promise<AdminRow[]> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/admins`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as { items: Record<string, unknown>[]; total: number; page: number; pageSize: number } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return (data.items || []).map(transformAdminRow);
}

export interface UpsertAdminBody {
  email: string;
  role: 'super_admin' | 'admin';
  permissions: string[];
  reason: string;
}

export async function upsertAdmin(
  accessToken: string,
  body: UpsertAdminBody,
): Promise<AdminRow> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/admins`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminRow(data);
}

export async function removeAdmin(
  accessToken: string,
  adminId: string,
  reason: string,
): Promise<{ ok: boolean }> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/admins/${encodeURIComponent(adminId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ reason }),
  });
  const data = (await res.json()) as { ok: boolean } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return { ok: data.ok ?? true };
}

export async function fetchServerConfig(
  accessToken: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/config`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

function transformAdminUserDetail(data: Record<string, unknown>): AdminUserDetail {
  const camel = toCamelCase(data);
  return {
    id: (camel.id as string) ?? '',
    email: (camel.email as string) ?? '',
    plan: ((camel.plan as string) ?? 'free') as PlanTier,
    plan_expires_at: (camel.planExpiresAt as string | null) ?? null,
    is_super_admin: (camel.isSuperAdmin as boolean) ?? false,
    is_banned: (camel.isBanned as boolean) ?? false,
    banned_at: (camel.bannedAt as string | null) ?? null,
    banned_reason: (camel.bannedReason as string | null) ?? null,
    created_at: (camel.createdAt as string) ?? '',
    updated_at: (camel.updatedAt as string | null) ?? null,
    monthly_usage: (camel.monthlyUsage as number) ?? 0,
    monthly_limit: (camel.monthlyLimit as number | null) ?? null,
    trial_ends_at: (camel.trialEndsAt as string | null) ?? null,
    signup_ip: (camel.signupIp as string | null) ?? null,
    admin_note: (camel.adminNotes as string | null) ?? null,
  };
}

export async function fetchAdminUserDetail(
  accessToken: string,
  userId: string,
): Promise<AdminUserDetail> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUserDetail(data);
}

export async function extendAdminUserPlan(
  accessToken: string,
  userId: string,
  body: { days: number; reason: string },
): Promise<AdminUserDetail> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/plan/extend`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUserDetail(data);
}

export async function resetAdminUserQuota(
  accessToken: string,
  userId: string,
  body: { reason: string },
): Promise<AdminUserDetail> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/quota/reset`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUserDetail(data);
}

export async function revokeAdminUserSessions(
  accessToken: string,
  userId: string,
  body: { reason: string },
): Promise<{ ok: boolean }> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/sessions/revoke`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return { ok: data.ok ?? true };
}

export async function setAdminUserNote(
  accessToken: string,
  userId: string,
  body: { note: string },
): Promise<AdminUserDetail> {
  const res = await fetch(`${webEnv.apiUrl}/api/admin/users/${encodeURIComponent(userId)}/note`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return transformAdminUserDetail(data);
}

function transformAuditLogEntry(data: Record<string, unknown>): AuditLogEntry {
  const camel = toCamelCase(data);
  const details = (camel.details as Record<string, unknown> | null) ?? {};
  const target = (camel.target as string | null) ?? '';
  return {
    id: (camel.id as string) ?? '',
    admin_id: (camel.adminId as string) ?? '',
    admin_email: (camel.adminEmail as string) ?? '',
    action: (camel.action as string) ?? '',
    target_type: target ? 'user' : '',
    target_id: target,
    details,
    before: (details.before as Record<string, unknown> | null) ?? null,
    after: (details.after as Record<string, unknown> | null) ?? null,
    reason: ((camel.reason as string | null) ?? (details.reason as string | null) ?? '') as string,
    created_at: (camel.createdAt as string) ?? '',
  };
}

export async function fetchAuditLog(
  accessToken: string,
  params?: {
    page?: number;
    pageSize?: number;
    adminId?: string;
    action?: string;
    from?: string;
    to?: string;
  },
): Promise<AuditLogResponse> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set('page', String(params.page));
  if (params?.pageSize) searchParams.set('pageSize', String(params.pageSize));
  if (params?.adminId) searchParams.set('admin_id', params.adminId);
  if (params?.action) searchParams.set('action', params.action);
  if (params?.from) searchParams.set('from', params.from);
  if (params?.to) searchParams.set('to', params.to);

  const res = await fetch(`${webEnv.apiUrl}/api/admin/audit-log?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as { entries: Record<string, unknown>[]; total: number; page: number; pageSize: number } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return {
    items: (data.entries || []).map(transformAuditLogEntry),
    total: (data.total as number) ?? 0,
    page: (data.page as number) ?? 1,
    pageSize: (data.pageSize as number) ?? 20,
  };
}

export async function exportAuditLog(
  accessToken: string,
  params?: {
    page?: number;
    pageSize?: number;
    adminId?: string;
    action?: string;
    from?: string;
    to?: string;
  },
): Promise<string> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set('page', String(params.page));
  if (params?.pageSize) searchParams.set('pageSize', String(params.pageSize));
  if (params?.adminId) searchParams.set('admin_id', params.adminId);
  if (params?.action) searchParams.set('action', params.action);
  if (params?.from) searchParams.set('from', params.from);
  if (params?.to) searchParams.set('to', params.to);
  searchParams.set('format', 'csv');

  const res = await fetch(`${webEnv.apiUrl}/api/admin/audit-log?${searchParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    const data = (await res.json()) as ApiErrorPayload;
    throw new ApiError(res.status, data);
  }
  return res.text();
}

export interface UserAuditLogEntry {
  id: string;
  user_id: string | null;
  user_email: string;
  event_type: string;
  plan: string | null;
  amount_minor: number | null;
  currency: string | null;
  payment_id: string | null;
  subscription_id: string | null;
  status: string | null;
  ip_address: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export async function fetchUserAuditLog(
  accessToken: string,
  params?: { page?: number; pageSize?: number },
): Promise<{ entries: UserAuditLogEntry[]; total: number; page: number; pageSize: number }> {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));
  const res = await fetch(`${webEnv.apiUrl}/api/admin/user-audit-log?${query.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
  });
  const data = await res.json() as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) throw new ApiError(res.status, data);
  return {
    entries: ((data.entries as Record<string, unknown>[]) ?? []).map((row) => {
      const camel = toCamelCase(row);
      return {
        id: (camel.id as string) ?? '',
        user_id: (camel.userId as string | null) ?? null,
        user_email: (camel.userEmail as string) ?? '',
        event_type: (camel.eventType as string) ?? '',
        plan: (camel.plan as string | null) ?? null,
        amount_minor: camel.amountMinor == null ? null : Number(camel.amountMinor),
        currency: (camel.currency as string | null) ?? null,
        payment_id: (camel.paymentId as string | null) ?? null,
        subscription_id: (camel.subscriptionId as string | null) ?? null,
        status: (camel.status as string | null) ?? null,
        ip_address: (camel.ipAddress as string | null) ?? null,
        metadata: (camel.metadata as Record<string, unknown>) ?? {},
        created_at: (camel.createdAt as string) ?? '',
      };
    }),
    total: Number(data.total ?? 0),
    page: Number(data.page ?? 1),
    pageSize: Number(data.pageSize ?? 20),
  };
}

export interface ChatRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  chartSummary?: string;
}

export interface ChatResponse {
  reply: string;
  model: string;
  engine: string;
  disclaimer: string;
  code?: string;
}

/**
 * Send a chat message to the cloud LLM endpoint on Render.
 * Uses the full apiUrl (not a relative path) so the request reaches Render
 * instead of Vercel, and includes the user's Bearer auth token.
 */
export async function sendChat(
  accessToken: string,
  body: ChatRequest,
): Promise<ChatResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown> & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return {
    reply: (data.reply as string) ?? '',
    model: (data.model as string) ?? '',
    engine: (data.engine as string) ?? 'cloud',
    disclaimer: (data.disclaimer as string) ?? 'Not financial advice.',
    code: (data.code as string) ?? undefined,
  };
}

/**
 * Market Overview Types
 */
export interface MarketOverviewResponse {
  market: string;
  direction: 'buy' | 'sell' | null;
  entry: number | null;
  stop: number | null;
  targets: number[];
  rr: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  bias: 'bullish' | 'bearish' | 'range';
  explanation: string;
  updatedAt: string;
  dataStatus: 'ok' | 'stale' | 'market_closed' | 'unavailable';
  candleAgeMinutes: number | null;
  unavailableReason?: string;
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  };
}

export interface AnalyzeChartResponse {
  overview: MarketOverviewResponse;
  quota: MeResponse['quota'];
  liveSessionQuota: MeResponse['liveSessionQuota'];
  disclaimer: string;
}

export async function fetchMarketOverview(
  accessToken: string,
  market: string,
): Promise<MarketOverviewResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/market-overview?market=${encodeURIComponent(market)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as MarketOverviewResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export async function fetchAnalyzeChart(
  accessToken: string,
  market: string,
): Promise<AnalyzeChartResponse> {
  const res = await fetch(`${webEnv.apiUrl}/api/market-overview/analyze-chart`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ market }),
  });
  const data = (await res.json()) as AnalyzeChartResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export interface TelegramLinkCodeResponse {
  code: string;
  expiresAt: string;
}

export async function fetchTelegramLinkCode(
  accessToken: string,
): Promise<string> {
  const res = await fetch(`${webEnv.apiUrl}/api/me/telegram/link-code`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });
  const data = (await res.json()) as TelegramLinkCodeResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data.code;
}

export async function unlinkTelegramAccount(
  accessToken: string,
): Promise<{ ok: boolean }> {
  const res = await fetch(`${webEnv.apiUrl}/api/me/telegram`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as { ok: boolean } & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}