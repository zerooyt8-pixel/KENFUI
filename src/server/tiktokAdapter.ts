import {
  AlreadyConnectedError,
  AlreadyConnectingError,
  AuthenticatedWebSocketConnectionError,
  ConnectTimeoutError,
  ControlEvent,
  fetchRoomIdFromEulerRoute,
  fetchRoomInfoFromApiLiveRoute,
  fetchRoomInfoFromHtmlRoute,
  InvalidResponseCompositeError,
  InvalidResponseError,
  InvalidUniqueIdError,
  IsLiveRouteConfig,
  PremiumFeatureError,
  RoomIdRouteConfig,
  SignAPIError,
  SignatureMissingTokensError,
  SignatureRateLimitError,
  TikTokLiveConnection,
  UserOfflineError,
  WebcastEvent,
  type RoomGiftInfo,
} from 'tiktok-live-connector';
import type {
  TikTokConnectionMethod,
  TikTokDiagnosticStage,
  TikTokDiagnosticStageId,
  TikTokNormalizedEvent,
  TikTokStatusState,
} from '../types/auction.ts';
import {
  isAllowedTikTokHost,
  parseTikTokInput,
  type ParsedTikTokTarget,
} from '../utils/tiktokParsing.ts';

export type TikTokErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_USERNAME'
  | 'CREATOR_OFFLINE'
  | 'ROOM_PRIVATE_OR_INACCESSIBLE'
  | 'WAF_BLOCKED'
  | 'PROVIDER_AUTH_ERROR'
  | 'RATE_LIMITED'
  | 'ROOM_ID_RESOLUTION_FAILED'
  | 'NETWORK_TIMEOUT'
  | 'WEBSOCKET_FAILURE'
  | 'STREAM_ENDED'
  | 'UNKNOWN_ERROR';

export interface ClassifiedTikTokError {
  code: TikTokErrorCode;
  status: TikTokStatusState;
  message: string;
  rawSummary: string;
}

export interface RoomResolutionProbeResult {
  ok: boolean;
  username: string;
  creatorDisplayName?: string | null;
  creatorRegion?: string | null;
  roomTitle?: string | null;
  roomId: string | null;
  isLive: boolean | null;
  liveStatusCode: number | null;
  viewerCount: number;
  source: 'room_id_direct' | 'api_live' | 'html_fallback' | 'euler' | 'cache' | 'none';
  wafBlocked: boolean;
  classifiedError?: ClassifiedTikTokError;
  probeDurationMs: number;
}

interface CachedRoomProbe {
  expiresAt: number;
  roomId: string | null;
  creatorDisplayName?: string | null;
  creatorRegion?: string | null;
  roomTitle?: string | null;
  isLive: boolean | null;
  liveStatusCode: number | null;
  viewerCount: number;
  wafBlocked: boolean;
  invalidUser: boolean;
}

const roomProbeCache = new Map<string, CachedRoomProbe>();
let globalWafCooldownUntil = 0;

export function clearTikTokProbeCaches(): void {
  roomProbeCache.clear();
  globalWafCooldownUntil = 0;
}

export function getConfiguredSignApiKey(): string | undefined {
  const euler = (process.env.EULERSTREAM_API_KEY ?? '').trim();
  if (euler) return euler;
  const sign = (process.env.SIGN_API_KEY ?? '').trim();
  if (sign) return sign;
  return undefined;
}

export const DIAGNOSTIC_STAGE_DEFS: Array<{
  id: TikTokDiagnosticStageId;
  stageNumber: number;
  label: string;
}> = [
  { id: 'auth_initiated', stageNumber: 1, label: 'TikTok authorization initiated' },
  { id: 'auth_completed', stageNumber: 2, label: 'Authorization completed' },
  { id: 'identity_verified', stageNumber: 3, label: 'Account identity verified' },
  { id: 'room_resolved', stageNumber: 4, label: 'LIVE room resolved' },
  { id: 'provider_initialized', stageNumber: 5, label: 'Event provider initialized' },
  { id: 'stream_connected', stageNumber: 6, label: 'LIVE stream connected' },
  { id: 'events_received', stageNumber: 7, label: 'Real events received' },
];

export function createDiagnosticSkeleton(): TikTokDiagnosticStage[] {
  return DIAGNOSTIC_STAGE_DEFS.map((def) => ({
    ...def,
    status: 'pending',
    detail: 'Waiting...',
  }));
}

export function setDiagnosticStage(
  stages: TikTokDiagnosticStage[],
  id: TikTokDiagnosticStageId,
  patch: Partial<Pick<TikTokDiagnosticStage, 'status' | 'detail' | 'durationMs'>>
): TikTokDiagnosticStage[] {
  return stages.map((stage) => (stage.id === id ? { ...stage, ...patch } : stage));
}

export function flattenErrorMessages(err: unknown, depth = 0): string[] {
  if (depth > 5 || err == null) return [];
  const messages: string[] = [];
  if (err instanceof Error) {
    if (err.message) messages.push(err.message);
    const anyErr = err as Error & {
      errors?: unknown[];
      cause?: unknown;
      response?: { statusCode?: number; status?: number; body?: unknown };
      statusCode?: number;
      status?: number;
      code?: string;
    };
    const status = anyErr.statusCode ?? anyErr.status ?? anyErr.response?.statusCode ?? anyErr.response?.status;
    if (status) messages.push(`HTTP ${status}`);
    if (anyErr.code) messages.push(String(anyErr.code));
    if (Array.isArray(anyErr.errors)) {
      for (const nested of anyErr.errors) {
        messages.push(...flattenErrorMessages(nested, depth + 1));
      }
    }
    if (anyErr.cause) {
      messages.push(...flattenErrorMessages(anyErr.cause, depth + 1));
    }
  } else if (typeof err === 'string') {
    messages.push(err);
  } else {
    try {
      messages.push(JSON.stringify(err));
    } catch {
      messages.push(String(err));
    }
  }
  return messages;
}

export function classifyTikTokError(
  err: unknown,
  username: string,
  options: { wafBlocked?: boolean; hasApiKey?: boolean } = {}
): ClassifiedTikTokError {
  const flat = flattenErrorMessages(err);
  const rawSummary = flat.join(' | ').slice(0, 420) || 'Unknown connection error';
  const lower = rawSummary.toLowerCase();
  const displayTarget = username ? `@${username.replace(/^@/, '')}` : 'the creator';

  if (err instanceof UserOfflineError || lower.includes("isn't online") || lower.includes('userofflineerror') || lower.includes('live_not_found')) {
    return {
      code: 'CREATOR_OFFLINE',
      status: 'offline',
      message: `${displayTarget} is currently offline on TikTok. Start a public TikTok LIVE stream first, then connect again.`,
      rawSummary,
    };
  }

  if (err instanceof InvalidUniqueIdError || lower.includes('19881007') || lower.includes('user_not_found') || lower.includes('invaliduniqueid')) {
    return {
      code: 'INVALID_USERNAME',
      status: 'error',
      message: `TikTok account ${displayTarget} was not found or has no public LIVE room. Verify the exact @username.`,
      rawSummary,
    };
  }

  if (
    lower.includes('private') ||
    lower.includes('age-restricted') ||
    lower.includes('18+') ||
    lower.includes('login required') ||
    lower.includes('inaccessible') ||
    lower.includes('not available in your') ||
    lower.includes('geo') ||
    lower.includes('region')
  ) {
    return {
      code: 'ROOM_PRIVATE_OR_INACCESSIBLE',
      status: 'error',
      message: `${displayTarget}'s LIVE room is restricted, region-limited, or private and cannot be read anonymously.`,
      rawSummary,
    };
  }

  if (
    err instanceof SignatureRateLimitError ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('too many connections')
  ) {
    return {
      code: 'RATE_LIMITED',
      status: 'error',
      message: options.hasApiKey
        ? 'TikTok or EulerStream rate limit reached. Wait 30–60 seconds before reconnecting.'
        : 'Public TikTok signing rate limit reached. Wait 30–60 seconds or configure EULERSTREAM_API_KEY in server secrets.',
      rawSummary,
    };
  }

  if (
    options.wafBlocked ||
    lower.includes('slardarwaf') ||
    lower.includes('http 403') ||
    lower.includes('response code 403') ||
    lower.includes('status code 403') ||
    lower.includes('captcha') ||
    lower.includes('waf')
  ) {
    return {
      code: 'WAF_BLOCKED',
      status: 'error',
      message: options.hasApiKey
        ? `TikTok WAF (HTTP 403) temporarily blocked anonymous metadata lookup from this server IP. Paste the creator's direct TikTok LIVE URL (?room_id=...) or numeric Room ID, or verify your EULERSTREAM_API_KEY plan.`
        : `TikTok blocked anonymous room lookup (HTTP 403 / WAF) from this server IP. Wait briefly, paste the creator's direct TikTok LIVE URL with ?room_id=... or numeric Room ID, or configure EULERSTREAM_API_KEY for reliable room resolution.`,
      rawSummary,
    };
  }

  if (
    err instanceof PremiumFeatureError ||
    err instanceof SignAPIError ||
    err instanceof SignatureMissingTokensError ||
    lower.includes('401') ||
    lower.includes('unauthorized') ||
    lower.includes('requires a business plan') ||
    lower.includes('premium')
  ) {
    return {
      code: 'PROVIDER_AUTH_ERROR',
      status: 'error',
      message: 'Signing/EulerStream provider rejected credentials or requires an active plan for this route.',
      rawSummary,
    };
  }

  if (
    err instanceof ConnectTimeoutError ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound')
  ) {
    return {
      code: 'NETWORK_TIMEOUT',
      status: 'error',
      message: `Timed out reaching TikTok LIVE servers for ${displayTarget}. Check network connectivity and retry.`,
      rawSummary,
    };
  }

  if (
    err instanceof AuthenticatedWebSocketConnectionError ||
    lower.includes('websocket') ||
    lower.includes('ws ') ||
    lower.includes('fetchsignedwebsocket')
  ) {
    return {
      code: 'WEBSOCKET_FAILURE',
      status: 'error',
      message: `Resolved ${displayTarget}'s room, but the TikTok LIVE WebSocket event stream closed or failed during handshake.`,
      rawSummary,
    };
  }

  if (
    err instanceof InvalidResponseCompositeError ||
    err instanceof InvalidResponseError ||
    lower.includes('fetchroomidroute') ||
    lower.includes('sigi_state') ||
    lower.includes('failed to retrieve room id')
  ) {
    return {
      code: 'ROOM_ID_RESOLUTION_FAILED',
      status: 'error',
      message: `Could not resolve an active TikTok LIVE Room ID for ${displayTarget}. Make sure the creator is LIVE and public, or try pasting the full LIVE URL / Room ID.`,
      rawSummary,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    status: 'error',
    message: rawSummary || `Failed to connect to ${displayTarget}.`,
    rawSummary,
  };
}

/**
 * Resolves vm.tiktok.com / vt.tiktok.com short links safely (SSRF-guarded to allowlisted TikTok domains).
 */
export async function resolveTikTokTargetInput(rawInput: string): Promise<ParsedTikTokTarget> {
  const initial = parseTikTokInput(rawInput);
  if (!initial.valid || initial.inputType !== 'short_url' || !initial.shortUrl) {
    return initial;
  }

  let currentUrl = initial.shortUrl;
  for (let hop = 0; hop < 3; hop++) {
    let parsedCurrent: URL;
    try {
      parsedCurrent = new URL(currentUrl);
    } catch {
      return {
        valid: false,
        inputType: 'invalid',
        username: '',
        roomId: null,
        shortUrl: null,
        canonicalDisplay: rawInput.trim(),
        error: 'Invalid short TikTok link.',
      };
    }

    if (!isAllowedTikTokHost(parsedCurrent.hostname)) {
      return {
        valid: false,
        inputType: 'invalid',
        username: '',
        roomId: null,
        shortUrl: null,
        canonicalDisplay: rawInput.trim(),
        error: 'Redirect left official tiktok.com domains and was blocked.',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; KentokLiveAdapter/1.0)',
        },
      });
      const location = res.headers.get('location');
      if (location && res.status >= 300 && res.status < 400) {
        const nextUrl = new URL(location, currentUrl);
        if (!isAllowedTikTokHost(nextUrl.hostname)) {
          return {
            valid: false,
            inputType: 'invalid',
            username: '',
            roomId: null,
            shortUrl: null,
            canonicalDisplay: rawInput.trim(),
            error: 'Short link redirected to a non-TikTok domain and was blocked.',
          };
        }
        const parsedResolved = parseTikTokInput(nextUrl.toString());
        if (parsedResolved.valid && parsedResolved.inputType !== 'short_url') {
          return parsedResolved;
        }
        currentUrl = nextUrl.toString();
        continue;
      }
      break;
    } catch {
      return {
        valid: false,
        inputType: 'invalid',
        username: '',
        roomId: null,
        shortUrl: null,
        canonicalDisplay: rawInput.trim(),
        error: 'Could not expand TikTok short link. Paste the full tiktok.com/@username/live URL instead.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  return parseTikTokInput(currentUrl);
}

export async function fetchDirectWebcastRoomInfo(roomId: string): Promise<{
  ok: boolean;
  status: number;
  ownerUniqueId?: string;
  ownerNickname?: string;
  ownerRegion?: string;
  liveStatus?: number;
  userCount?: number;
  title?: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(
      `https://webcast.tiktok.com/webcast/room/info/?aid=1988&room_id=${encodeURIComponent(roomId)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const json = (await res.json()) as {
      status_code?: number;
      data?: {
        status?: number;
        user_count?: number;
        title?: string;
        region?: string;
        owner?: { display_id?: string; nickname?: string; region?: string };
      };
    };
    const data = json?.data;
    if (!data || (json.status_code !== undefined && json.status_code !== 0)) {
      return { ok: false, status: res.status };
    }
    return {
      ok: true,
      status: res.status,
      ownerUniqueId: data.owner?.display_id,
      ownerNickname: data.owner?.nickname,
      ownerRegion: data.owner?.region ?? data.region,
      liveStatus: typeof data.status === 'number' ? data.status : undefined,
      userCount: typeof data.user_count === 'number' ? data.user_count : 0,
      title: data.title,
    };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export function configureConnectorRoutes(
  apiKey?: string,
  method: TikTokConnectionMethod = 'direct'
): void {
  // Note: tiktok-live-connector reads static route flags; keep HTML disabled by default when SlardarWAF blocks datacenter IPs,
  // and enable Euler route when EulerStream mode is selected or an API key is configured.
  RoomIdRouteConfig.skipFetchRoomInfoFromHtmlRoute = true;
  IsLiveRouteConfig.skipFetchRoomInfoFromHtmlRoute = true;
  const allowEuler = method === 'eulerstream' || Boolean(apiKey);
  RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = !allowEuler;
  IsLiveRouteConfig.skipFetchRoomIdFromEulerRoute = !allowEuler;
}

export function createConnectorInstance(
  uniqueId: string,
  options: { fetchRoomInfoOnConnect?: boolean; apiKey?: string; method?: TikTokConnectionMethod } = {}
): TikTokLiveConnection {
  const apiKey = options.apiKey ?? getConfiguredSignApiKey();
  configureConnectorRoutes(apiKey, options.method ?? 'direct');
  return new TikTokLiveConnection(uniqueId || 'tiktok_room', {
    processInitialData: true,
    fetchRoomInfoOnConnect: options.fetchRoomInfoOnConnect ?? true,
    enableExtendedGiftInfo: true,
    webClientOptions: { timeout: { request: 15000 } },
    ...(apiKey ? { apiKey } : {}),
  });
}

export async function probeTikTokRoomResolution(
  target: ParsedTikTokTarget,
  conn: TikTokLiveConnection,
  apiKey?: string,
  options: { bypassOfflineCache?: boolean; method?: TikTokConnectionMethod } = {}
): Promise<RoomResolutionProbeResult> {
  const startedAt = Date.now();
  const username = target.username;
  const method = options.method ?? 'direct';

  // 1. Direct Room ID path (provided via numeric Room ID or URL ?room_id=...)
  if (target.roomId) {
    const direct = await fetchDirectWebcastRoomInfo(target.roomId);
    const resolvedUser = username || direct.ownerUniqueId || `room_${target.roomId}`;
    if (direct.ok) {
      const isOffline = direct.liveStatus === 4;
      if (isOffline) {
        return {
          ok: false,
          username: resolvedUser,
          creatorDisplayName: direct.ownerNickname ?? null,
          creatorRegion: direct.ownerRegion ?? null,
          roomTitle: direct.title ?? null,
          roomId: target.roomId,
          isLive: false,
          liveStatusCode: direct.liveStatus ?? 4,
          viewerCount: direct.userCount ?? 0,
          source: 'room_id_direct',
          wafBlocked: false,
          classifiedError: {
            code: 'CREATOR_OFFLINE',
            status: 'offline',
            message: `@${resolvedUser}'s stream (Room ${target.roomId}) has ended or is offline.`,
            rawSummary: `webcast/room/info status=${direct.liveStatus}`,
          },
          probeDurationMs: Date.now() - startedAt,
        };
      }
      return {
        ok: true,
        username: resolvedUser,
        creatorDisplayName: direct.ownerNickname ?? null,
        creatorRegion: direct.ownerRegion ?? null,
        roomTitle: direct.title ?? null,
        roomId: target.roomId,
        isLive: direct.liveStatus !== undefined ? direct.liveStatus !== 4 : true,
        liveStatusCode: direct.liveStatus ?? null,
        viewerCount: direct.userCount ?? 0,
        source: 'room_id_direct',
        wafBlocked: false,
        probeDurationMs: Date.now() - startedAt,
      };
    }
    // Even if webcast/room/info fails transiently, return the explicit roomId for connect(roomId)
    return {
      ok: true,
      username: resolvedUser,
      creatorDisplayName: null,
      creatorRegion: null,
      roomTitle: null,
      roomId: target.roomId,
      isLive: null,
      liveStatusCode: null,
      viewerCount: 0,
      source: 'room_id_direct',
      wafBlocked: false,
      probeDurationMs: Date.now() - startedAt,
    };
  }

  // 2. If EulerStream method is explicitly chosen, query Euler route first before direct/WAF-sensitive endpoints
  if (method === 'eulerstream') {
    try {
      const eulerResult = (await fetchRoomIdFromEulerRoute({
        webClient: conn.webClient,
        apiClients: conn.apiClients,
        uniqueId: username,
      })) as { room_id?: string | number; is_live?: boolean } | null;
      const eulerRoomId = eulerResult?.room_id ? String(eulerResult.room_id) : null;
      if (eulerResult?.is_live === false) {
        return {
          ok: false,
          username,
          roomId: eulerRoomId,
          isLive: false,
          liveStatusCode: 4,
          viewerCount: 0,
          source: 'euler',
          wafBlocked: false,
          classifiedError: classifyTikTokError(new UserOfflineError('User is offline'), username, {
            hasApiKey: Boolean(apiKey),
          }),
          probeDurationMs: Date.now() - startedAt,
        };
      }
      if (eulerRoomId) {
        return {
          ok: true,
          username,
          creatorDisplayName: null,
          creatorRegion: null,
          roomTitle: null,
          roomId: eulerRoomId,
          isLive: typeof eulerResult?.is_live === 'boolean' ? eulerResult.is_live : true,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'euler',
          wafBlocked: false,
          probeDurationMs: Date.now() - startedAt,
        };
      }
    } catch (eulerErr) {
      const classified = classifyTikTokError(eulerErr, username, { hasApiKey: Boolean(apiKey) });
      if (
        classified.code === 'PROVIDER_AUTH_ERROR' ||
        classified.code === 'RATE_LIMITED' ||
        classified.code === 'INVALID_USERNAME' ||
        classified.code === 'CREATOR_OFFLINE'
      ) {
        return {
          ok: false,
          username,
          roomId: null,
          isLive: classified.code === 'CREATOR_OFFLINE' ? false : null,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'euler',
          wafBlocked: false,
          classifiedError: classified,
          probeDurationMs: Date.now() - startedAt,
        };
      }
    }
  }

  // 3. Check short-TTL cache to protect against TikTok WAF 403 cooldowns
  const cached = roomProbeCache.get(username);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.invalidUser) {
      return {
        ok: false,
        username,
        roomId: null,
        isLive: false,
        liveStatusCode: null,
        viewerCount: 0,
        source: 'cache',
        wafBlocked: false,
        classifiedError: classifyTikTokError(new InvalidUniqueIdError('19881007'), username, {
          hasApiKey: Boolean(apiKey),
        }),
        probeDurationMs: Date.now() - startedAt,
      };
    }
    if (cached.isLive === false && !options.bypassOfflineCache) {
      return {
        ok: false,
        username,
        creatorDisplayName: cached.creatorDisplayName ?? null,
        creatorRegion: cached.creatorRegion ?? null,
        roomTitle: cached.roomTitle ?? null,
        roomId: cached.roomId,
        isLive: false,
        liveStatusCode: cached.liveStatusCode,
        viewerCount: cached.viewerCount,
        source: 'cache',
        wafBlocked: false,
        classifiedError: classifyTikTokError(new UserOfflineError('User is offline'), username, {
          hasApiKey: Boolean(apiKey),
        }),
        probeDurationMs: Date.now() - startedAt,
      };
    }
    if (cached.roomId) {
      return {
        ok: true,
        username,
        creatorDisplayName: cached.creatorDisplayName ?? null,
        creatorRegion: cached.creatorRegion ?? null,
        roomTitle: cached.roomTitle ?? null,
        roomId: cached.roomId,
        isLive: cached.isLive,
        liveStatusCode: cached.liveStatusCode,
        viewerCount: cached.viewerCount,
        source: 'cache',
        wafBlocked: false,
        probeDurationMs: Date.now() - startedAt,
      };
    }
  }

  // 4. Respect brief WAF 403 cooldown if api-live recently returned 403 and no API key is configured
  let wafBlocked = false;
  if (Date.now() >= globalWafCooldownUntil) {
    try {
      const apiLive = await fetchRoomInfoFromApiLiveRoute({
        webClient: conn.webClient,
        uniqueId: username,
      });
      const apiObj = apiLive as unknown as {
        statusCode?: number;
        data?: {
          user?: { roomId?: string | number; nickname?: string; region?: string };
          liveRoom?: {
            status?: number;
            title?: string;
            region?: string;
            liveRoomStats?: { userCount?: number };
          };
        };
      };
      const statusCode = apiObj?.statusCode;
      const liveStatus = apiObj?.data?.liveRoom?.status;
      const apiRoomId = apiObj?.data?.user?.roomId ? String(apiObj.data.user.roomId) : null;
      const viewerCount = Number(apiObj?.data?.liveRoom?.liveRoomStats?.userCount ?? 0) || 0;
      const creatorDisplayName = apiObj?.data?.user?.nickname ? String(apiObj.data.user.nickname) : null;
      const creatorRegion =
        apiObj?.data?.user?.region ?? apiObj?.data?.liveRoom?.region ?? null;
      const roomTitle = apiObj?.data?.liveRoom?.title ? String(apiObj.data.liveRoom.title) : null;

      if (statusCode === 19881007 || (!apiRoomId && statusCode !== 0 && statusCode !== undefined)) {
        roomProbeCache.set(username, {
          expiresAt: Date.now() + 20_000,
          roomId: null,
          isLive: false,
          liveStatusCode: null,
          viewerCount: 0,
          wafBlocked: false,
          invalidUser: true,
        });
        return {
          ok: false,
          username,
          roomId: null,
          isLive: false,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'api_live',
          wafBlocked: false,
          classifiedError: classifyTikTokError(
            new InvalidUniqueIdError(`TikTok statusCode ${statusCode}`),
            username,
            { hasApiKey: Boolean(apiKey) }
          ),
          probeDurationMs: Date.now() - startedAt,
        };
      }

      if (liveStatus === 4) {
        roomProbeCache.set(username, {
          expiresAt: Date.now() + 2_500,
          roomId: apiRoomId,
          creatorDisplayName,
          creatorRegion,
          roomTitle,
          isLive: false,
          liveStatusCode: 4,
          viewerCount: 0,
          wafBlocked: false,
          invalidUser: false,
        });
        return {
          ok: false,
          username,
          creatorDisplayName,
          creatorRegion,
          roomTitle,
          roomId: apiRoomId,
          isLive: false,
          liveStatusCode: 4,
          viewerCount: 0,
          source: 'api_live',
          wafBlocked: false,
          classifiedError: {
            code: 'CREATOR_OFFLINE',
            status: 'offline',
            message: `@${username} is not currently live on TikTok. Start a public TikTok LIVE stream first, then tap Connect.`,
            rawSummary: `api-live liveRoom.status=4`,
          },
          probeDurationMs: Date.now() - startedAt,
        };
      }

      if (apiRoomId) {
        const isLive = liveStatus !== undefined ? liveStatus !== 4 : true;
        roomProbeCache.set(username, {
          expiresAt: Date.now() + 12_000,
          roomId: apiRoomId,
          creatorDisplayName,
          creatorRegion,
          roomTitle,
          isLive,
          liveStatusCode: liveStatus ?? null,
          viewerCount,
          wafBlocked: false,
          invalidUser: false,
        });
        return {
          ok: true,
          username,
          creatorDisplayName,
          creatorRegion,
          roomTitle,
          roomId: apiRoomId,
          isLive,
          liveStatusCode: liveStatus ?? null,
          viewerCount,
          source: 'api_live',
          wafBlocked: false,
          probeDurationMs: Date.now() - startedAt,
        };
      }
    } catch (apiErr) {
      const msg = flattenErrorMessages(apiErr).join(' ').toLowerCase();
      if (msg.includes('19881007') || msg.includes('user_not_found') || msg.includes('invaliduniqueid')) {
        roomProbeCache.set(username, {
          expiresAt: Date.now() + 20_000,
          roomId: null,
          isLive: false,
          liveStatusCode: null,
          viewerCount: 0,
          wafBlocked: false,
          invalidUser: true,
        });
        return {
          ok: false,
          username,
          roomId: null,
          isLive: false,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'api_live',
          wafBlocked: false,
          classifiedError: classifyTikTokError(apiErr, username, { hasApiKey: Boolean(apiKey) }),
          probeDurationMs: Date.now() - startedAt,
        };
      }
      if (msg.includes('403') || msg.includes('forbidden')) {
        wafBlocked = true;
        globalWafCooldownUntil = Date.now() + 20_000;
      } else if (msg.includes('429') || msg.includes('rate limit')) {
        return {
          ok: false,
          username,
          roomId: null,
          isLive: null,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'api_live',
          wafBlocked: false,
          classifiedError: classifyTikTokError(apiErr, username, { hasApiKey: Boolean(apiKey) }),
          probeDurationMs: Date.now() - startedAt,
        };
      }
    }
  } else {
    wafBlocked = true;
  }

  // 4. Optional lightweight HTML metadata fallback (detects SlardarWAF vs real SIGI JSON)
  try {
    const htmlInfo = (await fetchRoomInfoFromHtmlRoute({
      webClient: conn.webClient,
      uniqueId: username,
    })) as unknown as {
      roomId?: string | number;
      status?: number;
      title?: string;
      user?: { nickname?: string; region?: string };
    };
    const htmlRoomId = htmlInfo?.roomId ? String(htmlInfo.roomId) : null;
    if (htmlRoomId) {
      return {
        ok: true,
        username,
        creatorDisplayName: htmlInfo?.user?.nickname ?? null,
        creatorRegion: htmlInfo?.user?.region ?? null,
        roomTitle: htmlInfo?.title ?? null,
        roomId: htmlRoomId,
        isLive: htmlInfo?.status !== 4,
        liveStatusCode: typeof htmlInfo?.status === 'number' ? htmlInfo.status : null,
        viewerCount: 0,
        source: 'html_fallback',
        wafBlocked: false,
        probeDurationMs: Date.now() - startedAt,
      };
    }
  } catch (htmlErr) {
    const htmlMsg = flattenErrorMessages(htmlErr).join(' ').toLowerCase();
    if (htmlMsg.includes('slardarwaf') || htmlMsg.includes('403')) {
      wafBlocked = true;
    }
  }

  // 5. If Euler API key is configured, explicitly resolve via Euler route so global rooms resolve even if api-live is WAF-blocked
  if (apiKey) {
    try {
      const eulerResult = (await fetchRoomIdFromEulerRoute({
        webClient: conn.webClient,
        apiClients: conn.apiClients,
        uniqueId: username,
      })) as { room_id?: string | number; is_live?: boolean } | null;
      const eulerRoomId = eulerResult?.room_id ? String(eulerResult.room_id) : null;
      if (eulerRoomId) {
        return {
          ok: true,
          username,
          creatorDisplayName: null,
          creatorRegion: null,
          roomTitle: null,
          roomId: eulerRoomId,
          isLive: typeof eulerResult?.is_live === 'boolean' ? eulerResult.is_live : true,
          liveStatusCode: null,
          viewerCount: 0,
          source: 'euler',
          wafBlocked,
          probeDurationMs: Date.now() - startedAt,
        };
      }
    } catch {
      // Allow connect() to attempt full Euler route fallback or return provider error
    }
    return {
      ok: true,
      username,
      roomId: null,
      isLive: null,
      liveStatusCode: null,
      viewerCount: 0,
      source: 'euler',
      wafBlocked,
      probeDurationMs: Date.now() - startedAt,
    };
  }

  return {
    ok: false,
    username,
    roomId: null,
    isLive: null,
    liveStatusCode: null,
    viewerCount: 0,
    source: 'none',
    wafBlocked,
    classifiedError: classifyTikTokError(
      new Error(wafBlocked ? 'HTTP 403 SlardarWAF blocked anonymous room lookup' : 'fetchRoomIdRoute failed'),
      username,
      { wafBlocked, hasApiKey: false }
    ),
    probeDurationMs: Date.now() - startedAt,
  };
}

export interface RawTikTokUser {
  uniqueId?: string;
  displayId?: string;
  nickname?: string;
  bioDescription?: string;
  region?: string;
  country?: string;
  avatarThumb?: { urlList?: string[]; url?: string[] };
  avatarLarge?: { urlList?: string[]; url?: string[] };
}

export function extractUserIdentity(
  rawUser: RawTikTokUser | undefined,
  fallbackObj: { uniqueId?: string; nickname?: string; profilePictureUrl?: string },
  defaultUsername: string
): {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  regionHint: string | null;
} {
  const username =
    rawUser?.uniqueId ||
    rawUser?.displayId ||
    fallbackObj.uniqueId ||
    rawUser?.nickname ||
    defaultUsername;
  const displayName = rawUser?.nickname ?? fallbackObj.nickname ?? null;
  const avatarUrl =
    rawUser?.avatarThumb?.urlList?.[0] ||
    rawUser?.avatarLarge?.urlList?.[0] ||
    rawUser?.avatarThumb?.url?.[0] ||
    fallbackObj.profilePictureUrl ||
    null;
  return {
    username: String(username).replace(/^@+/, '').trim() || defaultUsername,
    displayName: displayName ? String(displayName).trim() : null,
    avatarUrl: avatarUrl ? String(avatarUrl).trim() : null,
    bio: rawUser?.bioDescription ?? null,
    regionHint: rawUser?.region ?? rawUser?.country ?? null,
  };
}

export function buildEventDedupId(
  eventType: TikTokNormalizedEvent['type'],
  payload: { common?: { msgId?: string | number | bigint }; giftId?: string | number; groupId?: string | number; repeatCount?: number },
  fallbackKey: string
): string {
  const msgId = payload?.common?.msgId;
  if (msgId !== undefined && msgId !== null && String(msgId) !== '' && String(msgId) !== '0') {
    if (eventType === 'gift') {
      // Gifts inside a combo group can share or update per tick; distinguish repeatCount!
      const repeat = payload.repeatCount ?? 1;
      return `gift:${String(msgId)}:${String(payload.groupId ?? '')}:${repeat}`;
    }
    return `${eventType}:${String(msgId)}`;
  }
  return `${eventType}:${fallbackKey}`;
}

export function extractDocumentedGiftUnitValue(
  giftObj: {
    giftId?: string | number;
    gift?: { id?: string | number; diamondCount?: number };
    giftDetails?: { diamondCount?: number };
    extendedGiftInfo?: { diamond_count?: number };
    diamondCount?: number;
  },
  availableGifts?: Record<string, RoomGiftInfo> | RoomGiftInfo[] | Map<number | string, RoomGiftInfo>
): number | null {
  const candidates: Array<number | string | undefined> = [
    giftObj.gift?.diamondCount,
    giftObj.giftDetails?.diamondCount,
    giftObj.extendedGiftInfo?.diamond_count,
    giftObj.diamondCount,
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return Math.round(val);
    }
    if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
      const parsed = Number.parseInt(val.trim(), 10);
      if (parsed > 0) return parsed;
    }
  }

  // Fallback to documented gift catalog fetched from TikTok Webcast availableGifts
  const giftId = giftObj.giftId ?? giftObj.gift?.id;
  if (giftId !== undefined && availableGifts) {
    let catalogEntry: RoomGiftInfo | undefined;
    if (availableGifts instanceof Map) {
      catalogEntry = availableGifts.get(giftId) ?? availableGifts.get(Number(giftId)) ?? availableGifts.get(String(giftId));
    } else if (Array.isArray(availableGifts)) {
      catalogEntry = availableGifts.find((g) => String(g?.id) === String(giftId));
    } else if (typeof availableGifts === 'object') {
      catalogEntry = availableGifts[String(giftId)];
    }
    const catalogDiamonds = (catalogEntry as { diamond_count?: number; diamondCount?: number } | undefined)?.diamond_count ??
      (catalogEntry as { diamond_count?: number; diamondCount?: number } | undefined)?.diamondCount;
    if (typeof catalogDiamonds === 'number' && Number.isFinite(catalogDiamonds) && catalogDiamonds > 0) {
      return Math.round(catalogDiamonds);
    }
  }

  return null;
}

export function normalizeChatEvent(
  data: {
    common?: { msgId?: string | number | bigint };
    user?: RawTikTokUser;
    uniqueId?: string;
    nickname?: string;
    contentLanguage?: string;
    profilePictureUrl?: string;
    comment?: string;
    content?: string;
  },
  roomId: string | null
): {
  normalized: TikTokNormalizedEvent;
  avatarUrl: string | null;
  bio: string | null;
  regionHint: string | null;
  languageHint: string | null;
} | null {
  const rawContent =
    typeof data.content === 'string' && data.content.trim()
      ? data.content
      : typeof data.comment === 'string'
        ? data.comment
        : '';
  const text = rawContent.trim();
  if (!text) return null;

  const idInfo = extractUserIdentity(data.user, data, 'tiktok_viewer');
  const eventId = buildEventDedupId('chat', data, `${idInfo.username}:${text}:${Date.now()}`);

  return {
    normalized: {
      id: eventId,
      type: 'chat',
      username: idInfo.username,
      displayName: idInfo.displayName,
      giftValue: null,
      text,
      timestamp: new Date().toISOString(),
      roomId,
    },
    avatarUrl: idInfo.avatarUrl,
    bio: idInfo.bio,
    regionHint: idInfo.regionHint,
    languageHint: data.contentLanguage ?? null,
  };
}

export function normalizeGiftEvent(
  data: {
    common?: { msgId?: string | number | bigint };
    user?: RawTikTokUser;
    uniqueId?: string;
    nickname?: string;
    profilePictureUrl?: string;
    giftId?: string | number;
    groupId?: string | number;
    repeatCount?: number;
    repeatEnd?: boolean | number;
    gift?: {
      id?: string | number;
      name?: string;
      diamondCount?: number;
      type?: number;
      combo?: boolean;
      gift_type?: number;
    };
    giftDetails?: { diamondCount?: number; giftName?: string; giftType?: number };
    extendedGiftInfo?: { diamond_count?: number; name?: string; type?: number };
    diamondCount?: number;
    giftName?: string;
  },
  roomId: string | null,
  availableGifts?: Record<string, RoomGiftInfo> | RoomGiftInfo[] | Map<number | string, RoomGiftInfo>
): {
  normalized: TikTokNormalizedEvent;
  unitValue: number | null;
  repeatCount: number;
  isStreakable: boolean;
  repeatEnd: boolean;
  streakKey: string;
  avatarUrl: string | null;
  bio: string | null;
  regionHint: string | null;
} {
  const idInfo = extractUserIdentity(data.user, data, 'tiktok_gifter');
  const giftName =
    data.gift?.name ||
    data.giftDetails?.giftName ||
    data.extendedGiftInfo?.name ||
    data.giftName ||
    'TikTok Gift';
  const unitValue = extractDocumentedGiftUnitValue(data, availableGifts);
  const repeatCount = Math.max(1, Number(data.repeatCount ?? 1) || 1);
  const giftType =
    data.gift?.type ??
    data.giftDetails?.giftType ??
    data.extendedGiftInfo?.type ??
    data.gift?.gift_type;
  const isStreakable = giftType === 1 || data.gift?.combo === true;
  const repeatEnd = Boolean(data.repeatEnd);
  const streakKey = `${idInfo.username.toLowerCase()}:${data.giftId ?? data.gift?.id ?? giftName}:${data.groupId ?? ''}`;
  const eventId = buildEventDedupId('gift', data, `${streakKey}:${repeatCount}:${repeatEnd ? 'end' : 'step'}`);

  return {
    normalized: {
      id: eventId,
      type: 'gift',
      username: idInfo.username,
      displayName: idInfo.displayName,
      giftName: String(giftName).trim() || 'TikTok Gift',
      giftQuantity: repeatCount,
      giftValue: unitValue !== null ? unitValue * repeatCount : null,
      timestamp: new Date().toISOString(),
      roomId,
    },
    unitValue,
    repeatCount,
    isStreakable,
    repeatEnd,
    streakKey,
    avatarUrl: idInfo.avatarUrl,
    bio: idInfo.bio,
    regionHint: idInfo.regionHint,
  };
}

export function normalizeSimpleEvent(
  type: 'like' | 'follow' | 'share' | 'member',
  data: {
    common?: { msgId?: string | number | bigint };
    user?: RawTikTokUser;
    uniqueId?: string;
    nickname?: string;
    profilePictureUrl?: string;
    likeCount?: number;
    totalLikeCount?: number;
  },
  roomId: string | null
): TikTokNormalizedEvent {
  const idInfo = extractUserIdentity(data.user, data, 'tiktok_viewer');
  const likeCount = typeof data.likeCount === 'number' ? Math.max(1, data.likeCount) : undefined;
  const eventId = buildEventDedupId(type, data, `${idInfo.username}:${likeCount ?? ''}:${Date.now()}`);
  return {
    id: eventId,
    type,
    username: idInfo.username,
    displayName: idInfo.displayName,
    giftValue: null,
    likeCount,
    timestamp: new Date().toISOString(),
    roomId,
  };
}

export {
  AlreadyConnectedError,
  AlreadyConnectingError,
  ControlEvent,
  InvalidUniqueIdError,
  SignatureRateLimitError,
  TikTokLiveConnection,
  UserOfflineError,
  WebcastEvent,
};
