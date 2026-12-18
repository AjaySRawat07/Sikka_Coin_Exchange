import { publicEnv } from "@/lib/env";
import { ApiClientError, type ApiErrorResponse, type ApiSuccessResponse } from "@/types/api";
import type {
  AuthSessionData,
  EmailHealthDTO,
  LoginPayload,
  MeData,
  RegisterPayload,
  UserDTO,
} from "@/types/auth";
import type {
  CandleInterval,
  MarketDataHealthDTO,
  MarketDTO,
  MarketKlinesResponseDTO,
  OrderBookDTO,
  PublicTradeDTO,
  TickerDTO,
} from "@/types/market";
import type {
  CreateOrderPayload,
  OrderDTO,
  OrderStatus,
  UserTradeDTO,
} from "@/types/order";
import type {
  CreateDepositPayload,
  CreateWithdrawalPayload,
  DemoGrantDTO,
  DepositDTO,
  WalletDTO,
  WalletScope,
  WithdrawalDTO,
} from "@/types/wallet";

let accessToken: string | null = null;
let refreshInFlight: Promise<AuthSessionData | null> | null = null;

const tokenListeners = new Set<(token: string | null) => void>();
const sessionExpiredListeners = new Set<() => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(nextToken: string | null): void {
  accessToken = nextToken;
  for (const listener of tokenListeners) {
    listener(nextToken);
  }
}

export function subscribeAccessToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    listener();
  }
}

/**
 * Single-flight refresh mutex: concurrent 401 callers await the exact same
 * /auth/refresh request so rotated refresh tokens are never invalidated by races.
 */
export async function refreshSession(): Promise<AuthSessionData | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${publicEnv.apiUrl}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        setAccessToken(null);
        return null;
      }

      const json = (await response.json()) as ApiSuccessResponse<AuthSessionData>;
      if (!json.data?.accessToken) {
        setAccessToken(null);
        return null;
      }

      setAccessToken(json.data.accessToken);
      return json.data;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
  requiresAuth?: boolean;
  skipAuthRefresh?: boolean;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}, hasRetried = false): Promise<T> {
  const {
    method = "GET",
    body,
    idempotencyKey,
    requiresAuth = false,
    skipAuthRefresh = false,
    signal,
  } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  if (requiresAuth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${publicEnv.apiUrl}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (response.status === 401 && requiresAuth && !skipAuthRefresh && !hasRetried) {
    const refreshed = await refreshSession();
    if (refreshed?.accessToken) {
      return request<T>(path, options, true);
    }
    notifySessionExpired();
  }

  let parsed: ApiSuccessResponse<T> | ApiErrorResponse | null = null;
  try {
    parsed = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  } catch {
    parsed = null;
  }

  if (!response.ok || !parsed || !parsed.success) {
    const errBody = parsed && !parsed.success ? parsed : null;
    throw new ApiClientError(
      response.status,
      errBody?.message ?? `Request failed with status ${response.status}`,
      errBody?.code,
      errBody?.errors,
    );
  }

  return parsed.data;
}

const EXCHANGE_ERROR_MESSAGES: Record<string, string> = {
  FILTER_FAILURE_PRICE: "Price does not match market tick size rules.",
  FILTER_FAILURE_LOT_SIZE: "Quantity violates minimum quantity or lot step size.",
  FILTER_FAILURE_NOTIONAL: "Order notional value is below market minimum.",
  MARKET_NOT_TRADING: "Trading is currently paused on this market.",
  INSUFFICIENT_BALANCE: "Insufficient available balance to lock this request.",
  EMAIL_NOT_VERIFIED: "Please verify your email address before signing in.",
};

export function formatApiError(error: unknown, fallback = "Something went wrong"): string {
  if (error instanceof ApiClientError) {
    if (error.errors) {
      const firstFieldErrors = Object.values(error.errors)[0];
      if (firstFieldErrors && firstFieldErrors.length > 0) {
        return firstFieldErrors[0]!;
      }
    }
    if (error.code && EXCHANGE_ERROR_MESSAGES[error.code]) {
      return error.message || EXCHANGE_ERROR_MESSAGES[error.code]!;
    }
    return error.message;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export const authApi = {
  register(payload: RegisterPayload) {
    return request<{ user: UserDTO }>("/auth/register", {
      method: "POST",
      body: payload,
      skipAuthRefresh: true,
    });
  },
  async login(payload: LoginPayload) {
    const data = await request<AuthSessionData>("/auth/login", {
      method: "POST",
      body: payload,
      skipAuthRefresh: true,
    });
    setAccessToken(data.accessToken);
    return data;
  },
  async logout() {
    try {
      await fetch(`${publicEnv.apiUrl}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } finally {
      setAccessToken(null);
    }
  },
  me() {
    return request<MeData>("/auth/me", { requiresAuth: true });
  },
  verifyEmail(token: string) {
    return request<{ user: UserDTO }>("/auth/verify-email", {
      method: "POST",
      body: { token },
      skipAuthRefresh: true,
    });
  },
  resendVerification(email: string) {
    return request<{ queued: boolean; message?: string }>("/auth/resend-verification", {
      method: "POST",
      body: { email },
      skipAuthRefresh: true,
    });
  },
  getEmailHealth() {
    return request<EmailHealthDTO>("/auth/email-health", {
      skipAuthRefresh: true,
    });
  },
};

export const walletApi = {
  getWallets(scope?: WalletScope) {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
    return request<{ wallets: WalletDTO[] }>(`/wallets${qs}`, { requiresAuth: true });
  },
  getDemoGrant() {
    return request<{ grant: DemoGrantDTO | null }>("/wallets/demo-grant", {
      requiresAuth: true,
    });
  },
  getWalletByAsset(assetSymbol: string, scope?: WalletScope) {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
    return request<{ wallet: WalletDTO }>(
      `/wallets/${encodeURIComponent(assetSymbol)}${qs}`,
      {
        requiresAuth: true,
      },
    );
  },
  createDeposit(payload: CreateDepositPayload, idempotencyKey: string) {
    return request<{ deposit: DepositDTO; wallet: WalletDTO }>("/deposits", {
      method: "POST",
      body: payload,
      idempotencyKey,
      requiresAuth: true,
    });
  },
  getDeposits() {
    return request<{ deposits: DepositDTO[] }>("/deposits", { requiresAuth: true });
  },
  createWithdrawal(payload: CreateWithdrawalPayload, idempotencyKey: string) {
    return request<{ withdrawal: WithdrawalDTO; wallet: WalletDTO }>("/withdrawals", {
      method: "POST",
      body: payload,
      idempotencyKey,
      requiresAuth: true,
    });
  },
  getWithdrawals() {
    return request<{ withdrawals: WithdrawalDTO[] }>("/withdrawals", { requiresAuth: true });
  },
};

export const marketApi = {
  getMarkets() {
    return request<{ markets: MarketDTO[] }>("/markets");
  },
  getMarketBySymbol(symbol: string) {
    return request<{ market: MarketDTO; ticker: TickerDTO | null }>(
      `/markets/${encodeURIComponent(symbol)}`,
    );
  },
  getTicker(symbol: string) {
    return request<{ ticker: TickerDTO }>(`/markets/${encodeURIComponent(symbol)}/ticker`);
  },
  getOrderBook(symbol: string, depth = 20) {
    return request<OrderBookDTO>(
      `/markets/${encodeURIComponent(symbol)}/orderbook?depth=${depth}`,
    );
  },
  getRecentTrades(symbol: string, limit = 50) {
    return request<{ trades: PublicTradeDTO[] }>(
      `/markets/${encodeURIComponent(symbol)}/trades?limit=${limit}`,
    );
  },
  getKlines(symbol: string, interval: CandleInterval = "1h", limit = 200) {
    return request<MarketKlinesResponseDTO>(
      `/markets/${encodeURIComponent(symbol)}/klines?interval=${encodeURIComponent(interval)}&limit=${limit}`,
    );
  },
  getHealth() {
    return request<MarketDataHealthDTO>("/markets/health");
  },
};

export const orderApi = {
  createOrder(payload: CreateOrderPayload, idempotencyKey: string) {
    return request<{ order: OrderDTO; wallet: WalletDTO }>("/orders", {
      method: "POST",
      body: { ...payload, type: payload.type ?? "LIMIT" },
      idempotencyKey,
      requiresAuth: true,
    });
  },
  cancelOrder(orderId: string) {
    return request<{ order: OrderDTO; wallet: WalletDTO }>(
      `/orders/${encodeURIComponent(orderId)}`,
      {
        method: "DELETE",
        requiresAuth: true,
      },
    );
  },
  getOrders(params?: { marketSymbol?: string; status?: OrderStatus }) {
    const search = new URLSearchParams();
    if (params?.marketSymbol) {
      search.set("marketSymbol", params.marketSymbol);
    }
    if (params?.status) {
      search.set("status", params.status);
    }
    const qs = search.toString();
    return request<{ orders: OrderDTO[] }>(`/orders${qs ? `?${qs}` : ""}`, {
      requiresAuth: true,
    });
  },
  getMyTrades(params?: {
    limit?: number;
    scope?: WalletScope;
    marketSymbol?: string;
  }) {
    const search = new URLSearchParams();
    search.set("limit", String(params?.limit ?? 50));
    if (params?.scope) {
      search.set("scope", params.scope);
    }
    if (params?.marketSymbol) {
      search.set("marketSymbol", params.marketSymbol);
    }
    return request<{ trades: UserTradeDTO[] }>(`/trades?${search.toString()}`, {
      requiresAuth: true,
    });
  },
};

export interface AiChatPayload {
  message: string;
  symbol: string;
  interval?: CandleInterval;
  scope?: WalletScope;
  orderDraft?: {
    side: "BUY" | "SELL";
    price: string;
    quantity: string;
  };
  guestContext?: {
    balances: Record<string, { available: string; locked: string }>;
    openOrdersCount: number;
  };
}

export interface AiChatResponseDTO {
  bullets: string[];
  toolsUsed: string[];
  provider: string;
  model: string;
  readOnly: true;
  executionRefused: boolean;
}

export interface AiResponseMetaDTO {
  source: "llm" | "fallback";
  cached: boolean;
  model?: string;
  generatedAt: string;
  expiresAt: string;
}

export interface MarketBriefSnapshotDTO {
  externalSymbol: string;
  midPrice: string | null;
  spreadBps: string | null;
  change24hPct: string | null;
  isStale: boolean;
  top10BidQty: string;
  top10AskQty: string;
  bidDepthSharePct: string;
  askDepthSharePct: string;
}

export interface MarketBriefResponseDTO {
  symbol: string;
  externalSymbol: string;
  summary: string;
  snapshot: MarketBriefSnapshotDTO;
  aiMeta: AiResponseMetaDTO;
}

export interface OrderCheckMetricsDTO {
  marketSymbol: string;
  scope: WalletScope;
  side: "BUY" | "SELL";
  valid: boolean;
  filterValid: boolean;
  sufficientBalance: boolean;
  errorCodes: string[];
  requiredLock: string;
  lockedAsset: string;
  availableBalance: string;
  notionalQuote: string;
  estimatedTakerFee: string;
  takerFeePct: string;
  midPrice: string | null;
  distanceFromMidBps: string | null;
}

export interface OrderCheckResponseDTO {
  metrics: OrderCheckMetricsDTO;
  bullets: string[];
  aiMeta: AiResponseMetaDTO;
}

export interface BehaviorProfileDTO {
  scope: WalletScope;
  totalFills: number;
  closedRoundTrips: number;
  hasEnoughData: boolean;
  minimumRequired: 30;
  totalVolumeQuote: string;
  totalFeesQuote: string;
  feeDragPct: string | null;
  makerFills: number;
  takerFills: number;
  takerSharePct: string | null;
  winCount: number;
  lossCount: number;
  winRatePct: string | null;
  avgWinQuote: string | null;
  avgLossQuote: string | null;
  avgOrderSizeAfterLoss: string | null;
  avgOrderSizeAfterGain: string | null;
  postLossSizingRatio: string | null;
  lastTradeSequence: string;
}

export interface BehaviorCoachResponseDTO {
  scope: WalletScope;
  eligibleForLlm: boolean;
  reflectionQuestion: string | null;
  observations: string[];
  profile: BehaviorProfileDTO;
  aiMeta: AiResponseMetaDTO;
}

export const behaviorApi = {
  getProfile(scope: WalletScope) {
    return request<{ profile: BehaviorProfileDTO }>(
      `/behavior/profile?scope=${encodeURIComponent(scope)}`,
      { requiresAuth: true },
    );
  },
};

export const aiApi = {
  chat(payload: AiChatPayload) {
    return request<AiChatResponseDTO>("/ai/chat", {
      method: "POST",
      body: payload,
      skipAuthRefresh: false,
    });
  },
  getMarketBrief(symbol: string) {
    return request<MarketBriefResponseDTO>(
      `/ai/markets/${encodeURIComponent(symbol)}/brief`,
      { skipAuthRefresh: true },
    );
  },
  checkOrder(payload: {
    marketSymbol: string;
    side: "BUY" | "SELL";
    type?: "LIMIT";
    price: string;
    quantity: string;
  }) {
    return request<OrderCheckResponseDTO>("/ai/order-check", {
      method: "POST",
      body: { ...payload, type: "LIMIT" },
      requiresAuth: true,
    });
  },
  getBehaviorCoach(scope: WalletScope) {
    return request<BehaviorCoachResponseDTO>("/ai/behavior-coach", {
      method: "POST",
      body: { scope },
      requiresAuth: true,
    });
  },
};
