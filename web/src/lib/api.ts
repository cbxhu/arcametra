import { webEnv } from '../config/env';

export type PlanTier = 'free' | 'pro' | 'max';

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
    onTrial: boolean;
    trialEndsAt: string | null;
    planExpiresAt: string | null;
  };
  quota: {
    month: string;
    limit: number | null;
    used: number;
    remaining: number | null;
    unlimited: boolean;
  };
}

export interface AnalyzeSuccessResponse {
  analysis: {
    id: string;
    symbol: string;
    timeframe: string;
    explanation: string | null;
    created_at: string;
  };
  plan: PlanTier;
  quota: MeResponse['quota'];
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
  const res = await fetch(`${webEnv.apiUrl}/api/me`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json()) as MeResponse & ApiErrorPayload;
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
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
