import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type express from 'express';
import type { TikTokAuthorizedAccount } from '../types/auction.ts';

export const OAUTH_STATE_COOKIE_NAME = 'tiktok_oauth_state_nonce';
export const OAUTH_SESSION_COOKIE_NAME = 'tiktok_oauth_session';

const MAX_PENDING_STATES = 1000;
const PENDING_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_OAUTH_SESSIONS = 5000;
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingTikTokOAuthState {
  nonceHash: Buffer;
  roomId: string;
  codeVerifier?: string;
  createdAt: number;
  expiresAt: number;
}

export interface ServerTikTokOAuthSession {
  sessionId: string;
  roomId: string;
  openId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  refreshExpiresAt: number | null;
  scopes: string[];
  account: TikTokAuthorizedAccount;
  createdAt: number;
}

const g = globalThis as unknown as {
  __tiktokPendingStates?: Map<string, PendingTikTokOAuthState>;
  __tiktokOAuthSessions?: Map<string, ServerTikTokOAuthSession>;
};

const pendingStates: Map<string, PendingTikTokOAuthState> =
  g.__tiktokPendingStates ?? (g.__tiktokPendingStates = new Map());

const oauthSessions: Map<string, ServerTikTokOAuthSession> =
  g.__tiktokOAuthSessions ?? (g.__tiktokOAuthSessions = new Map());

export function clearAllTikTokOAuthStores(): void {
  pendingStates.clear();
  oauthSessions.clear();
}

function cleanEnvValue(raw: string | undefined): string {
  let val = (raw ?? '').trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  if (
    !val ||
    val === 'MY_APP_URL' ||
    val === 'MY_TIKTOK_CLIENT_KEY' ||
    val === 'MY_TIKTOK_CLIENT_SECRET'
  ) {
    return '';
  }
  return val;
}

export interface TikTokOAuthConfig {
  configured: boolean;
  clientKey: string;
  clientSecret: string;
  scopes: string;
  pkceEnabled: boolean;
}

export function getTikTokOAuthConfig(): TikTokOAuthConfig {
  const clientKey = cleanEnvValue(process.env.TIKTOK_CLIENT_KEY);
  const clientSecret = cleanEnvValue(process.env.TIKTOK_CLIENT_SECRET);
  const rawScopes = cleanEnvValue(process.env.TIKTOK_OAUTH_SCOPES) || 'user.info.basic,user.info.profile';
  const scopes = rawScopes
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(',');
  const pkceRaw = cleanEnvValue(process.env.TIKTOK_OAUTH_PKCE).toLowerCase();
  const pkceEnabled = pkceRaw === 'true' || pkceRaw === '1';

  return {
    configured: Boolean(clientKey && clientSecret),
    clientKey,
    clientSecret,
    scopes: scopes || 'user.info.basic,user.info.profile',
    pkceEnabled,
  };
}

export function isHttpsOAuthRequest(req: http.IncomingMessage): boolean {
  const tls = Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
  if (tls) return true;
  const xfp = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (xfp) return xfp === 'https';
  const origin = String(req.headers.origin ?? '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  if (origin.startsWith('http://')) return false;
  const rawHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1')) return false;
  if (rawHost) return true;
  const appUrl = cleanEnvValue(process.env.APP_URL);
  return appUrl.startsWith('https://');
}

export function getAppBaseUrl(req?: http.IncomingMessage): string {
  if (req) {
    const rawHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
      .split(',')[0]
      .trim();
    if (rawHost) {
      return `${isHttpsOAuthRequest(req) ? 'https' : 'http'}://${rawHost}`;
    }
  }

  const envUrl = cleanEnvValue(process.env.APP_URL);
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to localhost fallback
    }
  }

  return 'http://localhost:3000';
}

export function getTikTokRedirectUri(req?: http.IncomingMessage): string {
  return `${getAppBaseUrl(req)}/auth/callback`;
}

export function isAllowedOAuthOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') {
    return false;
  }
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const expectedOrigin = getAppBaseUrl(req);
  try {
    return originUrl.origin === new URL(expectedOrigin).origin;
  } catch {
    return false;
  }
}

export function appendTikTokOAuthCookie(
  req: http.IncomingMessage,
  res: express.Response,
  name: string,
  value: string,
  options: { path: string; maxAgeSec: number }
): void {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSec))}`,
  ];
  // Never add Partitioned to OAuth cookies so cross-site top-level popup redirects carry state_nonce back cleanly
  if (isHttpsOAuthRequest(req)) {
    attrs.push('Secure', 'SameSite=None');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearTikTokOAuthCookie(
  req: http.IncomingMessage,
  res: express.Response,
  name: string,
  path: string
): void {
  appendTikTokOAuthCookie(req, res, name, '', { path, maxAgeSec: 0 });
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function generatePkceCodeVerifier(length = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

export function computeTikTokCodeChallenge(verifier: string): string {
  // TikTok Login Kit PKCE uses lowercase hex-encoded SHA-256 of code_verifier
  return crypto.createHash('sha256').update(verifier, 'utf8').digest('hex');
}

function prunePendingStates(now = Date.now()): void {
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) {
      pendingStates.delete(key);
    }
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
}

export function createTikTokOAuthState(options: {
  roomId: string;
  usePkce?: boolean;
}): {
  state: string;
  nonce: string;
  codeChallenge?: string;
} {
  const now = Date.now();
  prunePendingStates(now);

  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');
  const codeVerifier = options.usePkce ? generatePkceCodeVerifier(64) : undefined;
  const codeChallenge = codeVerifier ? computeTikTokCodeChallenge(codeVerifier) : undefined;

  pendingStates.set(state, {
    nonceHash: sha256Buffer(nonce),
    roomId: options.roomId,
    ...(codeVerifier ? { codeVerifier } : {}),
    createdAt: now,
    expiresAt: now + PENDING_STATE_TTL_MS,
  });

  return {
    state,
    nonce,
    ...(codeChallenge ? { codeChallenge } : {}),
  };
}

export function consumeTikTokOAuthState(
  state: string | undefined | null,
  cookieNonce: string | undefined | null
):
  | { ok: true; roomId: string; codeVerifier?: string }
  | { ok: false; error: string; roomId?: string } {
  const cleanState = typeof state === 'string' ? state.trim() : '';
  const cleanNonce = typeof cookieNonce === 'string' ? cookieNonce.trim() : '';

  if (!cleanState) {
    return { ok: false, error: 'Missing OAuth state parameter.' };
  }

  const record = pendingStates.get(cleanState);
  // Single-use delete regardless of verification outcome
  pendingStates.delete(cleanState);

  if (!record) {
    return { ok: false, error: 'OAuth state is invalid, expired, or already used.' };
  }

  if (record.expiresAt <= Date.now()) {
    return { ok: false, error: 'Authorization session expired. Please try connecting again.', roomId: record.roomId };
  }

  if (!cleanNonce) {
    return { ok: false, error: 'Missing browser OAuth verification cookie. Ensure cookies are allowed and retry.', roomId: record.roomId };
  }

  const candidateHash = sha256Buffer(cleanNonce);
  if (
    candidateHash.length !== record.nonceHash.length ||
    !crypto.timingSafeEqual(candidateHash, record.nonceHash)
  ) {
    return { ok: false, error: 'OAuth browser session verification mismatch.', roomId: record.roomId };
  }

  return {
    ok: true,
    roomId: record.roomId,
    ...(record.codeVerifier ? { codeVerifier: record.codeVerifier } : {}),
  };
}

export function buildTikTokAuthorizeUrl(params: {
  clientKey: string;
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge?: string;
}): string {
  const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
  url.searchParams.set('client_key', params.clientKey);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', params.scope);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('state', params.state);
  if (params.codeChallenge) {
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

export interface TikTokTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  refreshExpiresIn: number | null;
  openId: string;
  scopes: string[];
  tokenType: string;
}

export async function exchangeTikTokCodeForToken(
  params: {
    clientKey: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
    codeVerifier?: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<TikTokTokenResponse> {
  const body = new URLSearchParams({
    client_key: params.clientKey,
    client_secret: params.clientSecret,
    code: params.code,
    grant_type: 'authorization_code',
    redirect_uri: params.redirectUri,
  });
  if (params.codeVerifier) {
    body.set('code_verifier', params.codeVerifier);
  }

  const res = await fetchImpl('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cache-Control': 'no-cache',
    },
    body: body.toString(),
  });

  const json = (await res.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    refresh_expires_in?: number;
    open_id?: string;
    scope?: string;
    token_type?: string;
    error?: string;
    error_description?: string;
    data?: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      refresh_expires_in?: number;
      open_id?: string;
      scope?: string;
      token_type?: string;
    };
  } | null;

  const payload = json?.access_token ? json : json?.data;
  const errCode = json?.error;
  const errDesc = json?.error_description;

  if (!res.ok || errCode || !payload?.access_token) {
    const safeDetail = errDesc || errCode || `HTTP ${res.status}`;
    throw new Error(`TikTok token exchange failed: ${safeDetail}`);
  }

  const scopes = String(payload.scope ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    accessToken: String(payload.access_token),
    refreshToken: payload.refresh_token ? String(payload.refresh_token) : null,
    expiresIn: Math.max(60, Number(payload.expires_in) || 86400),
    refreshExpiresIn:
      typeof payload.refresh_expires_in === 'number' && payload.refresh_expires_in > 0
        ? payload.refresh_expires_in
        : null,
    openId: String(payload.open_id ?? ''),
    scopes,
    tokenType: String(payload.token_type ?? 'Bearer'),
  };
}

function sanitizeSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchTikTokUserInfo(
  accessToken: string,
  options: { openIdFallback?: string; scopes?: string[] } = {},
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<TikTokAuthorizedAccount> {
  const fullFields = 'open_id,union_id,avatar_url,display_name,username,is_verified,profile_deep_link';
  const basicFields = 'open_id,union_id,avatar_url,display_name';

  const requestUserFields = async (fields: string) => {
    const url = `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    const json = (await res.json().catch(() => null)) as {
      data?: {
        user?: {
          open_id?: string;
          union_id?: string;
          avatar_url?: string;
          display_name?: string;
          username?: string;
          is_verified?: boolean;
          profile_deep_link?: string;
        };
      };
      error?: {
        code?: string;
        message?: string;
      };
    } | null;
    return { res, json };
  };

  let { res, json } = await requestUserFields(fullFields);
  const firstErrCode = String(json?.error?.code ?? '').toLowerCase();
  const shouldFallbackToBasic =
    (!res.ok || (firstErrCode && firstErrCode !== 'ok')) &&
    (res.status === 400 ||
      res.status === 401 ||
      res.status === 403 ||
      firstErrCode.includes('scope') ||
      firstErrCode.includes('permission') ||
      firstErrCode.includes('invalid_params'));

  if (shouldFallbackToBasic) {
    const basicResult = await requestUserFields(basicFields);
    res = basicResult.res;
    json = basicResult.json;
  }

  const errCode = String(json?.error?.code ?? '').toLowerCase();
  if (!res.ok || (errCode && errCode !== 'ok')) {
    const detail = json?.error?.message || json?.error?.code || `HTTP ${res.status}`;
    throw new Error(`TikTok user identity check failed: ${detail}`);
  }

  const user = json?.data?.user;
  const openId = String(user?.open_id || options.openIdFallback || '').trim();
  if (!openId) {
    throw new Error('TikTok did not return a verified account open_id.');
  }

  const cleanUsername = user?.username ? String(user.username).replace(/^@+/, '').trim() : null;
  const displayName =
    (user?.display_name ? String(user.display_name).trim() : '') ||
    (cleanUsername ? `@${cleanUsername}` : 'TikTok Creator');

  return {
    openId,
    unionId: user?.union_id ? String(user.union_id).trim() : null,
    username: cleanUsername || null,
    displayName,
    avatarUrl: sanitizeSafeHttpsUrl(user?.avatar_url),
    profileDeepLink: sanitizeSafeHttpsUrl(user?.profile_deep_link),
    isVerified: Boolean(user?.is_verified),
    scopes: options.scopes ?? [],
    connectedAtIso: new Date().toISOString(),
  };
}

export async function revokeTikTokToken(
  params: {
    clientKey: string;
    clientSecret: string;
    token: string;
  },
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<void> {
  try {
    const body = new URLSearchParams({
      client_key: params.clientKey,
      client_secret: params.clientSecret,
      token: params.token,
    });
    await fetchImpl('https://open.tiktokapis.com/v2/oauth/revoke/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
  } catch {
    // Best-effort token revocation
  }
}

function pruneOAuthSessions(now = Date.now()): void {
  for (const [id, sess] of oauthSessions.entries()) {
    if (sess.expiresAt <= now) {
      oauthSessions.delete(id);
    }
  }
  while (oauthSessions.size >= MAX_OAUTH_SESSIONS) {
    const oldest = oauthSessions.keys().next().value;
    if (!oldest) break;
    oauthSessions.delete(oldest);
  }
}

export function createTikTokOAuthSession(input: {
  roomId: string;
  token: TikTokTokenResponse;
  account: TikTokAuthorizedAccount;
}): ServerTikTokOAuthSession {
  const now = Date.now();
  pruneOAuthSessions(now);

  const sessionId = crypto.randomBytes(32).toString('base64url');
  const ttlMs = Math.min(DEFAULT_SESSION_TTL_MS, Math.max(60_000, input.token.expiresIn * 1000));
  const record: ServerTikTokOAuthSession = {
    sessionId,
    roomId: input.roomId,
    openId: input.account.openId,
    accessToken: input.token.accessToken,
    refreshToken: input.token.refreshToken,
    expiresAt: now + ttlMs,
    refreshExpiresAt: input.token.refreshExpiresIn
      ? now + input.token.refreshExpiresIn * 1000
      : null,
    scopes: input.token.scopes,
    account: input.account,
    createdAt: now,
  };
  oauthSessions.set(sessionId, record);
  return record;
}

export function getTikTokOAuthSession(sessionId: string | undefined | null): ServerTikTokOAuthSession | null {
  const clean = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!clean) return null;
  const found = oauthSessions.get(clean);
  if (!found) return null;
  if (found.expiresAt <= Date.now()) {
    oauthSessions.delete(clean);
    return null;
  }
  return found;
}

export function deleteTikTokOAuthSession(sessionId: string | undefined | null): ServerTikTokOAuthSession | null {
  const clean = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!clean) return null;
  const found = oauthSessions.get(clean) ?? null;
  oauthSessions.delete(clean);
  return found;
}

export function clearTikTokOAuthSessionsForRoom(roomId: string): ServerTikTokOAuthSession[] {
  const removed: ServerTikTokOAuthSession[] = [];
  for (const [id, sess] of oauthSessions.entries()) {
    if (sess.roomId === roomId) {
      removed.push(sess);
      oauthSessions.delete(id);
    }
  }
  return removed;
}

export function renderOAuthCallbackHtml(options: {
  success: boolean;
  roomId?: string;
  account?: TikTokAuthorizedAccount | null;
  errorMessage?: string;
}): string {
  const payload = options.success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        roomId: options.roomId ?? 'main',
        account: options.account ?? null,
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        roomId: options.roomId ?? 'main',
        error: options.errorMessage ?? 'TikTok authorization failed.',
      };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const title = options.success ? 'TikTok Account Connected' : 'TikTok Authorization Failed';
  const heading = options.success ? 'TikTok Account Connected' : 'Authorization Failed';
  const bodyText = options.success
    ? `Verified ${options.account?.username ? `@${options.account.username}` : options.account?.displayName ?? 'your TikTok account'}. You can return to KENTOK V3.`
    : options.errorMessage ?? 'Authorization was cancelled or could not be verified.';

  const safeHeadingHtml = heading.replace(/[<>&"]/g, '');
  const safeBodyHtml = bodyText.replace(/[<>&"]/g, (ch) => {
    switch (ch) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case '"':
        return '&quot;';
      default:
        return ch;
    }
  });

  const safeRoomParam = encodeURIComponent(
    (options.roomId ?? 'main').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'main'
  );
  const returnHref = `/?room=${safeRoomParam}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      background: #050509;
      color: #f5f3ff;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      max-width: 400px;
      width: 100%;
      border-radius: 18px;
      border: 1px solid ${options.success ? 'rgba(52, 211, 153, 0.45)' : 'rgba(248, 113, 113, 0.45)'};
      background: #0d0b18;
      padding: 24px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.7);
      text-align: center;
    }
    .badge {
      display: inline-block;
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      background: ${options.success ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.16)'};
      color: ${options.success ? '#6ee7b7' : '#fca5a5'};
      margin-bottom: 12px;
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 800; }
    p { margin: 0 0 18px; font-size: 13px; line-height: 1.5; color: #c4b5fd; }
    .actions {
      display: flex;
      gap: 10px;
      justify-content: center;
      flex-wrap: wrap;
    }
    button, a.btn-link {
      border: 0;
      border-radius: 12px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      color: #ffffff;
      text-decoration: none;
      background: linear-gradient(90deg, #9333ea, #7c3aed);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    a.btn-link.secondary {
      background: rgba(168, 85, 247, 0.16);
      border: 1px solid rgba(192, 132, 252, 0.35);
      color: #e9d5ff;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${options.success ? 'Account Connected' : 'Connection Failed'}</div>
    <h1>${safeHeadingHtml}</h1>
    <p>${safeBodyHtml}</p>
    <div class="actions">
      <button type="button" onclick="window.close()">Close Window</button>
      <a class="btn-link secondary" href="${returnHref}">Return to KENTOK V3</a>
    </div>
  </div>
  <script>
    (function () {
      var payload = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
        }
      } catch (e) {}
      setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, ${options.success ? 600 : 2500});
    })();
  </script>
</body>
</html>`;
}

const SAFE_VERIFICATION_FILENAME_RE = /^tiktok[A-Za-z0-9._-]{4,128}\.txt$/;

export function resolveTikTokVerificationText(
  rawFilename: string | undefined | null,
  publicDir?: string
): string | null {
  const filename = typeof rawFilename === 'string' ? path.basename(rawFilename.trim()) : '';
  if (!filename || !SAFE_VERIFICATION_FILENAME_RE.test(filename)) {
    return null;
  }

  const rawFiles = cleanEnvValue(process.env.TIKTOK_SITE_VERIFICATION_FILE);
  const rawContents = cleanEnvValue(process.env.TIKTOK_SITE_VERIFICATION_CONTENT);

  if (rawFiles && rawContents) {
    const files = rawFiles.split(/[\s,;]+/).map((f) => path.basename(f.trim())).filter(Boolean);
    const contents = rawContents.split(/[;\n]+/).map((c) => c.trim()).filter(Boolean);
    const idx = files.findIndex((f) => f === filename);
    if (idx !== -1) {
      return contents[idx] ?? contents[0] ?? null;
    }
  } else if (rawContents && !rawFiles) {
    const entries = rawContents.split(/[;\n]+/).map((c) => c.trim()).filter(Boolean);
    for (const entry of entries) {
      const m = /^tiktok-developers-site-verification=([A-Za-z0-9._-]+)$/.exec(entry);
      if (m && filename === `tiktok${m[1]}.txt`) {
        return entry;
      }
    }
  }

  if (publicDir) {
    const candidates = [
      path.resolve(publicDir, filename),
      path.resolve(publicDir, '.well-known', filename),
    ];
    for (const candidate of candidates) {
      const normalizedPublic = path.resolve(publicDir);
      if (
        (candidate.startsWith(normalizedPublic + path.sep)) &&
        fs.existsSync(candidate)
      ) {
        try {
          const stat = fs.statSync(candidate);
          if (stat.isFile() && stat.size <= 16_384) {
            return fs.readFileSync(candidate, 'utf8').trim();
          }
        } catch {
          // Ignore file read errors
        }
      }
    }
  }

  return null;
}

export function renderPublicLegalPageHtml(kind: 'terms' | 'privacy', originUrl: string): string {
  const isTerms = kind === 'terms';
  const title = isTerms ? 'Terms of Service — KENSUI' : 'Privacy Policy — KENSUI';
  const badge = isTerms ? 'Terms of Service' : 'Privacy Policy';
  const safeOrigin = sanitizeSafeHttpsUrl(originUrl) ?? 'https://kensui.app';

  const sections = isTerms
    ? `
      <h2>1. Service Overview</h2>
      <p>KENSUI provides live auction session management, countdown timers, bidder leaderboards, vouch tracking, OBS overlays, and optional TikTok Login Kit account verification for authorized creators and hosts.</p>
      <h2>2. Auction Rules &amp; Live Bidding</h2>
      <p>Auction timers, coin-based Snipe Delay rules, minimum bid thresholds, and winner lock results are controlled by the active stream host. All live bids and qualifying gifts are recorded in real time during active rounds.</p>
      <h2>3. TikTok Account Authorization</h2>
      <p>When you click <strong>Connect with TikTok</strong>, authentication is handled directly through TikTok's official OAuth Login Kit v2 flow. KENSUI never collects or stores your TikTok password.</p>
      <h2>4. Creator &amp; Host Responsibilities</h2>
      <p>Hosts are responsible for complying with TikTok Community Guidelines, TikTok Developer Terms, and applicable commerce rules when running live auctions or connecting eligible public LIVE streams.</p>
      <h2>5. Disconnection &amp; Termination</h2>
      <p>You may disconnect and revoke your TikTok authorization at any time using the <strong>Disconnect account</strong> button inside KENSUI or from your TikTok account security settings.</p>
    `
    : `
      <h2>1. Information We Access</h2>
      <p>When you authorize KENSUI via TikTok Login Kit, we only read basic profile fields permitted by your granted scopes (<code>user.info.basic</code> and optionally <code>user.info.profile</code>), such as your Open ID, display name, avatar URL, and verified handle.</p>
      <h2>2. How Credentials &amp; Tokens Are Protected</h2>
      <p>OAuth authorization codes are exchanged server-side using KENSUI's protected server credentials. Access tokens are retained only in server memory for your active session and are never exposed to client scripts or third parties.</p>
      <h2>3. Public LIVE Stream Events</h2>
      <p>When you connect a public TikTok LIVE room, KENSUI processes real-time public comments, gifts, and viewer counts solely to update your active auction leaderboard, timer, vouch counter, and OBS overlay.</p>
      <h2>4. Session Cookies &amp; Local Storage</h2>
      <p>KENSUI uses strictly necessary session cookies and browser storage to maintain host authentication and overlay preferences. No third-party advertising trackers are used.</p>
      <h2>5. Data Deletion &amp; Revocation</h2>
      <p>Clicking <strong>Disconnect account</strong> immediately deletes your server-side OAuth session and requests token revocation from TikTok's revocation endpoint.</p>
    `;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      background: #050509;
      color: #f5f3ff;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 32px 18px;
      line-height: 1.6;
    }
    main {
      max-width: 720px;
      margin: 0 auto;
      background: #0b0a14;
      border: 1px solid rgba(168, 85, 247, 0.35);
      border-radius: 20px;
      padding: 28px 26px;
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.7);
    }
    .badge {
      display: inline-block;
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      background: rgba(168, 85, 247, 0.16);
      color: #d8b4fe;
      margin-bottom: 10px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; font-weight: 800; color: #ffffff; }
    .meta { margin: 0 0 22px; font-size: 12px; color: #a78bfa; word-break: break-word; }
    h2 { margin: 20px 0 6px; font-size: 15px; font-weight: 700; color: #e9d5ff; }
    p { margin: 0 0 10px; font-size: 14px; color: #cbd5e1; }
    code { background: rgba(168, 85, 247, 0.14); padding: 1px 6px; border-radius: 6px; color: #f5d0fe; }
    footer {
      margin-top: 26px;
      padding-top: 16px;
      border-top: 1px solid rgba(168, 85, 247, 0.22);
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-size: 13px;
    }
    a { color: #c084fc; text-decoration: none; font-weight: 600; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <main>
    <div class="badge">${badge}</div>
    <h1>KENSUI</h1>
    <div class="meta">Effective Date: December 14, 2026 · Service URL: ${safeOrigin}</div>
    ${sections}
    <footer>
      <a href="/">Back to KENSUI</a>
      <a href="/terms">Terms of Service</a>
      <a href="/privacy">Privacy Policy</a>
    </footer>
  </main>
</body>
</html>`;
}
