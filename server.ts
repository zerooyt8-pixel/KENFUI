import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_GIFT_EXTENSION_TIERS,
  DEFAULT_SETTINGS,
  INITIAL_COMMENTS,
  INITIAL_SLOTS,
  INITIAL_VOUCHES,
  INITIAL_WINNERS,
} from './src/data/seedData.ts';
import {
  classifyTikTokError,
  clearTikTokProbeCaches,
  ControlEvent,
  createConnectorInstance,
  createDiagnosticSkeleton,
  getConfiguredSignApiKey,
  normalizeChatEvent,
  normalizeGiftEvent,
  normalizeSimpleEvent,
  probeTikTokRoomResolution,
  resolveTikTokTargetInput,
  setDiagnosticStage,
  type TikTokLiveConnection,
  UserOfflineError,
  WebcastEvent,
} from './src/server/tiktokAdapter.ts';
import {
  appendTikTokOAuthCookie,
  buildTikTokAuthorizeUrl,
  clearTikTokOAuthCookie,
  clearTikTokOAuthSessionsForRoom,
  consumeTikTokOAuthState,
  createTikTokOAuthSession,
  createTikTokOAuthState,
  deleteTikTokOAuthSession,
  exchangeTikTokCodeForToken,
  fetchTikTokUserInfo,
  getAppBaseUrl,
  getTikTokOAuthConfig,
  getTikTokOAuthSession,
  getTikTokRedirectUri,
  isAllowedOAuthOrigin,
  OAUTH_SESSION_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  renderOAuthCallbackHtml,
  renderPublicLegalPageHtml,
  resolveTikTokVerificationText,
  revokeTikTokToken,
} from './src/server/tiktokOAuth.ts';
import type {
  AccessKeyDuration,
  AccessKeyRecord,
  AccessRole,
  AccessStatus,
  AuctionSlot,
  BlockedDeviceRecord,
  BlockedTikTokUser,
  GiftExtensionTier,
  LiveComment,
  RoomStateSnapshot,
  SecurityEventRecord,
  StreamSettings,
  TikTokConnectionMethod,
  TikTokConnectionStatus,
  TikTokDiagnosticStage,
  TikTokNormalizedEvent,
  TrackedDeviceRecord,
  VouchRecord,
  WinnerRecord,
} from './src/types/auction.ts';
import {
  applyCommentToSlot,
  applyGiftToSlot,
  computeSnipeSecondsLeft,
  createAutoVouchForWinner,
  detectForeignBidder,
  detectRealVouchComment,
  detectTopTie,
  evaluateGiftQualification,
  getGiftTimeBonusSeconds,
  getNextQueuedSlotId,
  getTopBidders,
  isSnipePhaseActive,
  lockSlotWinner,
  pickRandomThankYouMessage,
  pickRandomVouchTemplate,
  resolveCoinSnipeDelayUpdate,
  resolveEffectiveGiftValue,
  stripBidderFromSlot,
  THANK_YOU_VOUCH_MESSAGES,
} from './src/utils/auctionLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const DATA_ROOT = process.env.KENTOK_DATA_DIR
  ? path.resolve(process.env.KENTOK_DATA_DIR)
  : path.resolve(__dirname, 'data');
const DATA_DIR = path.resolve(DATA_ROOT, 'rooms');
const ACCESS_KEYS_FILE = path.resolve(DATA_ROOT, 'access-keys.json');
const RUNTIME_SECRET_FILE = path.resolve(DATA_ROOT, '.runtime-secret');
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const MAX_ACTIVE_ROOMS = 250;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Load or generate a cryptographically random runtime secret persisted server-side (never hardcoded)
function loadOrCreateRuntimeSecret(): Buffer {
  try {
    if (fs.existsSync(RUNTIME_SECRET_FILE)) {
      const hex = fs.readFileSync(RUNTIME_SECRET_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
  } catch {
    // Generate fresh secret below
  }
  const generated = crypto.randomBytes(32);
  try {
    fs.writeFileSync(RUNTIME_SECRET_FILE, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore disk write failure on read-only FS
  }
  return generated;
}

const RUNTIME_SECRET = loadOrCreateRuntimeSecret();
const SESSION_SECRET = process.env.KENTOK_SESSION_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.KENTOK_SESSION_SECRET.trim()).digest()
  : RUNTIME_SECRET;
const GLOBAL_KEY_SECRET =
  process.env.KENTOK_KEY_SECRET?.trim() || RUNTIME_SECRET.toString('hex');

// SHA-256 hash of retired legacy default passcode so it cannot be reused on setup
const RETIRED_LEGACY_PASSCODE_SHA256 =
  'baeff8258e375fd8c56d70a98fb42e55c550ae422be6194a9f7369de50fb95e8';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function getEnvOwnerMasterKey(): string {
  let val = (process.env.KENTOK_OWNER_PASSWORD ?? '').trim();
  if (val.toUpperCase().startsWith('KENTOK_OWNER_PASSWORD=')) {
    val = val.slice('KENTOK_OWNER_PASSWORD='.length).trim();
  }
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  if (!val || val === 'MY_KENTOK_OWNER_PASSWORD') return '';
  return val;
}

const KEY_DURATION_MS: Record<AccessKeyDuration, number | null> = {
  '1d': 1 * 24 * 60 * 60 * 1000,
  '3d': 3 * 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '15d': 15 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  lifetime: null,
};

const TAG_TO_DURATION: Record<string, AccessKeyDuration> = {
  '1D': '1d',
  '3D': '3d',
  '7D': '7d',
  '15D': '15d',
  '30D': '30d',
  LIFE: 'lifetime',
};

const DURATION_TO_TAG: Record<AccessKeyDuration, string> = {
  '1d': '1D',
  '3d': '3D',
  '7d': '7D',
  '15d': '15D',
  '30d': '30D',
  lifetime: 'LIFE',
};

interface OwnerAuthRecord {
  salt: string;
  passwordHash: string;
  claimedAt: number;
}

interface ActiveSessionRecord {
  sessionId: string;
  role: 'owner' | 'key';
  uaHash: string;
  deviceHash: string;
  assignedRoomId: string;
  epoch: number;
  keyCode?: string;
  keyId?: string;
  expiresAt: number | null;
  createdAt: number;
  lastSeenAt: number;
}

interface AccessPolicyStore {
  keylessEnabled: boolean;
  keys: AccessKeyRecord[];
  revokedCodes?: string[];
  keyDevices?: Record<string, string[]>;
  keyTrialUsed?: Record<string, number>;
  activeSessions?: ActiveSessionRecord[];
  ownerAuth?: OwnerAuthRecord | null;
  sessionEpoch?: number;
  trackedDevices?: TrackedDeviceRecord[];
  blockedDevices?: BlockedDeviceRecord[];
  securityEvents?: SecurityEventRecord[];
}

function loadAccessPolicy(): AccessPolicyStore {
  try {
    if (fs.existsSync(ACCESS_KEYS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ACCESS_KEYS_FILE, 'utf8')) as Partial<AccessPolicyStore>;
      const rawDevices =
        parsed.keyDevices && typeof parsed.keyDevices === 'object' ? parsed.keyDevices : {};
      const keyDevices: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(rawDevices)) {
        if (Array.isArray(v)) {
          keyDevices[k.toUpperCase()] = v.map((d) => String(d).trim()).filter(Boolean).slice(0, 100);
        }
      }
      const rawTrialUsed =
        parsed.keyTrialUsed && typeof parsed.keyTrialUsed === 'object' ? parsed.keyTrialUsed : {};
      const keyTrialUsed: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawTrialUsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          keyTrialUsed[k.toUpperCase()] = Math.floor(v);
        }
      }
      const ownerAuth =
        parsed.ownerAuth &&
        typeof parsed.ownerAuth.salt === 'string' &&
        typeof parsed.ownerAuth.passwordHash === 'string' &&
        parsed.ownerAuth.salt.length >= 16 &&
        parsed.ownerAuth.passwordHash.length >= 64
          ? {
              salt: parsed.ownerAuth.salt,
              passwordHash: parsed.ownerAuth.passwordHash,
              claimedAt: Number(parsed.ownerAuth.claimedAt) || Date.now(),
            }
          : null;
      const now = Date.now();
      const activeSessions = Array.isArray(parsed.activeSessions)
        ? parsed.activeSessions
            .filter(
              (s): s is ActiveSessionRecord =>
                Boolean(s) &&
                typeof s.sessionId === 'string' &&
                (s.role === 'owner' || s.role === 'key') &&
                typeof s.uaHash === 'string' &&
                typeof s.assignedRoomId === 'string' &&
                (s.expiresAt === null || (typeof s.expiresAt === 'number' && s.expiresAt > now))
            )
            .slice(0, 500)
        : [];
      return {
        keylessEnabled: false,
        keys: Array.isArray(parsed.keys) ? parsed.keys : [],
        revokedCodes: Array.isArray(parsed.revokedCodes)
          ? parsed.revokedCodes.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
          : [],
        keyDevices,
        keyTrialUsed,
        activeSessions,
        ownerAuth,
        sessionEpoch:
          typeof parsed.sessionEpoch === 'number' && parsed.sessionEpoch >= 1
            ? Math.floor(parsed.sessionEpoch)
            : 1,
        trackedDevices: Array.isArray(parsed.trackedDevices) ? parsed.trackedDevices.slice(0, 200) : [],
        blockedDevices: Array.isArray(parsed.blockedDevices) ? parsed.blockedDevices.slice(0, 500) : [],
        securityEvents: Array.isArray(parsed.securityEvents) ? parsed.securityEvents.slice(0, 150) : [],
      };
    }
  } catch {
    // Fall back to default policy
  }
  return {
    keylessEnabled: false,
    keys: [],
    revokedCodes: [],
    keyDevices: {},
    keyTrialUsed: {},
    activeSessions: [],
    ownerAuth: null,
    sessionEpoch: 1,
    trackedDevices: [],
    blockedDevices: [],
    securityEvents: [],
  };
}

let accessPolicy: AccessPolicyStore = loadAccessPolicy();

function saveAccessPolicy(): void {
  try {
    accessPolicy.keylessEnabled = false;
    fs.writeFileSync(ACCESS_KEYS_FILE, JSON.stringify(accessPolicy, null, 2), 'utf8');
  } catch {
    // Ignore disk write failures
  }
}

function isOwnerSetupRequired(): boolean {
  return !getEnvOwnerMasterKey() && !accessPolicy.ownerAuth;
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const macA = crypto.createHmac('sha256', SESSION_SECRET).update(a).digest();
  const macB = crypto.createHmac('sha256', SESSION_SECRET).update(b).digest();
  return crypto.timingSafeEqual(macA, macB);
}

function hashOwnerPassword(password: string): OwnerAuthRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash, claimedAt: Date.now() };
}

function verifyOwnerPassword(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;

  const envMaster = getEnvOwnerMasterKey();
  if (envMaster) {
    return timingSafeEqualStrings(trimmed, envMaster);
  }

  const stored = accessPolicy.ownerAuth;
  if (!stored) return false;

  try {
    const derived = crypto.scryptSync(trimmed, stored.salt, 64);
    const expected = Buffer.from(stored.passwordHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function isRetiredLegacyPassword(candidate: string): boolean {
  const normalized = candidate.trim().toLowerCase();
  return sha256Hex(normalized) === RETIRED_LEGACY_PASSCODE_SHA256;
}

// Sliding-window rate limiter for auth & API brute-force protection
interface RateBucket {
  count: number;
  resetAt: number;
}

const authFailBuckets = new Map<string, RateBucket>();
const apiRateBuckets = new Map<string, RateBucket>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 8;
const API_WINDOW_MS = 60 * 1000;
const API_MAX_REQUESTS = 180;

function checkAuthRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = authFailBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= AUTH_MAX_FAILURES) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const bucket = authFailBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    authFailBuckets.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    bucket.count += 1;
  }
  if (authFailBuckets.size > 5000) {
    for (const [k, v] of authFailBuckets.entries()) {
      if (v.resetAt <= now) authFailBuckets.delete(k);
    }
  }
}

function clearAuthFailures(ip: string): void {
  authFailBuckets.delete(ip);
}

function checkApiRateLimit(ip: string): boolean {
  const now = Date.now();
  const bucket = apiRateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    apiRateBuckets.set(ip, { count: 1, resetAt: now + API_WINDOW_MS });
    return true;
  }
  bucket.count += 1;
  if (apiRateBuckets.size > 5000) {
    for (const [k, v] of apiRateBuckets.entries()) {
      if (v.resetAt <= now) apiRateBuckets.delete(k);
    }
  }
  return bucket.count <= API_MAX_REQUESTS;
}

function getClientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return String(xff[0]).split(',')[0].trim();
  }
  return req.socket?.remoteAddress ?? '';
}

function computeServerDeviceId(req: http.IncomingMessage): string {
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] ?? '');
  const fp = crypto
    .createHmac('sha256', GLOBAL_KEY_SECRET)
    .update(`${ip}|${ua}`)
    .digest('hex')
    .slice(0, 20);
  return `srv:${fp}`;
}

function computeUaHash(req: http.IncomingMessage): string {
  const ua = String(req.headers['user-agent'] ?? '').trim();
  const fp = crypto
    .createHmac('sha256', GLOBAL_KEY_SECRET)
    .update(ua || 'empty-ua')
    .digest('hex')
    .slice(0, 20);
  return `ua:${fp}`;
}

const SESSION_COOKIE_NAME = 'kentok_session';

function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header || typeof header !== 'string') return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(rawVal);
    } catch {
      result[name] = rawVal;
    }
  }
  return result;
}

function isRequestHttps(req: http.IncomingMessage): boolean {
  const tls = Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
  if (tls) return true;
  const xfp = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
  if (xfp.includes('https')) return true;
  const origin = String(req.headers.origin ?? '').toLowerCase();
  return origin.startsWith('https://');
}

function setSessionCookie(
  req: http.IncomingMessage,
  res: express.Response,
  token: string,
  expiresAt?: number | null
): void {
  const now = Date.now();
  const maxAgeSec =
    typeof expiresAt === 'number' && expiresAt > now
      ? Math.max(60, Math.min(30 * 24 * 60 * 60, Math.floor((expiresAt - now) / 1000)))
      : 7 * 24 * 60 * 60;
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isRequestHttps(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: http.IncomingMessage, res: express.Response): void {
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isRequestHttps(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function getRequestSessionToken(req: http.IncomingMessage, allowCookieFallback = true): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  if (!allowCookieFallback) return '';
  const cookies = parseCookies(req);
  return (cookies[SESSION_COOKIE_NAME] ?? '').trim();
}

function parseDeviceLabel(rawUa: string): string {
  const ua = rawUa.trim();
  if (!ua) return 'Unknown Client (No User-Agent)';
  const lower = ua.toLowerCase();

  let os = 'Unknown OS';
  if (lower.includes('iphone')) os = 'iPhone';
  else if (lower.includes('ipad')) os = 'iPad';
  else if (lower.includes('android')) os = 'Android';
  else if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('macintosh') || lower.includes('mac os')) os = 'macOS';
  else if (lower.includes('linux')) os = 'Linux';

  let client = 'Browser';
  if (lower.includes('obs') || lower.includes('cef')) client = 'OBS Browser';
  else if (lower.includes('curl/') || lower.includes('python') || lower.includes('postman') || lower.includes('insomnia') || lower.includes('axios') || lower.includes('node-fetch') || lower.includes('undici')) {
    client = 'Script / Automated Tool';
  } else if (lower.includes('edg/')) client = 'Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) client = 'Opera';
  else if (lower.includes('chrome/') || lower.includes('crios/')) client = 'Chrome';
  else if (lower.includes('firefox/') || lower.includes('fxios/')) client = 'Firefox';
  else if (lower.includes('safari/')) client = 'Safari';

  return `${os} • ${client}`;
}

function maskIpPreview(rawIp: string): string {
  const ip = rawIp.trim();
  if (!ip) return 'unknown';
  if (ip === '::1' || ip === '127.0.0.1' || ip === '::ffff:127.0.0.1') {
    return 'local';
  }
  const cleanV4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanV4)) {
    const parts = cleanV4.split('.');
    return `${parts[0]}.${parts[1]}.***.${parts[3]}`;
  }
  const colonParts = ip.split(':').filter(Boolean);
  if (colonParts.length >= 2) {
    return `${colonParts[0]}:${colonParts[1]}:***`;
  }
  return ip.slice(0, 12);
}

function computeIpHash(ip: string): string {
  const clean = ip.trim();
  if (!clean || clean === '::1' || clean === '127.0.0.1' || clean === '::ffff:127.0.0.1') {
    return 'ip:local';
  }
  const fp = crypto
    .createHmac('sha256', GLOBAL_KEY_SECRET)
    .update(clean)
    .digest('hex')
    .slice(0, 16);
  return `ip:${fp}`;
}

function signBlockedRef(deviceHash: string): string {
  const encoded = Buffer.from(deviceHash, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`ban:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyBlockedRef(rawRef: unknown): string | null {
  if (typeof rawRef !== 'string') return null;
  const trimmed = rawRef.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return null;
  const encoded = trimmed.slice(0, dotIdx);
  const sig = trimmed.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`ban:${encoded}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
    return decoded.startsWith('srv:') ? decoded : null;
  } catch {
    return null;
  }
}

function getDeviceDescriptor(req: http.IncomingMessage): {
  deviceHash: string;
  ipHash: string;
  deviceLabel: string;
  ipPreview: string;
  ip: string;
} {
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] ?? '');
  return {
    deviceHash: computeServerDeviceId(req),
    ipHash: computeIpHash(ip),
    deviceLabel: parseDeviceLabel(ua),
    ipPreview: maskIpPreview(ip),
    ip,
  };
}

function isDeviceBlocked(deviceHash: string): BlockedDeviceRecord | undefined {
  if (!deviceHash) return undefined;
  return (accessPolicy.blockedDevices ?? []).find((d) => d.deviceHash === deviceHash);
}

function isRequestBlocked(req: http.IncomingMessage): {
  blocked: BlockedDeviceRecord | undefined;
  desc: ReturnType<typeof getDeviceDescriptor>;
} {
  const desc = getDeviceDescriptor(req);
  const direct = isDeviceBlocked(desc.deviceHash);
  if (direct) return { blocked: direct, desc };

  const headerRef = req.headers['x-kentok-device-ref'];
  const refHash = verifyBlockedRef(Array.isArray(headerRef) ? headerRef[0] : headerRef);
  if (refHash) {
    const refBlocked = isDeviceBlocked(refHash);
    if (refBlocked) {
      return { blocked: refBlocked, desc };
    }
  }

  // Same public IP evasion check (e.g. attacker switching browser / Desktop mode / Incognito)
  if (desc.ipHash !== 'ip:local') {
    const ipBlocked = (accessPolicy.blockedDevices ?? []).find((d) => d.ipHash === desc.ipHash);
    if (ipBlocked) {
      const ownerSharesIp = (accessPolicy.trackedDevices ?? []).some(
        (d) => d.role === 'owner' && !d.isBlocked && d.ipHash === desc.ipHash
      );
      if (!ownerSharesIp) {
        return { blocked: ipBlocked, desc };
      }
    }
  }

  return { blocked: undefined, desc };
}

function kickBlockedDeviceWebSockets(deviceHash: string): void {
  if (!deviceHash) return;
  const blockedRef = signBlockedRef(deviceHash);
  for (const room of rooms.values()) {
    for (const client of room.clients) {
      const authState = wsAuthMap.get(client);
      if (authState?.deviceHash === deviceHash) {
        try {
          if (client.readyState === WebSocket.OPEN) {
            client.send(
              JSON.stringify({
                type: 'device:blocked',
                payload: {
                  error: 'Access permanently denied for this device.',
                  blockedRef,
                },
              })
            );
          }
          client.close(4003, 'Device blocked');
        } catch {
          // Ignore close errors
        }
      }
    }
  }
}

function appendSecurityEvent(input: {
  type: SecurityEventRecord['type'];
  deviceHash: string;
  deviceLabel: string;
  ipPreview: string;
  message: string;
  keyCode?: string | null;
}): void {
  const entry: SecurityEventRecord = {
    id: crypto.randomUUID(),
    type: input.type,
    deviceHash: input.deviceHash,
    deviceLabel: input.deviceLabel,
    ipPreview: input.ipPreview,
    message: input.message.slice(0, 200),
    keyCode: input.keyCode ?? null,
    timestamp: Date.now(),
  };
  accessPolicy.securityEvents = [entry, ...(accessPolicy.securityEvents ?? [])].slice(0, 150);
}

function recordTrackedDevice(
  req: http.IncomingMessage,
  opts: {
    role?: AccessRole | 'visitor';
    keyCode?: string | null;
    keyLabel?: string | null;
    lastAction: string;
    incrementFail?: boolean;
    suspectReason?: string | null;
    resetFailures?: boolean;
  }
): TrackedDeviceRecord {
  const { deviceHash, ipHash, deviceLabel, ipPreview } = getDeviceDescriptor(req);
  const now = Date.now();
  const list = accessPolicy.trackedDevices ?? [];
  const existingIdx = list.findIndex((d) => d.deviceHash === deviceHash);
  const blocked = Boolean(isDeviceBlocked(deviceHash));

  let record: TrackedDeviceRecord;
  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    const nextFails = opts.resetFailures
      ? 0
      : prev.failedAttempts + (opts.incrementFail ? 1 : 0);
    const nextSuspect = Boolean(
      opts.resetFailures
        ? false
        : prev.isSuspect || Boolean(opts.suspectReason) || nextFails >= 3 || blocked
    );
    record = {
      ...prev,
      ipHash,
      deviceLabel,
      ipPreview,
      role: opts.role && opts.role !== 'visitor' ? opts.role : prev.role,
      keyCode: opts.keyCode !== undefined ? opts.keyCode : prev.keyCode,
      keyLabel: opts.keyLabel !== undefined ? opts.keyLabel : prev.keyLabel,
      lastSeenAt: now,
      lastAction: opts.lastAction.slice(0, 80),
      failedAttempts: nextFails,
      suspectReason: opts.resetFailures
        ? null
        : (opts.suspectReason ?? prev.suspectReason ?? (nextFails >= 3 ? 'Multiple failed auth attempts' : null)),
      isSuspect: nextSuspect,
      isBlocked: blocked,
    };
    list.splice(existingIdx, 1);
  } else {
    const initialFails = opts.incrementFail ? 1 : 0;
    record = {
      deviceHash,
      ipHash,
      deviceLabel,
      ipPreview,
      role: opts.role ?? 'visitor',
      keyCode: opts.keyCode ?? null,
      keyLabel: opts.keyLabel ?? null,
      firstSeenAt: now,
      lastSeenAt: now,
      lastAction: opts.lastAction.slice(0, 80),
      failedAttempts: initialFails,
      suspectReason: opts.suspectReason ?? null,
      isSuspect: Boolean(opts.suspectReason) || blocked,
      isBlocked: blocked,
    };
  }

  accessPolicy.trackedDevices = [record, ...list].slice(0, 200);
  if (existingIdx < 0) {
    saveAccessPolicy();
  }
  return record;
}

function blockDeviceInternal(input: {
  deviceHash: string;
  ipHash?: string;
  deviceLabel?: string;
  ipPreview?: string;
  reason: string;
  autoBlocked: boolean;
  keyCode?: string | null;
}): BlockedDeviceRecord {
  const existingTracked = (accessPolicy.trackedDevices ?? []).find(
    (d) => d.deviceHash === input.deviceHash
  );
  const label = input.deviceLabel || existingTracked?.deviceLabel || 'Unknown Device';
  const ipPreview = input.ipPreview || existingTracked?.ipPreview || 'unknown';
  const resolvedIpHash = input.ipHash || existingTracked?.ipHash;
  const now = Date.now();
  const blockRecord: BlockedDeviceRecord = {
    deviceHash: input.deviceHash,
    ...(resolvedIpHash ? { ipHash: resolvedIpHash } : {}),
    deviceLabel: label,
    ipPreview,
    reason: input.reason.slice(0, 180),
    blockedAt: now,
    autoBlocked: input.autoBlocked,
    keyCode: input.keyCode ?? existingTracked?.keyCode ?? null,
  };

  const others = (accessPolicy.blockedDevices ?? []).filter(
    (d) => d.deviceHash !== input.deviceHash
  );
  accessPolicy.blockedDevices = [blockRecord, ...others].slice(0, 500);
  accessPolicy.trackedDevices = (accessPolicy.trackedDevices ?? []).map((d) =>
    d.deviceHash === input.deviceHash
      ? {
          ...d,
          isBlocked: true,
          isSuspect: true,
          suspectReason: input.reason.slice(0, 180),
          lastSeenAt: now,
        }
      : d
  );

  appendSecurityEvent({
    type: input.autoBlocked ? 'auto_blocked' : 'manual_blocked',
    deviceHash: input.deviceHash,
    deviceLabel: label,
    ipPreview,
    message: input.reason,
    keyCode: blockRecord.keyCode,
  });
  saveAccessPolicy();
  kickBlockedDeviceWebSockets(input.deviceHash);
  return blockRecord;
}

function unblockDeviceInternal(deviceHash: string): void {
  const existing = (accessPolicy.blockedDevices ?? []).find((d) => d.deviceHash === deviceHash);
  accessPolicy.blockedDevices = (accessPolicy.blockedDevices ?? []).filter(
    (d) => d.deviceHash !== deviceHash
  );
  accessPolicy.trackedDevices = (accessPolicy.trackedDevices ?? []).map((d) =>
    d.deviceHash === deviceHash
      ? { ...d, isBlocked: false, isSuspect: false, failedAttempts: 0, suspectReason: null }
      : d
  );
  if (existing) {
    appendSecurityEvent({
      type: 'unblocked',
      deviceHash,
      deviceLabel: existing.deviceLabel,
      ipPreview: existing.ipPreview,
      message: 'Device unblocked by owner',
      keyCode: existing.keyCode ?? null,
    });
  }
  saveAccessPolicy();
}

function normalizeMaxDevices(raw: unknown, fallback = 1): number | null {
  if (raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    if (rounded <= 0) return null;
    return Math.min(99, rounded);
  }
  return fallback;
}

function signAccessKeyBody(body: string): string {
  return crypto
    .createHmac('sha256', GLOBAL_KEY_SECRET)
    .update(body)
    .digest('hex')
    .slice(0, 10)
    .toUpperCase();
}

function generateAccessKeyCode(
  duration: AccessKeyDuration,
  expiresAt: number | null,
  maxDevices: number | null = 1
): string {
  const tag = DURATION_TO_TAG[duration] ?? '1D';
  const exp36 =
    expiresAt === null ? '0' : Math.max(1, Math.ceil(expiresAt / 60000)).toString(36).toUpperCase();
  const devPart = `D${maxDevices && maxDevices > 0 ? Math.min(99, maxDevices) : 0}`;
  const nonce = crypto.randomBytes(2).toString('hex').toUpperCase();
  const body = `${tag}-${exp36}-${devPart}-${nonce}`;
  const sig = signAccessKeyBody(body);
  return `KEN-${body}-${sig}`;
}

function normalizeTrialLimit(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    if (rounded <= 0) return null;
    return Math.min(1000, rounded);
  }
  return null;
}

function getKeyTrialUsage(
  keyCode: string,
  localRecord?: AccessKeyRecord
): { trialLimit: number | null; trialUsed: number } {
  const upper = keyCode.trim().toUpperCase();
  const storedUsed = accessPolicy.keyTrialUsed?.[upper] ?? 0;
  const recordUsed = localRecord?.trialUsed ?? 0;
  const trialUsed = Math.max(0, storedUsed, recordUsed);
  const trialLimit = normalizeTrialLimit(localRecord?.trialLimit);
  return { trialLimit, trialUsed };
}

function isKeyTrialExhausted(keyCode: string, localRecord?: AccessKeyRecord): boolean {
  const { trialLimit, trialUsed } = getKeyTrialUsage(keyCode, localRecord);
  return trialLimit !== null && trialUsed >= trialLimit;
}

function allocateUniqueRoomId(): string {
  for (let i = 0; i < 8; i++) {
    const candidate = `sess-${crypto.randomBytes(8).toString('hex')}`;
    const inMem = rooms.has(candidate);
    let onDisk = false;
    try {
      onDisk = fs.existsSync(getRoomFilePath(candidate));
    } catch {
      onDisk = false;
    }
    if (!inMem && !onDisk) return candidate;
  }
  return `sess-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  const epoch = accessPolicy.sessionEpoch ?? 1;
  if (!Array.isArray(accessPolicy.activeSessions)) {
    accessPolicy.activeSessions = [];
    return;
  }
  accessPolicy.activeSessions = accessPolicy.activeSessions
    .filter((s) => s.epoch === epoch && (s.expiresAt === null || s.expiresAt > now))
    .slice(0, 500);
}

function purgeSessionsForKey(keyCode: string, reason?: string): void {
  const upper = keyCode.trim().toUpperCase();
  if (!upper) return;
  const removed = (accessPolicy.activeSessions ?? []).filter(
    (s) => s.keyCode?.toUpperCase() === upper
  );
  accessPolicy.activeSessions = (accessPolicy.activeSessions ?? []).filter(
    (s) => s.keyCode?.toUpperCase() !== upper
  );
  const removedSessionIds = new Set(removed.map((r) => r.sessionId));
  for (const room of rooms.values()) {
    const matchesRoomKey = room.ownerKeyCode?.toUpperCase() === upper;
    for (const client of room.clients) {
      const authState = wsAuthMap.get(client);
      if (
        matchesRoomKey ||
        (authState?.sessionId && removedSessionIds.has(authState.sessionId)) ||
        (authState?.keyCode && authState.keyCode.toUpperCase() === upper)
      ) {
        try {
          if (client.readyState === WebSocket.OPEN) {
            client.send(
              JSON.stringify({
                type: 'access:denied',
                payload: {
                  error: reason ?? 'Access key revoked or trial exhausted.',
                },
              })
            );
          }
        } catch {
          // Ignore send errors
        }
      }
    }
  }
}

interface SignedKeyCheckResult {
  status: 'valid' | 'expired' | 'revoked' | 'exhausted' | 'invalid';
  code?: string;
  id?: string;
  duration?: AccessKeyDuration;
  label?: string;
  expiresAt?: number | null;
  maxDevices?: number | null;
  trialLimit?: number | null;
  trialUsed?: number;
}

function verifySignedAccessKey(rawKey: string): SignedKeyCheckResult | null {
  const clean = rawKey.trim().toUpperCase();
  const matchV2 = clean.match(
    /^KEN-(1D|3D|7D|15D|30D|LIFE)-([0-9A-Z]+)-D(\d{1,2})-([0-9A-F]{4})-([0-9A-F]{10})$/
  );
  const matchV1 = !matchV2
    ? clean.match(/^KEN-(1D|3D|7D|15D|30D|LIFE)-([0-9A-Z]+)-([0-9A-F]{4})-([0-9A-F]{10})$/)
    : null;
  if (!matchV2 && !matchV1) return null;

  let tag = '';
  let exp36 = '';
  let nonce = '';
  let sig = '';
  let body = '';
  let encodedMaxDevices: number | null = 1;

  if (matchV2) {
    let devStr = '';
    [, tag, exp36, devStr, nonce, sig] = matchV2;
    body = `${tag}-${exp36}-D${devStr}-${nonce}`;
    const parsedDev = Number.parseInt(devStr, 10);
    encodedMaxDevices = Number.isFinite(parsedDev) && parsedDev > 0 ? parsedDev : null;
  } else if (matchV1) {
    [, tag, exp36, nonce, sig] = matchV1;
    body = `${tag}-${exp36}-${nonce}`;
    encodedMaxDevices = 1;
  }

  const expectedSig = signAccessKeyBody(body);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  const localRecord = accessPolicy.keys.find((k) => timingSafeEqualStrings(k.code.toUpperCase(), clean));

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    if (!localRecord) {
      return { status: 'invalid' };
    }
  }

  const duration = TAG_TO_DURATION[tag];
  if (!duration) return { status: 'invalid' };

  let expiresAt: number | null = null;
  if (duration === 'lifetime') {
    if (exp36 !== '0') return { status: 'invalid' };
    expiresAt = null;
  } else {
    const expMins = Number.parseInt(exp36, 36);
    if (!Number.isFinite(expMins) || expMins <= 0) return { status: 'invalid' };
    expiresAt = localRecord ? localRecord.expiresAt : expMins * 60000;
  }

  const usage = getKeyTrialUsage(clean, localRecord);
  if (usage.trialLimit !== null && usage.trialUsed >= usage.trialLimit) {
    return {
      status: 'exhausted',
      code: clean,
      duration,
      expiresAt,
      trialLimit: usage.trialLimit,
      trialUsed: usage.trialUsed,
    };
  }

  const isDeletedRevoked = (accessPolicy.revokedCodes ?? []).includes(clean);
  if (localRecord?.revoked || isDeletedRevoked) {
    return {
      status: 'revoked',
      code: clean,
      duration,
      expiresAt,
    };
  }

  if (expiresAt !== null && expiresAt <= Date.now()) {
    return {
      status: 'expired',
      code: clean,
      duration,
      expiresAt,
    };
  }

  const effectiveMaxDevices =
    localRecord && localRecord.maxDevices !== undefined
      ? localRecord.maxDevices
      : encodedMaxDevices;

  return {
    status: 'valid',
    code: clean,
    id: localRecord?.id ?? `global-${nonce.toLowerCase()}-${exp36.toLowerCase()}`,
    duration,
    label:
      localRecord?.label ||
      `Global ${duration === 'lifetime' ? 'Lifetime' : duration.toUpperCase()} Key`,
    expiresAt,
    maxDevices: effectiveMaxDevices ?? null,
    trialLimit: usage.trialLimit,
    trialUsed: usage.trialUsed,
  };
}

function getBoundDevicesForKey(code: string): string[] {
  const upper = code.trim().toUpperCase();
  return accessPolicy.keyDevices?.[upper] ?? [];
}

function checkAndBindDevice(
  code: string,
  maxDevices: number | null | undefined,
  deviceId: string,
  bindIfAllowed = true
): { allowed: boolean; activeDevices: number; limit: number | null } {
  const upper = code.trim().toUpperCase();
  if (!accessPolicy.keyDevices) accessPolicy.keyDevices = {};
  const current = accessPolicy.keyDevices[upper] ?? [];
  const limit = maxDevices && maxDevices > 0 ? maxDevices : null;
  const cleanDevice = deviceId.trim().slice(0, 80);

  if (!limit) {
    if (bindIfAllowed && cleanDevice && !current.includes(cleanDevice)) {
      accessPolicy.keyDevices[upper] = [...current, cleanDevice].slice(-100);
      saveAccessPolicy();
    }
    return {
      allowed: true,
      activeDevices: (accessPolicy.keyDevices[upper] ?? []).length,
      limit: null,
    };
  }

  if (!cleanDevice) {
    return { allowed: false, activeDevices: current.length, limit };
  }

  if (current.includes(cleanDevice)) {
    return { allowed: true, activeDevices: current.length, limit };
  }

  if (current.length < limit) {
    if (bindIfAllowed) {
      accessPolicy.keyDevices[upper] = [...current, cleanDevice];
      saveAccessPolicy();
    }
    return {
      allowed: true,
      activeDevices: (accessPolicy.keyDevices[upper] ?? []).length,
      limit,
    };
  }

  return { allowed: false, activeDevices: current.length, limit };
}

// Signed Session Tokens (stored in HttpOnly session cookie + WS auth memory)
interface SessionTokenPayload {
  v: 2;
  role: 'owner' | 'key' | 'overlay';
  sessionId?: string;
  uaHash?: string;
  deviceHash: string;
  epoch: number;
  keyId?: string;
  keyCodeHash?: string;
  keyCode?: string;
  roomId?: string;
  iat: number;
  exp: number;
}

const OWNER_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const KEY_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OVERLAY_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function createSessionToken(input: {
  role: 'owner' | 'key' | 'overlay';
  deviceHash: string;
  uaHash?: string;
  sessionId?: string;
  keyId?: string;
  keyCode?: string;
  roomId?: string;
  expiresAt?: number | null;
}): { token: string; sessionId?: string; assignedRoomId?: string; exp: number } {
  const now = Date.now();
  const epoch = accessPolicy.sessionEpoch ?? 1;
  const maxTtl =
    input.role === 'overlay'
      ? OVERLAY_TOKEN_TTL_MS
      : input.role === 'owner'
        ? OWNER_TOKEN_TTL_MS
        : KEY_TOKEN_TTL_MS;
  const boundedExp =
    typeof input.expiresAt === 'number' && input.expiresAt > now
      ? Math.min(now + maxTtl, input.expiresAt)
      : now + maxTtl;

  let sessionId = input.sessionId;
  let assignedRoomId = input.roomId ? normalizeRoomId(input.roomId) : undefined;

  if (input.role === 'owner' || input.role === 'key') {
    cleanupExpiredSessions();
    const uaHash = input.uaHash || '';
    const existing = (accessPolicy.activeSessions ?? []).find(
      (s) =>
        s.role === input.role &&
        s.epoch === epoch &&
        s.uaHash === uaHash &&
        (input.role === 'owner' ||
          (input.keyCode && s.keyCode?.toUpperCase() === input.keyCode.toUpperCase()))
    );

    if (existing) {
      sessionId = existing.sessionId;
      assignedRoomId = existing.assignedRoomId;
      existing.deviceHash = input.deviceHash;
      existing.lastSeenAt = now;
      existing.expiresAt = input.expiresAt ?? null;
    } else {
      sessionId = crypto.randomUUID();
      assignedRoomId =
        input.role === 'owner'
          ? normalizeRoomId(input.roomId || 'main')
          : allocateUniqueRoomId();
      const record: ActiveSessionRecord = {
        sessionId,
        role: input.role,
        uaHash,
        deviceHash: input.deviceHash,
        assignedRoomId,
        epoch,
        ...(input.keyCode ? { keyCode: input.keyCode.toUpperCase() } : {}),
        ...(input.keyId ? { keyId: input.keyId } : {}),
        expiresAt: input.expiresAt ?? null,
        createdAt: now,
        lastSeenAt: now,
      };
      accessPolicy.activeSessions = [record, ...(accessPolicy.activeSessions ?? [])].slice(0, 500);
    }
    saveAccessPolicy();
  }

  const keyCodeHash = input.keyCode
    ? crypto.createHash('sha256').update(input.keyCode.trim().toUpperCase()).digest('hex')
    : undefined;

  const payload: SessionTokenPayload = {
    v: 2,
    role: input.role,
    ...(sessionId ? { sessionId } : {}),
    ...(input.uaHash ? { uaHash: input.uaHash } : {}),
    deviceHash: input.deviceHash,
    epoch,
    ...(input.keyId ? { keyId: input.keyId } : {}),
    ...(keyCodeHash ? { keyCodeHash } : {}),
    ...(assignedRoomId ? { roomId: assignedRoomId } : {}),
    iat: now,
    exp: boundedExp,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, sessionId, assignedRoomId, exp: boundedExp };
}

function issueSessionToken(input: {
  role: 'owner' | 'key' | 'overlay';
  deviceHash: string;
  uaHash?: string;
  sessionId?: string;
  keyId?: string;
  keyCode?: string;
  roomId?: string;
  expiresAt?: number | null;
}): string {
  return createSessionToken(input).token;
}

function verifyKeyRecordActive(
  keyCode: string,
  deviceId: string,
  bindDevice: boolean
): AccessStatus & { deviceLimitReached?: boolean; deviceLimitText?: string; exhausted?: boolean } {
  const trimmed = keyCode.trim();
  const signedCheck = verifySignedAccessKey(trimmed);
  if (signedCheck?.status === 'exhausted') {
    return {
      keylessEnabled: false,
      role: 'locked',
      keyInfo: null,
      exhausted: true,
      deviceLimitText: 'Trial usage for this key has been exhausted.',
    };
  }
  if (signedCheck?.status === 'valid' && signedCheck.code && signedCheck.duration) {
    const devCheck = checkAndBindDevice(
      signedCheck.code,
      signedCheck.maxDevices,
      deviceId,
      bindDevice
    );
    if (!devCheck.allowed) {
      return {
        keylessEnabled: false,
        role: 'locked',
        keyInfo: null,
        deviceLimitReached: true,
        deviceLimitText: `Device limit reached (${devCheck.activeDevices}/${devCheck.limit} devices). Contact owner to reset devices.`,
      };
    }
    return {
      keylessEnabled: false,
      role: 'key',
      keyInfo: {
        id: signedCheck.id ?? `global-${signedCheck.code}`,
        code: signedCheck.code,
        duration: signedCheck.duration,
        label: signedCheck.label ?? 'Global Key',
        expiresAt: signedCheck.expiresAt ?? null,
        maxDevices: signedCheck.maxDevices ?? null,
        activeDevices: devCheck.activeDevices,
        trialLimit: signedCheck.trialLimit ?? null,
        trialUsed: signedCheck.trialUsed ?? 0,
      },
    };
  }

  if (!signedCheck) {
    const matched = accessPolicy.keys.find((k) =>
      timingSafeEqualStrings(k.code.toLowerCase(), trimmed.toLowerCase())
    );
    if (matched && !matched.revoked && (matched.expiresAt === null || matched.expiresAt > Date.now())) {
      const usage = getKeyTrialUsage(matched.code, matched);
      if (usage.trialLimit !== null && usage.trialUsed >= usage.trialLimit) {
        return {
          keylessEnabled: false,
          role: 'locked',
          keyInfo: null,
          exhausted: true,
          deviceLimitText: 'Trial usage for this key has been exhausted.',
        };
      }
      const limit = matched.maxDevices !== undefined ? matched.maxDevices : 1;
      const devCheck = checkAndBindDevice(matched.code, limit, deviceId, bindDevice);
      if (!devCheck.allowed) {
        return {
          keylessEnabled: false,
          role: 'locked',
          keyInfo: null,
          deviceLimitReached: true,
          deviceLimitText: `Device limit reached (${devCheck.activeDevices}/${devCheck.limit} devices). Contact owner to reset devices.`,
        };
      }
      return {
        keylessEnabled: false,
        role: 'key',
        keyInfo: {
          id: matched.id,
          code: matched.code,
          duration: matched.duration,
          label: matched.label,
          expiresAt: matched.expiresAt,
          maxDevices: limit ?? null,
          activeDevices: devCheck.activeDevices,
          trialLimit: usage.trialLimit,
          trialUsed: usage.trialUsed,
        },
      };
    }
  }

  return {
    keylessEnabled: false,
    role: 'locked',
    keyInfo: null,
  };
}

function isRoomAuthorizedForAccess(
  access: AccessStatus & { authorizedRoomId?: string; assignedRoomId?: string },
  targetRoomId: string | undefined | null
): boolean {
  const target = normalizeRoomId(targetRoomId);
  if (access.role === 'owner') {
    return target === 'main' || target.startsWith('owner-');
  }
  if (access.role === 'key') {
    const assigned = access.assignedRoomId || access.authorizedRoomId;
    return Boolean(assigned && normalizeRoomId(assigned) === target);
  }
  if (access.role === 'overlay') {
    return Boolean(access.authorizedRoomId && normalizeRoomId(access.authorizedRoomId) === target);
  }
  return false;
}

function resolveTokenAccess(
  rawToken: string | undefined | null,
  currentDeviceHash: string,
  targetRoomId?: string,
  currentUaHash?: string
): AccessStatus & {
  authorizedRoomId?: string;
  assignedRoomId?: string;
  sessionId?: string;
  deviceLimitText?: string;
  tamperedToken?: boolean;
} {
  const blockedRecord = isDeviceBlocked(currentDeviceHash);
  if (blockedRecord) {
    return {
      keylessEnabled: false,
      role: 'locked',
      deviceBlocked: true,
      ownerSetupRequired: false,
      envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
      keyInfo: null,
      deviceLimitText: 'Access permanently denied for this device.',
    };
  }

  const baseStatus: AccessStatus = {
    keylessEnabled: false,
    role: 'locked',
    deviceBlocked: false,
    ownerSetupRequired: isOwnerSetupRequired(),
    envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
    keyInfo: null,
  };

  const token = String(rawToken ?? '').trim();
  if (!token) return baseStatus;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    return { ...baseStatus, tamperedToken: true };
  }
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ...baseStatus, tamperedToken: true };
  }

  let payload: Omit<SessionTokenPayload, 'v'> & { v: number };
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Omit<
      SessionTokenPayload,
      'v'
    > & {
      v: number;
    };
  } catch {
    return { ...baseStatus, tamperedToken: true };
  }

  if (
    !payload ||
    (payload.v !== 1 && payload.v !== 2) ||
    typeof payload.exp !== 'number' ||
    payload.exp <= Date.now() ||
    payload.epoch !== (accessPolicy.sessionEpoch ?? 1)
  ) {
    return baseStatus;
  }

  if (payload.role === 'overlay') {
    const reqRoom = targetRoomId ? normalizeRoomId(targetRoomId) : undefined;
    if (reqRoom && payload.roomId && payload.roomId !== reqRoom) {
      return baseStatus;
    }
    const targetHash = payload.keyCodeHash;
    const legacyCode = payload.keyCode?.toUpperCase();
    const matched = accessPolicy.keys.find((k) => {
      const upper = k.code.toUpperCase();
      if (legacyCode) return upper === legacyCode;
      if (targetHash) {
        return crypto.createHash('sha256').update(upper).digest('hex') === targetHash;
      }
      return payload.keyId ? k.id === payload.keyId : false;
    });
    const resolvedUpper = matched?.code.toUpperCase() ?? legacyCode;
    const isRevokedInList = targetHash
      ? (accessPolicy.revokedCodes ?? []).some(
          (code) => crypto.createHash('sha256').update(code.toUpperCase()).digest('hex') === targetHash
        )
      : resolvedUpper
        ? (accessPolicy.revokedCodes ?? []).includes(resolvedUpper)
        : false;
    if (matched?.revoked || isRevokedInList) return baseStatus;
    if (matched && matched.expiresAt !== null && matched.expiresAt <= Date.now()) {
      return baseStatus;
    }
    if (resolvedUpper && isKeyTrialExhausted(resolvedUpper, matched)) {
      return baseStatus;
    }
    if (!resolvedUpper && targetHash && accessPolicy.keyTrialUsed) {
      for (const [code, used] of Object.entries(accessPolicy.keyTrialUsed)) {
        if (
          crypto.createHash('sha256').update(code.toUpperCase()).digest('hex') === targetHash &&
          isKeyTrialExhausted(code) &&
          used >= 0
        ) {
          return baseStatus;
        }
      }
    }
    return {
      ...baseStatus,
      role: 'overlay',
      authorizedRoomId: payload.roomId,
    };
  }

  // Validate session binding: UA hash allows mobile 4G/VoLTE IP shifts while blocking cross-browser theft
  if (payload.uaHash && currentUaHash) {
    if (!timingSafeEqualStrings(payload.uaHash, currentUaHash)) {
      return baseStatus;
    }
  } else if (!timingSafeEqualStrings(String(payload.deviceHash ?? ''), currentDeviceHash)) {
    return baseStatus;
  }

  // Enforce backend-stored session revocation (logout, trial exhaustion, owner delete/revoke)
  let sessionRecord: ActiveSessionRecord | undefined;
  if (payload.sessionId) {
    cleanupExpiredSessions();
    sessionRecord = (accessPolicy.activeSessions ?? []).find(
      (s) => s.sessionId === payload.sessionId && s.epoch === (accessPolicy.sessionEpoch ?? 1)
    );
    if (!sessionRecord) {
      return baseStatus;
    }
    if (currentUaHash && sessionRecord.uaHash && !timingSafeEqualStrings(sessionRecord.uaHash, currentUaHash)) {
      return baseStatus;
    }
    sessionRecord.lastSeenAt = Date.now();
  }

  if (payload.role === 'owner') {
    if (isOwnerSetupRequired()) return baseStatus;
    const assignedRoom = normalizeRoomId(sessionRecord?.assignedRoomId || payload.roomId || 'main');
    if (targetRoomId && !isRoomAuthorizedForAccess({ ...baseStatus, role: 'owner', assignedRoomId: assignedRoom }, targetRoomId)) {
      return baseStatus;
    }
    return {
      ...baseStatus,
      role: 'owner',
      assignedRoomId: assignedRoom,
      authorizedRoomId: assignedRoom,
      sessionId: payload.sessionId,
    };
  }

  const resolvedKeyCode = sessionRecord?.keyCode || payload.keyCode;
  if (payload.role === 'key' && resolvedKeyCode) {
    // Pass bindDevice=false, and evaluate key validity independent of mobile IP drift
    const boundList = getBoundDevicesForKey(resolvedKeyCode);
    const keyStatus = verifyKeyRecordActive(
      resolvedKeyCode,
      boundList.includes(currentDeviceHash) ? currentDeviceHash : (sessionRecord?.deviceHash ?? currentDeviceHash),
      false
    );
    if (keyStatus.role !== 'key') {
      return {
        ...baseStatus,
        deviceLimitText: keyStatus.deviceLimitText,
      };
    }
    const assignedRoom = normalizeRoomId(sessionRecord?.assignedRoomId || payload.roomId || '');
    if (!assignedRoom || assignedRoom === 'main' || assignedRoom.startsWith('owner-')) {
      return baseStatus;
    }
    return {
      ...baseStatus,
      role: 'key',
      assignedRoomId: assignedRoom,
      authorizedRoomId: assignedRoom,
      sessionId: payload.sessionId,
      keyInfo: keyStatus.keyInfo,
    };
  }

  return baseStatus;
}

function canControlWithStatus(status: AccessStatus): boolean {
  return status.role === 'owner' || status.role === 'key';
}

function canViewWithStatus(status: AccessStatus): boolean {
  return status.role === 'owner' || status.role === 'key' || status.role === 'overlay';
}

const ALLOWED_MEDIA_MIME: Record<string, { ext: string; type: 'image' | 'video' }> = {
  'image/png': { ext: '.png', type: 'image' },
  'image/jpeg': { ext: '.jpg', type: 'image' },
  'image/webp': { ext: '.webp', type: 'image' },
  'image/gif': { ext: '.gif', type: 'image' },
  'video/mp4': { ext: '.mp4', type: 'video' },
  'video/webm': { ext: '.webm', type: 'video' },
};

function validateMediaMagicBytes(mimeType: string, buf: Buffer): boolean {
  if (buf.length < 12) return false;
  switch (mimeType) {
    case 'image/png':
      return (
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/gif': {
      const hdr = buf.subarray(0, 6).toString('ascii');
      return hdr === 'GIF87a' || hdr === 'GIF89a';
    }
    case 'image/webp':
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'video/mp4':
      return buf.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'video/webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    default:
      return false;
  }
}

interface GiftStreakRecord {
  lastRepeat: number;
  highestBonusAwarded: number;
}

interface RoomRuntime {
  state: RoomStateSnapshot;
  clients: Set<WebSocket>;
  tiktokConn: TikTokLiveConnection | null;
  giftStreaks: Map<string, GiftStreakRecord>;
  processedEventIds: Set<string>;
  connectInFlight: boolean;
  connectEpoch: number;
  lastDiagnostics: TikTokDiagnosticStage[];
  ownerKeyCode?: string;
  countedTrialRounds: Set<string>;
  manualDisconnect: boolean;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectAttempts: number;
}

const rooms = new Map<string, RoomRuntime>();
const wsAuthMap = new WeakMap<
  WebSocket,
  {
    token: string;
    deviceHash: string;
    uaHash: string;
    sessionId?: string;
    keyCode?: string;
    roomId: string;
    msgCount: number;
    msgResetAt: number;
    failCount: number;
  }
>();

function sanitizeStateForRole(state: RoomStateSnapshot, role: AccessRole): RoomStateSnapshot {
  const oauthConfigured = getTikTokOAuthConfig().configured;
  const signingKeyConfigured = Boolean(getConfiguredSignApiKey());
  if (role === 'owner') {
    return {
      ...state,
      tiktok: {
        ...state.tiktok,
        oauthConfigured,
        signingKeyConfigured,
      },
    };
  }
  if (role === 'overlay') {
    return {
      ...state,
      comments: [],
      blockedUsers: [],
      tiktok: {
        status: state.tiktok.status,
        username: '',
        creatorDisplayName: null,
        creatorRegion: null,
        roomTitle: null,
        roomId: state.tiktok.roomId,
        viewerCount: state.tiktok.viewerCount,
        error: null,
        errorCode: null,
        connectedAt: state.tiktok.connectedAt,
        connectedAtIso: state.tiktok.connectedAtIso ?? null,
        lastEventAt: state.tiktok.lastEventAt ?? null,
        lastEventSummary: null,
        receivedEventsCount: state.tiktok.receivedEventsCount ?? 0,
        accountAuthStatus: 'disconnected',
        accountAuthError: null,
        account: null,
        oauthConfigured: false,
      },
    };
  }
  return {
    ...state,
    comments: state.comments.filter((c) => c.source !== 'host'),
    tiktok: {
      ...state.tiktok,
      oauthConfigured,
      signingKeyConfigured,
    },
  };
}

function broadcastAccessPolicy(): void {
  const payload = {
    keylessEnabled: false,
    ownerSetupRequired: isOwnerSetupRequired(),
  };
  for (const room of rooms.values()) {
    const serialized = JSON.stringify({ type: 'access:policy', payload });
    for (const client of room.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }
}

function nowTimeString(): string {
  return new Date().toTimeString().slice(0, 8);
}

function normalizeRoomId(raw: string | undefined | null): string {
  const cleaned = String(raw ?? 'main')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 32) || 'main';
}

function isPrivateOrLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('169.254.') ||
    h.startsWith('192.168.') ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('fe80:')
  ) {
    return true;
  }
  const m172 = h.match(/^172\.(\d{1,3})\./);
  if (m172) {
    const second = Number.parseInt(m172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function sanitizeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !isPrivateOrLoopbackHostname(parsed.hostname)
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !isPrivateOrLoopbackHostname(parsed.hostname)
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function isOwnerRoomId(roomId: string): boolean {
  const norm = normalizeRoomId(roomId);
  return norm === 'main' || norm.startsWith('owner-');
}

function cloneDefaultState(roomId: string): RoomStateSnapshot {
  const slots = INITIAL_SLOTS.map((s) => ({ ...s }));
  const ownerRoom = isOwnerRoomId(roomId);
  return {
    roomId,
    slots,
    activeSlotId: slots[0].id,
    comments: ownerRoom ? [...INITIAL_COMMENTS] : [],
    winners: ownerRoom ? INITIAL_WINNERS.map((w) => ({ ...w })) : [],
    vouches: ownerRoom ? INITIAL_VOUCHES.map((v) => ({ ...v })) : [],
    blockedUsers: [],
    settings: {
      ...DEFAULT_SETTINGS,
      overlayTitle: DEFAULT_SETTINGS.overlayTitle,
      autoBlockForeignBidders: ownerRoom ? DEFAULT_SETTINGS.autoBlockForeignBidders : false,
      allowedCountries: ownerRoom ? [...DEFAULT_SETTINGS.allowedCountries] : ['ALL'],
      bidKeywords: [...DEFAULT_SETTINGS.bidKeywords],
      qualifyingGifts: [...(DEFAULT_SETTINGS.qualifyingGifts ?? [])],
      giftValueOverrides: { ...(DEFAULT_SETTINGS.giftValueOverrides ?? {}) },
      giftExtensionTiers: DEFAULT_GIFT_EXTENSION_TIERS.map((t) => ({ ...t })),
    },
    secondsLeft: slots[0].durationSeconds,
    timerRunning: false,
    snipeActive: false,
    snipeCount: 0,
    activeSnipeDelaySeconds: null,
    tieActive: false,
    tiePendingSeconds: 0,
    tieAmount: 0,
    tieBidders: [],
    lastGiftBonus: null,
    lastQualifyingGift: null,
    thankYouMessage: pickRandomThankYouMessage(),
    tiktok: {
      status: 'disconnected',
      username: '',
      creatorDisplayName: null,
      creatorRegion: null,
      roomTitle: null,
      roomId: null,
      viewerCount: 0,
      error: null,
      errorCode: null,
      connectedAt: null,
      connectedAtIso: null,
      lastEventAt: null,
      lastEventSummary: null,
      receivedEventsCount: 0,
      reconnectAttempt: 0,
      signingKeyConfigured: Boolean(getConfiguredSignApiKey()),
      resolutionSource: null,
      diagnostics: createDiagnosticSkeleton(),
      accountAuthStatus: 'disconnected',
      accountAuthError: null,
      account: null,
      connectionMethod: 'direct',
      oauthConfigured: getTikTokOAuthConfig().configured,
      callbackUri: getTikTokRedirectUri(),
    },
  };
}

function getRoomFilePath(roomId: string): string {
  const safeId = normalizeRoomId(roomId);
  const resolved = path.resolve(DATA_DIR, `${safeId}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid room path');
  }
  return resolved;
}

function loadRoomFromDisk(roomId: string): RoomStateSnapshot {
  const ownerRoom = isOwnerRoomId(roomId);
  try {
    const filePath = getRoomFilePath(roomId);
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<RoomStateSnapshot>;
      if (Array.isArray(parsed.slots) && parsed.slots.length > 0) {
        const base = cloneDefaultState(roomId);
        const migratedVouches = Array.isArray(parsed.vouches) ? parsed.vouches : [];
        const rawOverlayTitle = parsed.settings?.overlayTitle;
        const upperTitle = rawOverlayTitle?.trim().toUpperCase() ?? '';
        const migratedOverlayTitle =
          !rawOverlayTitle || upperTitle === 'MAVY' || upperTitle === 'KEN ELITE' || upperTitle === 'KENTOK'
            ? 'KENSUI'
            : rawOverlayTitle;
        const rawTiers = parsed.settings?.giftExtensionTiers;
        const isLegacyDefault3Tier =
          Array.isArray(rawTiers) &&
          rawTiers.length === 3 &&
          rawTiers.some((t) => t.minValue === 500 && t.addSeconds === 45) &&
          rawTiers.some((t) => t.minValue === 100 && t.addSeconds === 30) &&
          rawTiers.some((t) => t.minValue === 30 && t.addSeconds === 15);
        return {
          ...base,
          ...parsed,
          roomId,
          vouches: migratedVouches,
          blockedUsers: Array.isArray(parsed.blockedUsers) ? parsed.blockedUsers : [],
          settings: {
            ...base.settings,
            ...(parsed.settings ?? {}),
            overlayTitle: migratedOverlayTitle,
            tieSnipeBonusSeconds: 15,
            giftExtensionTiers:
              Array.isArray(rawTiers) && rawTiers.length > 0 && !isLegacyDefault3Tier
                ? rawTiers
                : base.settings.giftExtensionTiers,
          },
          timerRunning: false,
          snipeActive: false,
          activeSnipeDelaySeconds: null,
          tieActive: false,
          tiePendingSeconds: 0,
          tieAmount: 0,
          tieBidders: [],
          lastGiftBonus: null,
          lastQualifyingGift: null,
          thankYouMessage:
            typeof parsed.thankYouMessage === 'string' &&
            THANK_YOU_VOUCH_MESSAGES.includes(parsed.thankYouMessage)
              ? parsed.thankYouMessage
              : pickRandomThankYouMessage(),
          tiktok: {
            ...base.tiktok,
            username: ownerRoom ? (parsed.tiktok?.username ?? '') : '',
            connectionMethod:
              parsed.tiktok?.connectionMethod === 'eulerstream' ? 'eulerstream' : 'direct',
          },
        };
      }
    }
  } catch {
    // Fall back to default state
  }
  return cloneDefaultState(roomId);
}

function saveRoomToDisk(room: RoomRuntime): void {
  try {
    const filePath = getRoomFilePath(room.state.roomId);
    fs.writeFileSync(filePath, JSON.stringify(room.state, null, 2), 'utf8');
  } catch {
    // Ignore disk write issues
  }
}

function getOrCreateRoom(rawRoomId: string | undefined | null): RoomRuntime {
  const roomId = normalizeRoomId(rawRoomId);
  let room = rooms.get(roomId);
  if (!room) {
    const roomFile = getRoomFilePath(roomId);
    if (rooms.size >= MAX_ACTIVE_ROOMS && !fs.existsSync(roomFile)) {
      throw new Error('Room limit reached');
    }
    const matchingSession = (accessPolicy.activeSessions ?? []).find(
      (s) => s.role === 'key' && s.assignedRoomId === roomId
    );
    const loadedState = loadRoomFromDisk(roomId);
    room = {
      state: loadedState,
      clients: new Set<WebSocket>(),
      tiktokConn: null,
      giftStreaks: new Map<string, GiftStreakRecord>(),
      processedEventIds: new Set<string>(),
      connectInFlight: false,
      connectEpoch: 0,
      lastDiagnostics: loadedState.tiktok.diagnostics ?? createDiagnosticSkeleton(),
      ownerKeyCode: matchingSession?.keyCode,
      countedTrialRounds: new Set<string>(),
      manualDisconnect: false,
      reconnectTimer: null,
      reconnectAttempts: 0,
    };
    rooms.set(roomId, room);
  }
  return room;
}

function getActiveSlot(state: RoomStateSnapshot): AuctionSlot {
  return state.slots.find((s) => s.id === state.activeSlotId) ?? state.slots[0];
}

function broadcast(room: RoomRuntime, type: string, payload: unknown): void {
  const serialized = JSON.stringify({ type, payload });
  for (const client of room.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const authState = wsAuthMap.get(client);
    const access = resolveTokenAccess(
      authState?.token,
      authState?.deviceHash ?? '',
      room.state.roomId,
      authState?.uaHash
    );
    if (!canViewWithStatus(access) || !isRoomAuthorizedForAccess(access, room.state.roomId)) continue;
    if (type === 'state:sync') {
      client.send(
        JSON.stringify({
          type,
          payload: sanitizeStateForRole(payload as RoomStateSnapshot, access.role),
        })
      );
    } else {
      client.send(serialized);
    }
  }
}

function broadcastFullState(room: RoomRuntime): void {
  broadcast(room, 'state:sync', room.state);
  saveRoomToDisk(room);
}

function consumeTrialRoundForRoom(room: RoomRuntime, roundToken: string): void {
  const code = room.ownerKeyCode?.trim().toUpperCase();
  if (!code || isOwnerRoomId(room.state.roomId)) return;
  if (room.countedTrialRounds.has(roundToken)) return;
  room.countedTrialRounds.add(roundToken);

  if (!accessPolicy.keyTrialUsed) accessPolicy.keyTrialUsed = {};
  const matched = accessPolicy.keys.find((k) => k.code.toUpperCase() === code);
  const currentUsed = Math.max(accessPolicy.keyTrialUsed[code] ?? 0, matched?.trialUsed ?? 0);
  const nextUsed = currentUsed + 1;
  accessPolicy.keyTrialUsed[code] = nextUsed;

  const limit = normalizeTrialLimit(matched?.trialLimit);
  const exhausted = limit !== null && nextUsed >= limit;
  if (matched) {
    matched.trialUsed = nextUsed;
    if (exhausted) {
      matched.revoked = true;
    }
  }
  if (exhausted) {
    const revokedSet = new Set(accessPolicy.revokedCodes ?? []);
    revokedSet.add(code);
    accessPolicy.revokedCodes = Array.from(revokedSet).slice(-500);
    saveAccessPolicy();
    purgeSessionsForKey(code, 'Trial limit exhausted. This access key has been automatically revoked.');
  } else {
    saveAccessPolicy();
  }
}

function isRoomTrialBlocked(room: RoomRuntime): boolean {
  const code = room.ownerKeyCode?.trim().toUpperCase();
  if (!code || isOwnerRoomId(room.state.roomId)) return false;
  const matched = accessPolicy.keys.find((k) => k.code.toUpperCase() === code);
  if (matched?.revoked || (accessPolicy.revokedCodes ?? []).includes(code)) return true;
  if (matched && matched.expiresAt !== null && matched.expiresAt <= Date.now()) return true;
  return isKeyTrialExhausted(code, matched);
}

function lockWinnerForActiveSlot(room: RoomRuntime): void {
  const activeSlot = getActiveSlot(room.state);
  const tie = detectTopTie(getTopBidders(activeSlot));
  if (tie.isTie) {
    triggerTieExtension(room, tie.tieAmount, tie.tieBidders);
    return;
  }
  const { updatedSlot, winner } = lockSlotWinner(activeSlot, nowTimeString());
  if (!winner) return;
  room.state.slots = room.state.slots.map((s) => (s.id === updatedSlot.id ? updatedSlot : s));
  room.state.winners = [winner, ...room.state.winners];
  const existingVouches = room.state.vouches ?? [];
  const expectedVouchPrefix = `vouch-${winner.id}`;
  const alreadyRecordedForWinner = existingVouches.some(
    (v) => v.id === expectedVouchPrefix || v.id.startsWith(`${expectedVouchPrefix}-`)
  );
  if (!alreadyRecordedForWinner) {
    const countryCode = isOwnerRoomId(room.state.roomId) ? 'PH' : 'GLOBAL';
    const autoVouch = createAutoVouchForWinner(
      winner,
      activeSlot.leadingAvatarUrl,
      existingVouches.length,
      countryCode
    );
    room.state.vouches = [autoVouch, ...existingVouches].slice(0, 1000);
    room.state.thankYouMessage = pickRandomThankYouMessage(room.state.thankYouMessage);
  }
  room.state.timerRunning = false;
  room.state.snipeActive = false;
  room.state.activeSnipeDelaySeconds = null;
  room.state.tieActive = false;
  room.state.tiePendingSeconds = 0;
  room.state.tieAmount = 0;
  room.state.tieBidders = [];
  consumeTrialRoundForRoom(room, `${activeSlot.id}:${winner.id}`);
}

function triggerTieExtension(room: RoomRuntime, tieAmount: number, tieBidders: string[]): void {
  const tieSnipeSecs = Math.max(5, room.state.settings.tieSnipeBonusSeconds || 15);
  room.state.tieActive = true;
  room.state.tiePendingSeconds = 0;
  room.state.tieAmount = tieAmount;
  room.state.tieBidders = tieBidders;
  room.state.secondsLeft = tieSnipeSecs;
  room.state.snipeActive = true;
  room.state.activeSnipeDelaySeconds = tieSnipeSecs;
  room.state.snipeCount += 1;
  room.state.timerRunning = true;
}

function clearTieState(room: RoomRuntime): void {
  room.state.tieActive = false;
  room.state.tiePendingSeconds = 0;
  room.state.tieAmount = 0;
  room.state.tieBidders = [];
}

function findBlockedUser(room: RoomRuntime, username: string): BlockedTikTokUser | undefined {
  const key = username.replace(/^@/, '').trim().toLowerCase();
  if (!key) return undefined;
  return (room.state.blockedUsers ?? []).find((u) => u.username.toLowerCase() === key);
}

function addBlockedUserToRoom(
  room: RoomRuntime,
  input: {
    username: string;
    avatarUrl?: string | null;
    detectedCountry: string;
    reason: string;
    autoBlocked: boolean;
  }
): BlockedTikTokUser {
  const cleanUser = input.username.replace(/^@/, '').trim().slice(0, 48) || 'blocked_user';
  const existing = findBlockedUser(room, cleanUser);
  if (existing) return existing;

  const record: BlockedTikTokUser = {
    id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username: cleanUser,
    handle: `@${cleanUser}`,
    avatarUrl: sanitizeAvatarUrl(input.avatarUrl),
    detectedCountry: input.detectedCountry || 'FOREIGN',
    reason: input.reason || 'Blocked TikTok bidder',
    blockedAt: nowTimeString(),
    autoBlocked: input.autoBlocked,
  };

  room.state.blockedUsers = [record, ...(room.state.blockedUsers ?? [])].slice(0, 500);
  const activeSlot = getActiveSlot(room.state);
  if (activeSlot.status !== 'sold') {
    const stripped = stripBidderFromSlot(activeSlot, cleanUser);
    room.state.slots = room.state.slots.map((s) => (s.id === stripped.id ? stripped : s));
    const tie = detectTopTie(getTopBidders(stripped));
    if (!tie.isTie) {
      clearTieState(room);
    }
  }
  return record;
}

function processIncomingComment(
  room: RoomRuntime,
  input: {
    username: string;
    nickname?: string | null;
    bio?: string | null;
    regionHint?: string | null;
    languageHint?: string | null;
    text: string;
    avatarUrl?: string | null;
    source: 'tiktok' | 'web' | 'host';
  }
): void {
  const cleanUser = input.username.replace(/^@/, '').trim().slice(0, 48) || 'guest_buyer';
  const cleanText = input.text.trim().slice(0, 280);
  if (!cleanText) return;

  const activeSlot = getActiveSlot(room.state);
  const cleanAvatar = sanitizeAvatarUrl(input.avatarUrl);

  // Check existing blocklist first
  const existingBlock = findBlockedUser(room, cleanUser);
  if (existingBlock) {
    const blockedComment: LiveComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: activeSlot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: cleanAvatar,
      source: input.source,
      text: cleanText,
      timestamp: nowTimeString(),
      isBidAttempt: false,
      parsedBidAmount: null,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: false,
      isBlocked: true,
      detectedCountry: existingBlock.detectedCountry,
      rejectionReason: `Blocked (${existingBlock.detectedCountry})`,
    };
    room.state.comments = [blockedComment, ...room.state.comments].slice(0, 200);
    broadcastFullState(room);
    return;
  }

  // Auto-block foreign TikTok bidders if enabled
  if (room.state.settings.autoBlockForeignBidders) {
    const foreignCheck = detectForeignBidder({
      username: cleanUser,
      nickname: input.nickname,
      bio: input.bio,
      text: cleanText,
      regionHint: input.regionHint,
      languageHint: input.languageHint,
      allowedCountries: room.state.settings.allowedCountries,
    });
    if (foreignCheck.isForeign) {
      const countryCode = foreignCheck.countryCode ?? 'FOREIGN';
      addBlockedUserToRoom(room, {
        username: cleanUser,
        avatarUrl: cleanAvatar,
        detectedCountry: countryCode,
        reason: foreignCheck.reason ?? 'Foreign bidder detected',
        autoBlocked: true,
      });
      const blockedComment: LiveComment = {
        id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slotId: activeSlot.id,
        username: cleanUser,
        handle: `@${cleanUser}`,
        avatarUrl: cleanAvatar,
        source: input.source,
        text: cleanText,
        timestamp: nowTimeString(),
        isBidAttempt: false,
        parsedBidAmount: null,
        isValidBid: false,
        isWinningBid: false,
        isQuestion: false,
        isBlocked: true,
        detectedCountry: countryCode,
        rejectionReason: `Auto-blocked · ${countryCode}`,
      };
      room.state.comments = [blockedComment, ...room.state.comments].slice(0, 200);
      broadcastFullState(room);
      return;
    }
  }

  // Record genuine positive vouches only from real TikTok Live viewers
  if (input.source === 'tiktok' && detectRealVouchComment(cleanText)) {
    const existingVouches = room.state.vouches ?? [];
    const userWinner = room.state.winners.find(
      (w) => w.username.toLowerCase() === cleanUser.toLowerCase()
    );
    const alreadyVouchedSame = existingVouches.some(
      (v) =>
        v.username.toLowerCase() === cleanUser.toLowerCase() &&
        v.message.toLowerCase() === cleanText.toLowerCase()
    );
    if (!alreadyVouchedSame) {
      const regionClean = input.regionHint?.trim().toUpperCase();
      const countryCode =
        regionClean && /^[A-Z]{2}$/.test(regionClean)
          ? regionClean
          : isOwnerRoomId(room.state.roomId)
            ? 'PH'
            : 'GLOBAL';
      const liveVouch: VouchRecord = {
        id: `vouch-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slotId: userWinner?.slotId ?? activeSlot.id,
        slotNumber: userWinner?.slotNumber ?? activeSlot.slotNumber,
        slotTitle: userWinner?.slotTitle ?? activeSlot.title,
        username: cleanUser,
        handle: `@${cleanUser}`,
        avatarUrl: cleanAvatar,
        winningBid: userWinner?.winningBid ?? activeSlot.currentBid,
        message: cleanText,
        countryCode,
        timestamp: nowTimeString(),
        autoGenerated: false,
      };
      room.state.vouches = [liveVouch, ...existingVouches].slice(0, 1000);
      room.state.thankYouMessage = pickRandomThankYouMessage(room.state.thankYouMessage);
    }
  }

  // If the round already has a Top 1 winner, capture their claim comment automatically
  if (
    activeSlot.status === 'sold' &&
    activeSlot.leadingBidder &&
    cleanUser.toLowerCase() === activeSlot.leadingBidder.toLowerCase()
  ) {
    const winnerFeedComment: LiveComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: activeSlot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: cleanAvatar,
      source: input.source,
      text: cleanText,
      timestamp: nowTimeString(),
      isBidAttempt: false,
      parsedBidAmount: null,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: cleanText.includes('?'),
    };
    room.state.slots = room.state.slots.map((s) =>
      s.id === activeSlot.id ? { ...s, winnerComment: cleanText } : s
    );
    room.state.comments = [winnerFeedComment, ...room.state.comments].slice(0, 200);
    broadcastFullState(room);
    return;
  }

  const { updatedSlot, comment } = applyCommentToSlot(
    activeSlot,
    {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: cleanAvatar,
      source: input.source,
      text: cleanText,
      timestamp: nowTimeString(),
    },
    room.state.settings
  );

  room.state.slots = room.state.slots.map((s) => (s.id === updatedSlot.id ? updatedSlot : s));
  room.state.comments = [
    comment,
    ...(comment.isWinningBid
      ? room.state.comments.map((c) => (c.slotId === activeSlot.id ? { ...c, isWinningBid: false } : c))
      : room.state.comments),
  ].slice(0, 200);

  if (comment.isValidBid) {
    const tie = detectTopTie(getTopBidders(updatedSlot));
    if (!tie.isTie) {
      clearTieState(room);
    }
  }

  if (
    comment.isWinningBid &&
    room.state.settings.snipeDelaySeconds > 0 &&
    isSnipePhaseActive(
      room.state.snipeActive,
      room.state.timerRunning,
      room.state.secondsLeft
    )
  ) {
    const activeSnipeSecs =
      typeof room.state.activeSnipeDelaySeconds === 'number' && room.state.activeSnipeDelaySeconds > 0
        ? room.state.activeSnipeDelaySeconds
        : room.state.settings.snipeDelaySeconds;
    room.state.secondsLeft = computeSnipeSecondsLeft(
      room.state.secondsLeft,
      activeSnipeSecs
    );
    room.state.snipeActive = true;
    room.state.activeSnipeDelaySeconds = activeSnipeSecs;
    room.state.snipeCount += 1;
  }

  broadcastFullState(room);
}

function processIncomingGift(
  room: RoomRuntime,
  input: {
    username: string;
    nickname?: string | null;
    bio?: string | null;
    regionHint?: string | null;
    languageHint?: string | null;
    giftName: string;
    giftQuantity?: number;
    giftValue?: number | null;
    reportedUnitValue?: number | null;
    bonusGiftValue?: number;
    bonusSecondsOverride?: number;
    avatarUrl?: string | null;
    source: 'tiktok' | 'web' | 'host';
  }
): void {
  const cleanUser = input.username.replace(/^@+/, '').trim().slice(0, 48) || 'tiktok_gifter';
  const cleanGiftName = input.giftName.trim().slice(0, 48) || 'Gift';
  const cleanQty = Math.max(1, Math.round(input.giftQuantity ?? 1));
  const effectiveValue =
    typeof input.giftValue === 'number' && Number.isFinite(input.giftValue) && input.giftValue > 0
      ? Math.round(input.giftValue)
      : resolveEffectiveGiftValue(
          cleanGiftName,
          input.reportedUnitValue ?? null,
          cleanQty,
          room.state.settings
        );

  const activeSlot = getActiveSlot(room.state);
  const cleanAvatar = sanitizeAvatarUrl(input.avatarUrl);

  const existingBlock = findBlockedUser(room, cleanUser);
  if (existingBlock) {
    const blockedComment: LiveComment = {
      id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: activeSlot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: cleanAvatar,
      source: input.source,
      text: `Sent ${cleanQty > 1 ? `${cleanQty}x ` : ''}${cleanGiftName}${effectiveValue !== null ? ` (${effectiveValue} c)` : ''}`,
      timestamp: nowTimeString(),
      isBidAttempt: true,
      isGift: true,
      giftName: cleanGiftName,
      giftQuantity: cleanQty,
      giftValue: effectiveValue,
      parsedBidAmount: effectiveValue,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: false,
      isBlocked: true,
      detectedCountry: existingBlock.detectedCountry,
      rejectionReason: `Blocked (${existingBlock.detectedCountry})`,
    };
    room.state.comments = [blockedComment, ...room.state.comments].slice(0, 200);
    broadcastFullState(room);
    return;
  }

  if (room.state.settings.autoBlockForeignBidders) {
    const foreignCheck = detectForeignBidder({
      username: cleanUser,
      nickname: input.nickname,
      bio: input.bio,
      text: cleanGiftName,
      regionHint: input.regionHint,
      languageHint: input.languageHint,
      allowedCountries: room.state.settings.allowedCountries,
    });
    if (foreignCheck.isForeign) {
      const countryCode = foreignCheck.countryCode ?? 'FOREIGN';
      addBlockedUserToRoom(room, {
        username: cleanUser,
        avatarUrl: cleanAvatar,
        detectedCountry: countryCode,
        reason: foreignCheck.reason ?? 'Foreign bidder detected',
        autoBlocked: true,
      });
      const blockedComment: LiveComment = {
        id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slotId: activeSlot.id,
        username: cleanUser,
        handle: `@${cleanUser}`,
        avatarUrl: cleanAvatar,
        source: input.source,
        text: `Sent ${cleanQty > 1 ? `${cleanQty}x ` : ''}${cleanGiftName}${effectiveValue !== null ? ` (${effectiveValue} c)` : ''}`,
        timestamp: nowTimeString(),
        isBidAttempt: true,
        isGift: true,
        giftName: cleanGiftName,
        giftQuantity: cleanQty,
        giftValue: effectiveValue,
        parsedBidAmount: effectiveValue,
        isValidBid: false,
        isWinningBid: false,
        isQuestion: false,
        isBlocked: true,
        detectedCountry: countryCode,
        rejectionReason: `Auto-blocked · ${countryCode}`,
      };
      room.state.comments = [blockedComment, ...room.state.comments].slice(0, 200);
      broadcastFullState(room);
      return;
    }
  }

  const qualification = evaluateGiftQualification(cleanGiftName, effectiveValue, room.state.settings);
  if (!qualification.qualifies || effectiveValue === null) {
    const nonQualComment: LiveComment = {
      id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: activeSlot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: cleanAvatar,
      source: input.source,
      text: `Sent ${cleanQty > 1 ? `${cleanQty}x ` : ''}${cleanGiftName}${effectiveValue !== null ? ` (${effectiveValue.toLocaleString('en-US')} c)` : ' (value unverified)'}`,
      timestamp: nowTimeString(),
      isBidAttempt: false,
      isGift: true,
      giftName: cleanGiftName,
      giftQuantity: cleanQty,
      giftValue: effectiveValue,
      timeBonusSeconds: 0,
      parsedBidAmount: effectiveValue,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: false,
      rejectionReason: qualification.reason,
    };
    room.state.comments = [nonQualComment, ...room.state.comments].slice(0, 200);
    broadcastFullState(room);
    return;
  }

  const configuredTiers =
    Array.isArray(room.state.settings.giftExtensionTiers) &&
    room.state.settings.giftExtensionTiers.length > 0
      ? room.state.settings.giftExtensionTiers
      : DEFAULT_GIFT_EXTENSION_TIERS;

  const result = applyGiftToSlot(activeSlot, {
    id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username: cleanUser,
    handle: `@${cleanUser}`,
    avatarUrl: cleanAvatar,
    source: input.source,
    giftName: cleanGiftName,
    giftQuantity: cleanQty,
    giftValue: effectiveValue,
    bonusGiftValue: input.bonusGiftValue,
    extensionTiers: configuredTiers,
    timestamp: nowTimeString(),
  });

  const snipeDelayUpdate = resolveCoinSnipeDelayUpdate({
    giftValue: input.bonusGiftValue ?? effectiveValue,
    customTiers: configuredTiers,
    secondsLeft: room.state.secondsLeft,
    timerRunning: room.state.timerRunning,
    snipeActive: room.state.snipeActive,
    extendMode: room.state.settings.giftExtendMode ?? 'always_when_running',
    isSlotSold: activeSlot.status === 'sold',
    bonusSecondsOverride: input.bonusSecondsOverride,
    currentActiveSnipeDelaySeconds: room.state.activeSnipeDelaySeconds ?? null,
  });

  const effectiveBonusSeconds = snipeDelayUpdate.appliedDelaySeconds;

  const finalComment: LiveComment = {
    ...result.comment,
    timeBonusSeconds: snipeDelayUpdate.tierDelaySeconds,
  };

  room.state.slots = room.state.slots.map((s) =>
    s.id === result.updatedSlot.id ? result.updatedSlot : s
  );
  room.state.comments = [
    finalComment,
    ...(finalComment.isWinningBid
      ? room.state.comments.map((c) => (c.slotId === activeSlot.id ? { ...c, isWinningBid: false } : c))
      : room.state.comments),
  ].slice(0, 200);

  if (activeSlot.status !== 'sold') {
    const tie = detectTopTie(getTopBidders(result.updatedSlot));
    if (!tie.isTie) {
      clearTieState(room);
    }

    // Keep the main Live Bid timer independent from Snipe Delay:
    // - During Phase 1 (!snipeActive), only update the configured coin-tier activeSnipeDelaySeconds; NEVER start snipe or alter secondsLeft.
    // - During Phase 2 (snipeActive), reset/recalculate the Snipe Delay countdown cleanly.
    room.state.secondsLeft = snipeDelayUpdate.nextSecondsLeft;
    room.state.snipeActive = snipeDelayUpdate.nextSnipeActive;
    room.state.activeSnipeDelaySeconds = snipeDelayUpdate.nextActiveSnipeDelaySeconds;

    if (snipeDelayUpdate.snipeTriggered) {
      room.state.snipeCount += 1;
    }

    if (effectiveBonusSeconds > 0) {
      room.state.lastGiftBonus = {
        username: cleanUser,
        giftName: cleanGiftName,
        giftQuantity: cleanQty,
        giftValue: effectiveValue,
        bonusSeconds: effectiveBonusSeconds,
        timestamp: nowTimeString(),
      };
    }

    room.state.lastQualifyingGift = {
      username: cleanUser,
      displayName: input.nickname ?? null,
      giftName: cleanGiftName,
      giftQuantity: cleanQty,
      giftValue: effectiveValue,
      qualifiesForBid: true,
      bonusSeconds: effectiveBonusSeconds,
      timestamp: nowTimeString(),
    };
  }

  broadcastFullState(room);
}

function handleRoomAction(room: RoomRuntime, actionType: string, payload: Record<string, unknown>): void {
  const state = room.state;
  const activeSlot = getActiveSlot(state);

  switch (actionType) {
    case 'comment:submit': {
      processIncomingComment(room, {
        username: typeof payload.username === 'string' ? payload.username : 'web_bidder',
        text: typeof payload.text === 'string' ? payload.text : '',
        source: payload.source === 'host' ? 'host' : 'web',
      });
      break;
    }

    case 'gift:send': {
      const value = typeof payload.giftValue === 'number' ? payload.giftValue : Number(payload.giftValue);
      if (!Number.isFinite(value) || value < 1) return;
      processIncomingGift(room, {
        username: typeof payload.username === 'string' ? payload.username : 'web_gifter',
        giftName: typeof payload.giftName === 'string' ? payload.giftName : 'Gift',
        giftValue: value,
        source: payload.source === 'host' ? 'host' : 'web',
      });
      break;
    }

    case 'timer:toggle': {
      if (activeSlot.status === 'sold') return;
      if (!state.timerRunning && isRoomTrialBlocked(room)) return;
      if (!state.timerRunning && state.secondsLeft <= 0) {
        state.secondsLeft = state.settings.defaultDurationSeconds || activeSlot.durationSeconds;
        state.snipeActive = false;
        state.snipeCount = 0;
        state.activeSnipeDelaySeconds = null;
        clearTieState(room);
      }
      state.timerRunning = !state.timerRunning;
      broadcastFullState(room);
      break;
    }

    case 'timer:extend': {
      if (activeSlot.status === 'sold') return;
      const secs = typeof payload.seconds === 'number' && payload.seconds > 0 ? Math.min(300, payload.seconds) : 15;
      state.secondsLeft += secs;
      broadcastFullState(room);
      break;
    }

    case 'timer:reset': {
      if (isRoomTrialBlocked(room)) return;
      const lockedSecs = state.settings.defaultDurationSeconds || activeSlot.durationSeconds;
      if (activeSlot.status === 'sold') {
        state.slots = state.slots.map((s) =>
          s.id === activeSlot.id
            ? {
                ...s,
                status: 'live',
                durationSeconds: lockedSecs,
                currentBid: 0,
                bidCount: 0,
                leadingBidder: null,
                leadingAvatarUrl: null,
                leadingComment: null,
                winnerComment: null,
                topBidders: [],
              }
            : s
        );
      } else {
        state.slots = state.slots.map((s) =>
          s.id === activeSlot.id ? { ...s, durationSeconds: lockedSecs } : s
        );
      }
      state.secondsLeft = lockedSecs;
      state.timerRunning = true;
      state.snipeActive = false;
      state.snipeCount = 0;
      state.activeSnipeDelaySeconds = null;
      state.lastGiftBonus = null;
      clearTieState(room);
      broadcastFullState(room);
      break;
    }

    case 'timer:setDuration': {
      const secs = typeof payload.seconds === 'number' ? Math.max(10, Math.min(3600, Math.round(payload.seconds))) : 90;
      state.settings.defaultDurationSeconds = secs;
      state.slots = state.slots.map((s) =>
        s.status !== 'sold' ? { ...s, durationSeconds: secs } : s
      );
      if (!state.timerRunning && activeSlot.status !== 'sold') {
        state.secondsLeft = secs;
      }
      broadcastFullState(room);
      break;
    }

    case 'snipe:test': {
      if (activeSlot.status === 'sold') return;
      const snipeSecs = state.settings.snipeDelaySeconds > 0 ? state.settings.snipeDelaySeconds : 15;
      state.snipeActive = !state.snipeActive;
      if (state.snipeActive) {
        state.secondsLeft = snipeSecs;
        state.activeSnipeDelaySeconds = snipeSecs;
        state.snipeCount += 1;
      } else {
        state.activeSnipeDelaySeconds = null;
      }
      broadcastFullState(room);
      break;
    }

    case 'snipe:resetVisual': {
      state.snipeActive = false;
      state.activeSnipeDelaySeconds = null;
      broadcastFullState(room);
      break;
    }

    case 'slot:select': {
      const slotId = typeof payload.slotId === 'string' ? payload.slotId : '';
      const target = state.slots.find((s) => s.id === slotId);
      if (!target) return;
      state.activeSlotId = target.id;
      state.timerRunning = false;
      state.snipeActive = false;
      state.snipeCount = 0;
      state.activeSnipeDelaySeconds = null;
      state.lastGiftBonus = null;
      clearTieState(room);
      state.secondsLeft = target.status === 'sold' ? 0 : target.durationSeconds;
      broadcastFullState(room);
      break;
    }

    case 'slot:goLive': {
      if (isRoomTrialBlocked(room)) return;
      const slotId = typeof payload.slotId === 'string' ? payload.slotId : '';
      const target = state.slots.find((s) => s.id === slotId);
      if (!target) return;
      const lockedSecs = state.settings.defaultDurationSeconds || target.durationSeconds;
      state.slots = state.slots.map((s) => {
        if (s.id === slotId) {
          return {
            ...s,
            status: 'live',
            durationSeconds: lockedSecs,
            winnerComment: null,
          };
        }
        if (s.status === 'live') return { ...s, status: 'queued' };
        return s;
      });
      state.activeSlotId = target.id;
      state.secondsLeft = lockedSecs;
      state.timerRunning = true;
      state.snipeActive = false;
      state.snipeCount = 0;
      state.activeSnipeDelaySeconds = null;
      state.lastGiftBonus = null;
      clearTieState(room);
      broadcastFullState(room);
      break;
    }

    case 'slot:advanceNext': {
      const nextId = getNextQueuedSlotId(state.slots, activeSlot.id);
      if (!nextId) return;
      handleRoomAction(room, 'slot:goLive', { slotId: nextId });
      break;
    }

    case 'slot:create': {
      const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 100) : '';
      if (!title) return;
      const category = typeof payload.category === 'string' ? payload.category.trim().slice(0, 48) || 'General' : 'General';
      const startingBid = typeof payload.startingBid === 'number' && payload.startingBid >= 0 ? Math.round(payload.startingBid) : 100;
      const minIncrement = typeof payload.minIncrement === 'number' && payload.minIncrement >= 1 ? Math.round(payload.minIncrement) : 10;
      const durationSeconds = typeof payload.durationSeconds === 'number' && payload.durationSeconds >= 10 ? Math.round(payload.durationSeconds) : state.settings.defaultDurationSeconds;
      const nextIdx = state.slots.length + 1;
      const newSlot: AuctionSlot = {
        id: `slot-${Date.now()}`,
        slotNumber: `SLOT ${String(nextIdx).padStart(2, '0')}`,
        title,
        category,
        startingBid,
        currentBid: 0,
        minIncrement,
        bidCount: 0,
        leadingBidder: null,
        leadingAvatarUrl: null,
        leadingComment: null,
        topBidders: [],
        status: 'queued',
        durationSeconds,
      };
      state.slots = [...state.slots, newSlot];
      broadcastFullState(room);
      break;
    }

    case 'slot:clearBid': {
      if (activeSlot.status === 'sold') return;
      state.slots = state.slots.map((s) =>
        s.id === activeSlot.id
          ? {
              ...s,
              currentBid: 0,
              bidCount: 0,
              leadingBidder: null,
              leadingAvatarUrl: null,
              leadingComment: null,
              winnerComment: null,
              topBidders: [],
            }
          : s
      );
      state.snipeActive = false;
      state.snipeCount = 0;
      state.activeSnipeDelaySeconds = null;
      state.lastGiftBonus = null;
      clearTieState(room);
      broadcastFullState(room);
      break;
    }

    case 'winner:lock': {
      lockWinnerForActiveSlot(room);
      broadcastFullState(room);
      break;
    }

    case 'winner:toggleClaim': {
      const winnerId = typeof payload.winnerId === 'string' ? payload.winnerId : '';
      state.winners = state.winners.map((w) =>
        w.id === winnerId
          ? {
              ...w,
              claimStatus: w.claimStatus === 'Claimed' ? 'Pending Claim' : 'Claimed',
            }
          : w
      );
      broadcastFullState(room);
      break;
    }

    case 'settings:update': {
      const incoming = (payload.settings ?? payload) as Partial<StreamSettings>;
      const nextTiers: GiftExtensionTier[] | undefined = Array.isArray(incoming.giftExtensionTiers)
        ? incoming.giftExtensionTiers
            .filter(
              (t): t is GiftExtensionTier =>
                Boolean(t) &&
                typeof t.minValue === 'number' &&
                Number.isFinite(t.minValue) &&
                t.minValue > 0 &&
                typeof t.addSeconds === 'number' &&
                Number.isFinite(t.addSeconds) &&
                t.addSeconds >= 0
            )
            .map((t) => ({
              minValue: Math.min(1_000_000, Math.round(t.minValue)),
              addSeconds: Math.min(600, Math.round(t.addSeconds)),
            }))
            .slice(0, 10)
        : undefined;

      let nextOverrides: Record<string, number> | undefined;
      if (
        incoming.giftValueOverrides &&
        typeof incoming.giftValueOverrides === 'object' &&
        !Array.isArray(incoming.giftValueOverrides)
      ) {
        nextOverrides = {};
        for (const [k, v] of Object.entries(incoming.giftValueOverrides)) {
          const cleanName = String(k).trim().slice(0, 48);
          if (cleanName && typeof v === 'number' && Number.isFinite(v) && v > 0) {
            nextOverrides[cleanName] = Math.min(1_000_000, Math.round(v));
          }
        }
      }

      const nextSettings: StreamSettings = {
        ...state.settings,
        ...(typeof incoming.currencySymbol === 'string' ? { currencySymbol: incoming.currencySymbol.trim().slice(0, 5) || 'c' } : {}),
        ...(typeof incoming.defaultDurationSeconds === 'number' ? { defaultDurationSeconds: Math.max(10, Math.min(3600, Math.round(incoming.defaultDurationSeconds))) } : {}),
        ...(typeof incoming.noMinimum === 'boolean' ? { noMinimum: incoming.noMinimum } : {}),
        ...(typeof incoming.snipeDelaySeconds === 'number' ? { snipeDelaySeconds: Math.max(0, Math.min(120, Math.round(incoming.snipeDelaySeconds))) } : {}),
        ...(typeof incoming.tieCheckSeconds === 'number' ? { tieCheckSeconds: Math.max(1, Math.min(15, Math.round(incoming.tieCheckSeconds))) } : {}),
        ...(typeof incoming.tieSnipeBonusSeconds === 'number' ? { tieSnipeBonusSeconds: Math.max(5, Math.min(180, Math.round(incoming.tieSnipeBonusSeconds))) } : {}),
        ...(typeof incoming.autoLockOnZero === 'boolean' ? { autoLockOnZero: incoming.autoLockOnZero } : {}),
        ...(typeof incoming.autoBlockForeignBidders === 'boolean'
          ? { autoBlockForeignBidders: incoming.autoBlockForeignBidders }
          : {}),
        ...(typeof incoming.blockAntiVouchComments === 'boolean'
          ? { blockAntiVouchComments: incoming.blockAntiVouchComments }
          : {}),
        ...(Array.isArray(incoming.allowedCountries)
          ? {
              allowedCountries: incoming.allowedCountries
                .map((c) => String(c).trim().toUpperCase().slice(0, 6))
                .filter(Boolean)
                .slice(0, 25),
            }
          : {}),
        ...(typeof incoming.allowNumericOnlyBids === 'boolean' ? { allowNumericOnlyBids: incoming.allowNumericOnlyBids } : {}),
        ...(Array.isArray(incoming.bidKeywords)
          ? {
              bidKeywords: incoming.bidKeywords
                .map((k) => String(k).trim().toLowerCase())
                .filter(Boolean)
                .slice(0, 20),
            }
          : {}),
        ...(typeof incoming.giftsQualifyForBids === 'boolean'
          ? { giftsQualifyForBids: incoming.giftsQualifyForBids }
          : {}),
        ...(typeof incoming.minGiftValue === 'number' && Number.isFinite(incoming.minGiftValue)
          ? { minGiftValue: Math.max(1, Math.min(1_000_000, Math.round(incoming.minGiftValue))) }
          : {}),
        ...(incoming.giftFilterMode && ['all', 'allowlist'].includes(incoming.giftFilterMode)
          ? { giftFilterMode: incoming.giftFilterMode }
          : {}),
        ...(Array.isArray(incoming.qualifyingGifts)
          ? {
              qualifyingGifts: incoming.qualifyingGifts
                .map((g) => String(g).trim().slice(0, 48))
                .filter(Boolean)
                .slice(0, 50),
            }
          : {}),
        ...(nextOverrides !== undefined ? { giftValueOverrides: nextOverrides } : {}),
        ...(nextTiers !== undefined ? { giftExtensionTiers: nextTiers } : {}),
        ...(incoming.giftExtendMode && ['always_when_running', 'snipe_only'].includes(incoming.giftExtendMode)
          ? { giftExtendMode: incoming.giftExtendMode }
          : {}),
        ...(incoming.baseTheme && ['gold', 'violet', 'crimson', 'emerald', 'obsidian', 'rainbow'].includes(incoming.baseTheme)
          ? { baseTheme: incoming.baseTheme }
          : {}),
        ...(incoming.snipeTheme && ['gold', 'violet', 'crimson', 'emerald', 'obsidian', 'rainbow'].includes(incoming.snipeTheme)
          ? { snipeTheme: incoming.snipeTheme }
          : {}),
        ...(incoming.snipeActionMode && ['none', 'theme', 'media'].includes(incoming.snipeActionMode)
          ? { snipeActionMode: incoming.snipeActionMode }
          : {}),
        ...('baseMediaUrl' in incoming
          ? {
              baseMediaUrl: sanitizeMediaUrl(incoming.baseMediaUrl),
              baseMediaType: sanitizeMediaUrl(incoming.baseMediaUrl) ? (incoming.baseMediaType ?? 'image') : null,
            }
          : {}),
        ...('snipeMediaUrl' in incoming
          ? {
              snipeMediaUrl: sanitizeMediaUrl(incoming.snipeMediaUrl),
              snipeMediaType: sanitizeMediaUrl(incoming.snipeMediaUrl) ? (incoming.snipeMediaType ?? 'image') : null,
            }
          : {}),
        ...(typeof incoming.overlayTitle === 'string'
          ? { overlayTitle: incoming.overlayTitle.trim().slice(0, 32) || 'KENSUI' }
          : {}),
      };
      state.settings = nextSettings;
      if (typeof incoming.defaultDurationSeconds === 'number') {
        state.slots = state.slots.map((s) =>
          s.status !== 'sold' ? { ...s, durationSeconds: nextSettings.defaultDurationSeconds } : s
        );
        if (!state.timerRunning && activeSlot.status !== 'sold') {
          state.secondsLeft = nextSettings.defaultDurationSeconds;
        }
      }
      if (nextSettings.snipeActionMode === 'none') {
        state.snipeActive = false;
        state.activeSnipeDelaySeconds = null;
      } else if (typeof incoming.snipeDelaySeconds === 'number' && !state.snipeActive) {
        state.activeSnipeDelaySeconds = null;
      }
      broadcastFullState(room);
      break;
    }

    case 'user:block': {
      const username = typeof payload.username === 'string' ? payload.username : '';
      if (!username.trim()) return;
      const detectedCountry =
        typeof payload.detectedCountry === 'string' && payload.detectedCountry.trim()
          ? payload.detectedCountry.trim().toUpperCase().slice(0, 12)
          : 'MANUAL';
      const reason =
        typeof payload.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim().slice(0, 100)
          : 'Blocked by host';
      addBlockedUserToRoom(room, {
        username,
        avatarUrl: typeof payload.avatarUrl === 'string' ? payload.avatarUrl : null,
        detectedCountry,
        reason,
        autoBlocked: false,
      });
      broadcastFullState(room);
      break;
    }

    case 'user:unblock': {
      const target = typeof payload.username === 'string' ? payload.username.replace(/^@/, '').trim().toLowerCase() : '';
      if (!target) return;
      room.state.blockedUsers = (room.state.blockedUsers ?? []).filter(
        (u) => u.username.toLowerCase() !== target
      );
      broadcastFullState(room);
      break;
    }

    case 'user:clearBlocked': {
      room.state.blockedUsers = [];
      broadcastFullState(room);
      break;
    }

    case 'vouch:add': {
      const rawUser = typeof payload.username === 'string' ? payload.username.replace(/^@/, '').trim() : '';
      const cleanUser = rawUser.slice(0, 48) || 'robux_winner';
      const countryCode =
        typeof payload.countryCode === 'string' && payload.countryCode.trim()
          ? payload.countryCode.trim().toUpperCase().slice(0, 8)
          : 'PH';
      const rawMessage = typeof payload.message === 'string' ? payload.message.trim() : '';
      const fallbackTemplate = pickRandomVouchTemplate(undefined, countryCode);
      const message = rawMessage.slice(0, 180) || fallbackTemplate.message;
      const winningBid =
        typeof payload.winningBid === 'number' && Number.isFinite(payload.winningBid) && payload.winningBid > 0
          ? Math.round(payload.winningBid)
          : activeSlot.currentBid > 0
            ? activeSlot.currentBid
            : 100;

      const vouch: VouchRecord = {
        id: `vouch-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slotId: activeSlot.id,
        slotNumber: activeSlot.slotNumber,
        slotTitle: activeSlot.title,
        username: cleanUser,
        handle: `@${cleanUser}`,
        avatarUrl: null,
        winningBid,
        message,
        countryCode,
        timestamp: nowTimeString(),
        autoGenerated: !rawMessage,
      };
      room.state.vouches = [vouch, ...(room.state.vouches ?? [])].slice(0, 1000);
      room.state.thankYouMessage = pickRandomThankYouMessage(room.state.thankYouMessage);
      broadcastFullState(room);
      break;
    }

    case 'room:clearDemo': {
      const demoNames = new Set(['demo_ken', 'demo-ken', 'owner_test', 'gifter_one', 'gifter_two', 'gifter_tie', 'whale_vip']);
      state.comments = state.comments.filter((c) => c.source !== 'host');
      state.winners = state.winners.filter((w) => !demoNames.has(w.username.toLowerCase()));
      state.slots = state.slots.map((s) => {
        if (s.leadingBidder && demoNames.has(s.leadingBidder.toLowerCase())) {
          return {
            ...s,
            currentBid: 0,
            bidCount: 0,
            leadingBidder: null,
            leadingAvatarUrl: null,
            leadingComment: null,
            winnerComment: null,
            topBidders: [],
            status: s.id === state.activeSlotId ? 'live' : 'queued',
          };
        }
        return s;
      });
      state.lastGiftBonus = null;
      state.lastQualifyingGift = null;
      clearTieState(room);
      broadcastFullState(room);
      break;
    }

    case 'room:reset': {
      const preservedTikTok = state.tiktok;
      const fresh = cloneDefaultState(state.roomId);
      fresh.tiktok = preservedTikTok;
      room.state = fresh;
      broadcastFullState(room);
      break;
    }

    default:
      break;
  }
}

function clearRoomReconnectTimer(room: RoomRuntime): void {
  if (room.reconnectTimer) {
    clearTimeout(room.reconnectTimer);
    room.reconnectTimer = null;
  }
}

function markRealEventReceivedDiagnostic(room: RoomRuntime, detail: string): void {
  const nextCount = room.state.tiktok.receivedEventsCount ?? 0;
  const updated = setDiagnosticStage(
    room.state.tiktok.diagnostics ?? room.lastDiagnostics ?? createDiagnosticSkeleton(),
    'events_received',
    {
      status: 'pass',
      detail: `Received ${nextCount} live event(s) · Latest: ${detail.slice(0, 80)}`,
    }
  );
  room.lastDiagnostics = updated;
  room.state.tiktok.diagnostics = updated;
}

function recordProcessedTikTokEvent(
  room: RoomRuntime,
  ev: TikTokNormalizedEvent,
  summary: string
): boolean {
  if (room.processedEventIds.has(ev.id)) {
    return false;
  }
  room.processedEventIds.add(ev.id);
  if (room.processedEventIds.size > 2000) {
    const oldest = room.processedEventIds.values().next().value;
    if (oldest) room.processedEventIds.delete(oldest);
  }
  room.state.tiktok.receivedEventsCount = (room.state.tiktok.receivedEventsCount ?? 0) + 1;
  room.state.tiktok.lastEventAt = nowTimeString();
  room.state.tiktok.lastEventSummary = summary.slice(0, 120);
  markRealEventReceivedDiagnostic(room, summary);
  return true;
}

async function disconnectTikTok(room: RoomRuntime, manual = true): Promise<void> {
  room.connectEpoch += 1;
  room.connectInFlight = false;
  if (manual) {
    room.manualDisconnect = true;
    room.reconnectAttempts = 0;
    clearRoomReconnectTimer(room);
  }
  room.giftStreaks.clear();
  if (room.tiktokConn) {
    const oldConn = room.tiktokConn;
    room.tiktokConn = null;
    try {
      await oldConn.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
  room.state.tiktok = {
    ...room.state.tiktok,
    status: 'disconnected',
    roomId: null,
    viewerCount: 0,
    error: null,
    errorCode: null,
    connectedAt: null,
    connectedAtIso: null,
    reconnectAttempt: 0,
  };
  broadcastFullState(room);
}

function attachTikTokEventListeners(
  room: RoomRuntime,
  conn: TikTokLiveConnection,
  username: string
): void {
  const getRoomId = () => room.state.tiktok.roomId ?? (conn.roomId ? String(conn.roomId) : null);

  conn.on(WebcastEvent.CHAT, (data) => {
    if (room.tiktokConn !== conn) return;
    const norm = normalizeChatEvent(data as unknown as Parameters<typeof normalizeChatEvent>[0], getRoomId());
    if (!norm) return;
    if (
      !recordProcessedTikTokEvent(
        room,
        norm.normalized,
        `Chat · @${norm.normalized.username}: ${norm.normalized.text ?? ''}`
      )
    ) {
      return;
    }
    processIncomingComment(room, {
      username: norm.normalized.username,
      nickname: norm.normalized.displayName,
      bio: norm.bio,
      regionHint: norm.regionHint,
      languageHint: norm.languageHint,
      text: norm.normalized.text ?? '',
      avatarUrl: norm.avatarUrl,
      source: 'tiktok',
    });
  });

  conn.on(WebcastEvent.GIFT, (data) => {
    if (room.tiktokConn !== conn) return;
    const availableGifts = (conn.state as unknown as { availableGifts?: unknown })?.availableGifts;
    const parsed = normalizeGiftEvent(
      data as unknown as Parameters<typeof normalizeGiftEvent>[0],
      getRoomId(),
      availableGifts as Parameters<typeof normalizeGiftEvent>[2]
    );

    if (!recordProcessedTikTokEvent(
      room,
      parsed.normalized,
      `Gift · @${parsed.normalized.username} sent ${parsed.normalized.giftName ?? 'Gift'}`
    )) {
      return;
    }

    let deltaCount = parsed.repeatCount;
    const configuredTiers =
      Array.isArray(room.state.settings.giftExtensionTiers) &&
      room.state.settings.giftExtensionTiers.length > 0
        ? room.state.settings.giftExtensionTiers
        : DEFAULT_GIFT_EXTENSION_TIERS;

    const unitForBonus = resolveEffectiveGiftValue(
      parsed.normalized.giftName ?? 'Gift',
      parsed.unitValue,
      1,
      room.state.settings
    );
    let bonusSecondsOverride =
      unitForBonus !== null
        ? getGiftTimeBonusSeconds(unitForBonus * parsed.repeatCount, configuredTiers)
        : 0;

    let bonusGiftValueForSnipe = unitForBonus !== null ? unitForBonus * deltaCount : undefined;

    if (parsed.isStreakable && (data as { groupId?: string | number }).groupId !== undefined && (data as { groupId?: string | number }).groupId !== '') {
      const prev = room.giftStreaks.get(parsed.streakKey) ?? {
        lastRepeat: 0,
        highestBonusAwarded: 0,
      };
      deltaCount = Math.max(0, parsed.repeatCount - prev.lastRepeat);
      if (deltaCount === 0 && !parsed.repeatEnd) {
        broadcast(room, 'tiktok:status', room.state.tiktok);
        return;
      }

      const cumulativeStreakValue =
        unitForBonus !== null ? unitForBonus * parsed.repeatCount : null;
      const tierBonus =
        cumulativeStreakValue !== null
          ? getGiftTimeBonusSeconds(cumulativeStreakValue, configuredTiers)
          : 0;
      bonusSecondsOverride = tierBonus;
      if (cumulativeStreakValue !== null) {
        bonusGiftValueForSnipe = cumulativeStreakValue;
      }

      if (parsed.repeatEnd) {
        room.giftStreaks.delete(parsed.streakKey);
      } else {
        room.giftStreaks.set(parsed.streakKey, {
          lastRepeat: parsed.repeatCount,
          highestBonusAwarded: Math.max(prev.highestBonusAwarded, tierBonus),
        });
        if (room.giftStreaks.size > 500) {
          const oldest = room.giftStreaks.keys().next().value;
          if (oldest) room.giftStreaks.delete(oldest);
        }
      }
      if (deltaCount === 0) {
        broadcast(room, 'tiktok:status', room.state.tiktok);
        return;
      }
    }

    processIncomingGift(room, {
      username: parsed.normalized.username,
      nickname: parsed.normalized.displayName,
      bio: parsed.bio,
      regionHint: parsed.regionHint,
      giftName: parsed.normalized.giftName ?? 'TikTok Gift',
      giftQuantity: deltaCount,
      reportedUnitValue: parsed.unitValue,
      bonusGiftValue: bonusGiftValueForSnipe,
      bonusSecondsOverride,
      avatarUrl: parsed.avatarUrl,
      source: 'tiktok',
    });
  });

  conn.on(WebcastEvent.LIKE, (data) => {
    if (room.tiktokConn !== conn) return;
    const ev = normalizeSimpleEvent('like', data as unknown as Parameters<typeof normalizeSimpleEvent>[1], getRoomId());
    if (recordProcessedTikTokEvent(room, ev, `Like · @${ev.username}${ev.likeCount ? ` (×${ev.likeCount})` : ''}`)) {
      broadcast(room, 'tiktok:status', room.state.tiktok);
    }
  });

  conn.on(WebcastEvent.FOLLOW, (data) => {
    if (room.tiktokConn !== conn) return;
    const ev = normalizeSimpleEvent('follow', data as unknown as Parameters<typeof normalizeSimpleEvent>[1], getRoomId());
    if (recordProcessedTikTokEvent(room, ev, `Follow · @${ev.username}`)) {
      broadcast(room, 'tiktok:status', room.state.tiktok);
    }
  });

  conn.on(WebcastEvent.SHARE, (data) => {
    if (room.tiktokConn !== conn) return;
    const ev = normalizeSimpleEvent('share', data as unknown as Parameters<typeof normalizeSimpleEvent>[1], getRoomId());
    if (recordProcessedTikTokEvent(room, ev, `Share · @${ev.username}`)) {
      broadcast(room, 'tiktok:status', room.state.tiktok);
    }
  });

  conn.on(WebcastEvent.MEMBER, (data) => {
    if (room.tiktokConn !== conn) return;
    const ev = normalizeSimpleEvent('member', data as unknown as Parameters<typeof normalizeSimpleEvent>[1], getRoomId());
    if (recordProcessedTikTokEvent(room, ev, `Joined · @${ev.username}`)) {
      broadcast(room, 'tiktok:status', room.state.tiktok);
    }
  });

  conn.on(WebcastEvent.ROOM_USER, (data) => {
    if (room.tiktokConn !== conn) return;
    const rawUserSeq = data as unknown as {
      viewerCount?: number;
      total?: number | string | bigint;
      totalUser?: number | string | bigint;
    };
    const viewerCount = Number(rawUserSeq.viewerCount ?? rawUserSeq.total ?? rawUserSeq.totalUser ?? 0) || 0;
    room.state.tiktok.viewerCount = viewerCount;
    room.state.tiktok.receivedEventsCount = (room.state.tiktok.receivedEventsCount ?? 0) + 1;
    room.state.tiktok.lastEventAt = nowTimeString();
    const summary = `Viewers · ${viewerCount.toLocaleString('en-US')}`;
    room.state.tiktok.lastEventSummary = summary;
    markRealEventReceivedDiagnostic(room, summary);
    broadcast(room, 'tiktok:status', room.state.tiktok);
  });

  conn.on(WebcastEvent.STREAM_END, () => {
    if (room.tiktokConn === conn) {
      room.manualDisconnect = true;
      clearRoomReconnectTimer(room);
      room.tiktokConn = null;
      room.giftStreaks.clear();
      room.state.tiktok = {
        ...room.state.tiktok,
        status: 'offline',
        errorCode: 'STREAM_ENDED',
        error: `TikTok LIVE for @${username} has ended.`,
        connectedAt: null,
        connectedAtIso: null,
        lastEventAt: nowTimeString(),
        lastEventSummary: 'Stream ended',
      };
      broadcastFullState(room);
    }
  });

  conn.on(ControlEvent.DISCONNECTED, () => {
    if (room.tiktokConn !== conn) return;
    room.tiktokConn = null;
    if (room.manualDisconnect) {
      room.state.tiktok = {
        ...room.state.tiktok,
        status: 'disconnected',
        connectedAt: null,
        connectedAtIso: null,
      };
      broadcastFullState(room);
      return;
    }
    if (room.reconnectAttempts < 4) {
      const attempt = room.reconnectAttempts;
      room.reconnectAttempts += 1;
      const delayMs = Math.min(20000, 3000 * Math.pow(2, attempt));
      room.state.tiktok = {
        ...room.state.tiktok,
        status: 'reconnecting',
        reconnectAttempt: room.reconnectAttempts,
        errorCode: 'WEBSOCKET_FAILURE',
        error: `TikTok stream interrupted — reconnecting (${room.reconnectAttempts}/4)...`,
      };
      broadcastFullState(room);
      clearRoomReconnectTimer(room);
      room.reconnectTimer = setTimeout(() => {
        if (!room.manualDisconnect && !room.connectInFlight) {
          void connectTikTok(room, username, true);
        }
      }, delayMs);
    } else {
      room.state.tiktok = {
        ...room.state.tiktok,
        status: 'error',
        reconnectAttempt: room.reconnectAttempts,
        errorCode: 'WEBSOCKET_FAILURE',
        error: `Lost connection to @${username}'s TikTok LIVE after retries. Tap Connect to try again.`,
        connectedAt: null,
        connectedAtIso: null,
      };
      broadcastFullState(room);
    }
  });

  conn.on(ControlEvent.ERROR, (err) => {
    const message = err instanceof Error ? err.message : String(err ?? 'TikTok stream error');
    if (room.tiktokConn === conn && room.state.tiktok.status !== 'connected') {
      room.state.tiktok.error = message;
    }
  });
}

function applyAuthStagesToDiagnostics(
  diagnostics: TikTokDiagnosticStage[],
  room: RoomRuntime,
  fallbackTarget?: string
): TikTokDiagnosticStage[] {
  const authStatus = room.state.tiktok.accountAuthStatus ?? 'disconnected';
  const account = room.state.tiktok.account ?? null;
  let next = diagnostics;

  if (authStatus === 'connected' && account) {
    next = setDiagnosticStage(next, 'auth_initiated', {
      status: 'pass',
      detail: 'TikTok Login Kit v2 authorization initiated',
    });
    next = setDiagnosticStage(next, 'auth_completed', {
      status: 'pass',
      detail: 'Authorization code exchanged securely on backend',
    });
    next = setDiagnosticStage(next, 'identity_verified', {
      status: 'pass',
      detail: account.username
        ? `Verified @${account.username} (${account.displayName})`
        : `Verified ${account.displayName} (open_id verified; user.info.profile handle optional)`,
    });
  } else if (authStatus === 'waiting') {
    next = setDiagnosticStage(next, 'auth_initiated', {
      status: 'pass',
      detail: 'Authorization popup opened — awaiting user confirmation',
    });
    next = setDiagnosticStage(next, 'auth_completed', {
      status: 'pending',
      detail: 'Waiting for TikTok callback verification...',
    });
    next = setDiagnosticStage(next, 'identity_verified', {
      status: 'pending',
      detail: 'Waiting for authorization...',
    });
  } else if (authStatus === 'error') {
    next = setDiagnosticStage(next, 'auth_initiated', {
      status: 'pass',
      detail: 'TikTok Login Kit v2 authorization attempted',
    });
    next = setDiagnosticStage(next, 'auth_completed', {
      status: 'fail',
      detail: room.state.tiktok.accountAuthError ?? 'Authorization failed',
    });
    next = setDiagnosticStage(next, 'identity_verified', {
      status: 'skip',
      detail: 'Account identity not verified',
    });
  } else {
    next = setDiagnosticStage(next, 'auth_initiated', {
      status: 'skip',
      detail: 'Direct public room connection (TikTok Login Kit optional)',
    });
    next = setDiagnosticStage(next, 'auth_completed', {
      status: 'skip',
      detail: 'Skipped (no Login Kit token required for public LIVE lookup)',
    });
    next = setDiagnosticStage(next, 'identity_verified', {
      status: 'skip',
      detail: fallbackTarget
        ? `Manual public target "${fallbackTarget.slice(0, 60)}"`
        : 'Connect TikTok account or enter @username / LIVE URL',
    });
  }
  return next;
}

async function connectTikTok(
  room: RoomRuntime,
  rawInput: string,
  isAutoReconnect = false,
  methodOverride?: TikTokConnectionMethod
): Promise<TikTokConnectionStatus> {
  if (room.connectInFlight && !isAutoReconnect) {
    return room.state.tiktok;
  }

  clearRoomReconnectTimer(room);
  if (!isAutoReconnect) {
    room.manualDisconnect = false;
    room.reconnectAttempts = 0;
  }

  const connectionMethod: TikTokConnectionMethod =
    methodOverride === 'eulerstream' || methodOverride === 'direct'
      ? methodOverride
      : room.state.tiktok.connectionMethod === 'eulerstream'
        ? 'eulerstream'
        : 'direct';

  // Clean up any existing session before starting the new attempt
  await disconnectTikTok(room, false);
  room.manualDisconnect = false;

  const epoch = room.connectEpoch;
  room.connectInFlight = true;
  const apiKey = getConfiguredSignApiKey();
  const signingKeyConfigured = Boolean(apiKey);
  const oauthConfigured = getTikTokOAuthConfig().configured;

  let diagnostics = applyAuthStagesToDiagnostics(createDiagnosticSkeleton(), room, rawInput.trim());

  try {
    const parseStart = Date.now();
    const target = await resolveTikTokTargetInput(rawInput);
    if (!target.valid) {
      diagnostics = setDiagnosticStage(diagnostics, 'room_resolved', {
        status: 'fail',
        detail: target.error ?? 'Invalid TikTok username, LIVE URL, or Room ID.',
        durationMs: Date.now() - parseStart,
      });
      room.lastDiagnostics = diagnostics;
      room.state.tiktok = {
        ...room.state.tiktok,
        status: 'error',
        username: rawInput.trim(),
        creatorDisplayName: null,
        creatorRegion: null,
        roomTitle: null,
        roomId: null,
        viewerCount: 0,
        error: target.error ?? 'Enter a valid TikTok @username or Live URL.',
        errorCode: 'INVALID_INPUT',
        connectedAt: null,
        connectedAtIso: null,
        signingKeyConfigured,
        oauthConfigured,
        connectionMethod,
        resolutionSource: null,
        diagnostics,
      };
      broadcastFullState(room);
      return room.state.tiktok;
    }

    const displayUser = target.username || (target.roomId ? `room_${target.roomId}` : rawInput.trim());

    diagnostics = setDiagnosticStage(diagnostics, 'provider_initialized', {
      status: connectionMethod === 'eulerstream' && !apiKey ? 'warn' : 'pass',
      detail:
        connectionMethod === 'eulerstream'
          ? apiKey
            ? 'EulerStream managed provider initialized (server API key active)'
            : 'EulerStream selected without server EULERSTREAM_API_KEY (using public rate-limited pool)'
          : apiKey
            ? 'Direct TikTok connector initialized (server signing fallback ready)'
            : 'Direct TikTok connector initialized',
    });

    room.lastDiagnostics = diagnostics;
    room.state.tiktok = {
      ...room.state.tiktok,
      status: isAutoReconnect ? 'reconnecting' : 'resolving',
      username: displayUser,
      creatorDisplayName: null,
      creatorRegion: null,
      roomTitle: null,
      roomId: target.roomId,
      viewerCount: 0,
      error: isAutoReconnect ? room.state.tiktok.error : null,
      errorCode: null,
      connectedAt: null,
      connectedAtIso: null,
      lastEventAt: room.state.tiktok.lastEventAt ?? null,
      lastEventSummary: room.state.tiktok.lastEventSummary ?? null,
      receivedEventsCount: 0,
      reconnectAttempt: room.reconnectAttempts,
      signingKeyConfigured,
      oauthConfigured,
      connectionMethod,
      resolutionSource: null,
      diagnostics,
    };
    broadcastFullState(room);

    const probeConn = createConnectorInstance(target.username || displayUser, {
      fetchRoomInfoOnConnect: false,
      apiKey,
      method: connectionMethod,
    });
    const probe = await probeTikTokRoomResolution(target, probeConn, apiKey, {
      bypassOfflineCache: !isAutoReconnect,
      method: connectionMethod,
    });
    const resolvedUsername = probe.username || displayUser;

    if (room.connectEpoch !== epoch) {
      return room.state.tiktok;
    }

    if (!probe.ok && probe.classifiedError) {
      diagnostics = setDiagnosticStage(diagnostics, 'room_resolved', {
        status: 'fail',
        detail: `${probe.classifiedError.code}: ${probe.classifiedError.rawSummary}`,
        durationMs: probe.probeDurationMs,
      });
      room.lastDiagnostics = diagnostics;
      room.state.tiktok = {
        ...room.state.tiktok,
        status: probe.classifiedError.status,
        username: resolvedUsername,
        creatorDisplayName: probe.creatorDisplayName ?? null,
        creatorRegion: probe.creatorRegion ?? null,
        roomTitle: probe.roomTitle ?? null,
        roomId: probe.roomId,
        viewerCount: 0,
        error: probe.classifiedError.message,
        errorCode: probe.classifiedError.code,
        connectedAt: null,
        connectedAtIso: null,
        signingKeyConfigured,
        oauthConfigured,
        connectionMethod,
        resolutionSource: probe.source,
        diagnostics,
      };
      broadcastFullState(room);
      return room.state.tiktok;
    }

    diagnostics = setDiagnosticStage(diagnostics, 'room_resolved', {
      status: probe.roomId ? 'pass' : 'warn',
      detail: probe.roomId
        ? `Resolved roomId=${probe.roomId} via ${probe.source}${probe.creatorRegion ? ` (${probe.creatorRegion})` : ''}`
        : `Proceeding via ${probe.source} route`,
      durationMs: probe.probeDurationMs,
    });

    room.state.tiktok = {
      ...room.state.tiktok,
      status: isAutoReconnect ? 'reconnecting' : 'connecting',
      username: resolvedUsername,
      creatorDisplayName: probe.creatorDisplayName ?? null,
      creatorRegion: probe.creatorRegion ?? null,
      roomTitle: probe.roomTitle ?? null,
      roomId: probe.roomId,
      viewerCount: probe.viewerCount,
      signingKeyConfigured,
      oauthConfigured,
      connectionMethod,
      resolutionSource: probe.source,
      diagnostics,
    };
    broadcastFullState(room);

    const wsStart = Date.now();
    const attemptStreamConnect = async () => {
      const conn = createConnectorInstance(resolvedUsername, {
        fetchRoomInfoOnConnect: false,
        apiKey,
        method: connectionMethod,
      });
      if (room.connectEpoch !== epoch) {
        await conn.disconnect().catch(() => {});
        return { aborted: true as const };
      }
      room.tiktokConn = conn;
      attachTikTokEventListeners(room, conn, resolvedUsername);
      try {
        const state = await conn.connect(probe.roomId ?? undefined);
        if (room.connectEpoch !== epoch || room.tiktokConn !== conn) {
          await conn.disconnect().catch(() => {});
          return { aborted: true as const };
        }
        if (!conn.isConnected) {
          throw new Error('TikTok WebSocket stream did not reach connected state.');
        }
        return { aborted: false as const, conn, state };
      } catch (err) {
        if (room.tiktokConn === conn) {
          room.tiktokConn = null;
        }
        await conn.disconnect().catch(() => {});
        throw err;
      }
    };

    const isRetryableError = (code: string, liveConfirmed: boolean): boolean => {
      if (
        code === 'WEBSOCKET_FAILURE' ||
        code === 'NETWORK_TIMEOUT' ||
        code === 'ROOM_ID_RESOLUTION_FAILED' ||
        code === 'UNKNOWN_ERROR'
      ) {
        return true;
      }
      if (code === 'CREATOR_OFFLINE' && liveConfirmed) {
        return true;
      }
      return false;
    };

    let lastErr: unknown = null;
    for (let attemptIdx = 0; attemptIdx < 2; attemptIdx++) {
      try {
        const result = await attemptStreamConnect();
        if (result.aborted) {
          return room.state.tiktok;
        }
        const state = result.state;
        const rawRoomInfo = state?.roomInfo as
          | {
              user_count?: number;
              title?: string;
              region?: string;
              owner?: { nickname?: string; region?: string };
            }
          | undefined;
        const finalRoomId = state?.roomId ? String(state.roomId) : probe.roomId ?? null;
        const finalUser = resolvedUsername;
        const viewerCount = Number(rawRoomInfo?.user_count ?? probe.viewerCount ?? 0) || 0;
        const finalDisplayName = probe.creatorDisplayName ?? rawRoomInfo?.owner?.nickname ?? null;
        const finalRegion =
          probe.creatorRegion ?? rawRoomInfo?.owner?.region ?? rawRoomInfo?.region ?? null;
        const finalRoomTitle = probe.roomTitle ?? rawRoomInfo?.title ?? null;
        const nowIso = new Date().toISOString();

        diagnostics = setDiagnosticStage(diagnostics, 'stream_connected', {
          status: 'pass',
          detail: `WebSocket stream active (roomId=${finalRoomId ?? 'resolved'}${attemptIdx > 0 ? ', retry succeeded' : ''})`,
          durationMs: Date.now() - wsStart,
        });
        const alreadyReceived = room.state.tiktok.receivedEventsCount ?? 0;
        diagnostics = setDiagnosticStage(diagnostics, 'events_received', {
          status: alreadyReceived > 0 ? 'pass' : 'pending',
          detail:
            alreadyReceived > 0
              ? `Received ${alreadyReceived} initial stream event(s)`
              : 'WebSocket connected — waiting for first real LIVE event...',
        });
        room.lastDiagnostics = diagnostics;
        room.reconnectAttempts = 0;

        room.state.tiktok = {
          ...room.state.tiktok,
          status: 'connected',
          username: finalUser,
          creatorDisplayName: finalDisplayName,
          creatorRegion: finalRegion,
          roomTitle: finalRoomTitle,
          roomId: finalRoomId,
          viewerCount,
          error: null,
          errorCode: null,
          connectedAt: nowTimeString(),
          connectedAtIso: nowIso,
          lastEventAt: nowTimeString(),
          lastEventSummary:
            alreadyReceived > 0 ? room.state.tiktok.lastEventSummary : `Connected to @${finalUser}`,
          receivedEventsCount: alreadyReceived,
          reconnectAttempt: 0,
          signingKeyConfigured,
          oauthConfigured,
          connectionMethod,
          resolutionSource: probe.source,
          diagnostics,
        };
        broadcastFullState(room);
        return room.state.tiktok;
      } catch (err) {
        lastErr = err;
        const classifiedAttempt = classifyTikTokError(err, resolvedUsername, {
          wafBlocked: probe.wafBlocked,
          hasApiKey: signingKeyConfigured,
        });
        if (
          attemptIdx === 0 &&
          room.connectEpoch === epoch &&
          isRetryableError(classifiedAttempt.code, Boolean(probe.roomId && probe.isLive))
        ) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          if (room.connectEpoch !== epoch) {
            return room.state.tiktok;
          }
          continue;
        }
        break;
      }
    }

    const classified = classifyTikTokError(lastErr, resolvedUsername, {
      wafBlocked: probe.wafBlocked,
      hasApiKey: signingKeyConfigured,
    });
    diagnostics = setDiagnosticStage(diagnostics, 'stream_connected', {
      status: 'fail',
      detail: `${classified.code}: ${classified.rawSummary}`,
      durationMs: Date.now() - wsStart,
    });
    diagnostics = setDiagnosticStage(diagnostics, 'events_received', {
      status: 'skip',
      detail: 'Stream did not connect',
    });
    room.lastDiagnostics = diagnostics;

    room.state.tiktok = {
      ...room.state.tiktok,
      status: classified.status,
      username: resolvedUsername,
      creatorDisplayName: probe.creatorDisplayName ?? null,
      creatorRegion: probe.creatorRegion ?? null,
      roomTitle: probe.roomTitle ?? null,
      roomId: probe.roomId,
      viewerCount: 0,
      error: classified.message,
      errorCode: classified.code,
      connectedAt: null,
      connectedAtIso: null,
      signingKeyConfigured,
      oauthConfigured,
      connectionMethod,
      resolutionSource: probe.source,
      diagnostics,
    };
    broadcastFullState(room);
    return room.state.tiktok;
  } finally {
    room.connectInFlight = false;
  }
}

// Authoritative 1-second singleton server countdown loop across all active rooms
let countdownInterval: ReturnType<typeof setInterval> | null = null;

function startAuthoritativeCountdownLoop(): void {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  countdownInterval = setInterval(() => {
    for (const room of rooms.values()) {
      const state = room.state;
      const activeSlot = getActiveSlot(state);
      if (activeSlot.status === 'sold') continue;

      if (!state.timerRunning) continue;

      if (state.secondsLeft <= 1) {
        // Phase 1 (Live Bid) finished -> automatically enter Phase 2 (Snipe Delay) if enabled
        const phase2SnipeDelay =
          state.settings.snipeDelaySeconds <= 0
            ? 0
            : typeof state.activeSnipeDelaySeconds === 'number' && state.activeSnipeDelaySeconds > 0
              ? state.activeSnipeDelaySeconds
              : state.settings.snipeDelaySeconds;
        if (!state.snipeActive && phase2SnipeDelay > 0) {
          state.snipeActive = true;
          state.snipeCount = 1;
          state.activeSnipeDelaySeconds = phase2SnipeDelay;
          state.secondsLeft = phase2SnipeDelay;
          state.timerRunning = true;
          broadcastFullState(room);
          continue;
        }

        // Phase 2 (Snipe Delay) or Snipe OFF finished -> check Tie, else lock Winner
        const tie = detectTopTie(getTopBidders(activeSlot));
        if (tie.isTie) {
          triggerTieExtension(room, tie.tieAmount, tie.tieBidders);
          broadcastFullState(room);
          continue;
        }

        state.secondsLeft = 0;
        state.timerRunning = false;
        state.snipeActive = false;
        state.activeSnipeDelaySeconds = null;
        clearTieState(room);
        if (state.settings.autoLockOnZero && activeSlot.leadingBidder) {
          lockWinnerForActiveSlot(room);
        } else if (activeSlot.bidCount > 0) {
          consumeTrialRoundForRoom(room, `${activeSlot.id}:zero:${state.winners.length}`);
        }
        broadcastFullState(room);
      } else {
        state.secondsLeft -= 1;
        broadcast(room, 'timer:tick', {
          secondsLeft: state.secondsLeft,
          timerRunning: state.timerRunning,
          snipeActive: state.snipeActive,
          snipeCount: state.snipeCount,
          activeSnipeDelaySeconds: state.activeSnipeDelaySeconds ?? null,
          tieActive: state.tieActive,
          tiePendingSeconds: state.tiePendingSeconds,
        });
      }
    }
  }, 1000);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '18mb' }));

  app.use('/api', (req, res, next) => {
    const ip = getClientIp(req);
    if (!checkApiRateLimit(ip)) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }

    // Verify Origin matches Host AND require explicit AJAX/API header on mutating API calls to block CSRF
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origin = req.header('origin');
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const expectedHost = String(
            req.header('x-forwarded-host') ?? req.header('host') ?? ''
          )
            .split(',')[0]
            .trim()
            .toLowerCase();
          if (expectedHost && originHost !== expectedHost) {
            res.status(403).json({ error: 'Forbidden cross-origin request.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
      }
      const hasSessionCookie = Boolean(parseCookies(req)[SESSION_COOKIE_NAME]);
      const contentType = String(req.header('content-type') ?? '').toLowerCase();
      const hasApiIntent =
        contentType.includes('application/json') ||
        Boolean(req.header('authorization')) ||
        req.header('x-requested-with') === 'kentok';
      if (hasSessionCookie && !hasApiIntent) {
        res.status(403).json({ error: 'Missing required API request header.' });
        return;
      }
    }

    if (req.path !== '/health' && req.path !== '/access/status') {
      const { blocked } = isRequestBlocked(req);
      if (blocked) {
        res.status(403).json({
          ok: false,
          blocked: true,
          blockedRef: signBlockedRef(blocked.deviceHash),
          error: 'Access permanently denied for this device.',
        });
        return;
      }
    }

    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  const getTokenForRequest = (req: express.Request, allowCookie = true): string =>
    getRequestSessionToken(req, allowCookie);

  const formatOwnerKeysResponse = () => ({
    keylessEnabled: false,
    keys: [...accessPolicy.keys]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((k) => {
        const usage = getKeyTrialUsage(k.code, k);
        return {
          ...k,
          maxDevices: k.maxDevices !== undefined ? k.maxDevices : 1,
          boundDevices: getBoundDevicesForKey(k.code),
          trialLimit: usage.trialLimit,
          trialUsed: usage.trialUsed,
        };
      }),
  });

  app.get('/api/access/status', (req, res) => {
    const { blocked, desc } = isRequestBlocked(req);
    if (blocked) {
      clearSessionCookie(req, res);
      res.json({
        keylessEnabled: false,
        role: 'locked' as AccessRole,
        deviceBlocked: true,
        blockedRef: signBlockedRef(blocked.deviceHash),
        ownerSetupRequired: false,
        envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
        keyInfo: null,
      });
      return;
    }
    const uaHash = computeUaHash(req);
    const roomParam = typeof req.query.room === 'string' ? req.query.room : undefined;
    const isOverlayReq = req.query.overlay === '1';
    const rawToken = getTokenForRequest(req, true);
    const status = resolveTokenAccess(
      rawToken,
      desc.deviceHash,
      isOverlayReq ? roomParam : undefined,
      uaHash
    );
    const roomMatched =
      status.role === 'owner' || status.role === 'key' || status.role === 'overlay'
        ? !roomParam || isRoomAuthorizedForAccess(status, roomParam) || status.role === 'key'
        : false;
    if (rawToken && (status.role === 'locked' || (!roomMatched && isOverlayReq))) {
      if (!isOverlayReq) {
        clearSessionCookie(req, res);
      }
    }
    if (!status.deviceBlocked) {
      recordTrackedDevice(req, {
        role: status.role === 'locked' ? 'visitor' : status.role,
        keyCode: status.keyInfo?.code ?? undefined,
        keyLabel: status.keyInfo?.label ?? undefined,
        lastAction: `GET /api/access/status (${status.role})`,
      });
    }
    res.json({
      keylessEnabled: false,
      role: status.role,
      ...(status.assignedRoomId ? { assignedRoomId: status.assignedRoomId } : {}),
      deviceBlocked: Boolean(status.deviceBlocked),
      ownerSetupRequired: status.deviceBlocked ? false : isOwnerSetupRequired(),
      envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
      keyInfo: status.keyInfo ?? null,
    });
  });

  app.post('/api/access/logout', (req, res) => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const rawToken = getTokenForRequest(req, true);
    const status = resolveTokenAccess(rawToken, desc.deviceHash, undefined, uaHash);
    if (status.sessionId) {
      accessPolicy.activeSessions = (accessPolicy.activeSessions ?? []).filter(
        (s) => s.sessionId !== status.sessionId
      );
      saveAccessPolicy();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true, role: 'locked' as AccessRole });
  });

  // One-time first-run Owner password claim when KENTOK_OWNER_PASSWORD is unset and no password is stored yet
  app.post('/api/access/setup', (req, res) => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const ip = desc.ip;
    if (isDeviceBlocked(desc.deviceHash)) {
      res.status(403).json({
        ok: false,
        blocked: true,
        error: 'Access permanently denied for this device.',
      });
      return;
    }

    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ ok: false, error: 'Too many attempts. Try again later.' });
      return;
    }

    if (!isOwnerSetupRequired()) {
      const rec = recordTrackedDevice(req, {
        lastAction: 'Blocked setup probe',
        incrementFail: true,
        suspectReason: 'Attempted owner setup after lock',
      });
      appendSecurityEvent({
        type: 'privilege_escalation',
        deviceHash: desc.deviceHash,
        deviceLabel: desc.deviceLabel,
        ipPreview: desc.ipPreview,
        message: 'Device probed /api/access/setup after owner password was already locked',
      });
      if (rec.failedAttempts >= 4) {
        blockDeviceInternal({
          deviceHash: desc.deviceHash,
          deviceLabel: desc.deviceLabel,
          ipPreview: desc.ipPreview,
          reason: 'Auto-blocked: repeated attempts to hijack locked owner setup',
          autoBlocked: true,
        });
      } else {
        saveAccessPolicy();
      }
      res.status(403).json({
        ok: false,
        error: 'Owner password is already configured.',
      });
      return;
    }

    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'Owner password must be between 8 and 128 characters.',
      });
      return;
    }

    if (isRetiredLegacyPassword(rawPassword)) {
      res.status(400).json({
        ok: false,
        error: 'Choose a new password instead of the retired legacy password.',
      });
      return;
    }

    accessPolicy.ownerAuth = hashOwnerPassword(rawPassword);
    accessPolicy.sessionEpoch = (accessPolicy.sessionEpoch ?? 1) + 1;
    accessPolicy.activeSessions = [];
    recordTrackedDevice(req, {
      role: 'owner',
      keyCode: null,
      keyLabel: 'Owner Master Password',
      lastAction: 'Claimed Owner Setup',
      resetFailures: true,
    });
    saveAccessPolicy();
    clearAuthFailures(ip);
    broadcastAccessPolicy();

    const issued = createSessionToken({
      role: 'owner',
      deviceHash: desc.deviceHash,
      uaHash,
      roomId: 'main',
    });
    setSessionCookie(req, res, issued.token, issued.exp);
    res.json({
      ok: true,
      token: issued.token,
      assignedRoomId: issued.assignedRoomId ?? 'main',
      keylessEnabled: false,
      role: 'owner' as AccessRole,
      deviceBlocked: false,
      ownerSetupRequired: false,
      envOwnerConfigured: false,
      keyInfo: null,
    });
  });

  app.post('/api/access/verify', (req, res) => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const ip = desc.ip;
    const deviceHash = desc.deviceHash;

    if (isDeviceBlocked(deviceHash)) {
      clearSessionCookie(req, res);
      res.status(403).json({
        ok: false,
        blocked: true,
        error: 'Access permanently denied for this device.',
      });
      return;
    }

    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      const created = blockDeviceInternal({
        deviceHash,
        ipHash: desc.ipHash,
        deviceLabel: desc.deviceLabel,
        ipPreview: desc.ipPreview,
        reason: 'Auto-blocked: brute-force password/key guessing attempts exceeded limit',
        autoBlocked: true,
      });
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        ok: false,
        blocked: true,
        blockedRef: signBlockedRef(created.deviceHash),
        error: 'Device blocked due to repeated failed attempts.',
      });
      return;
    }

    const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!rawKey) {
      res.status(400).json({ ok: false, error: 'Enter an access key or owner password.' });
      return;
    }

    if (verifyOwnerPassword(rawKey)) {
      clearAuthFailures(ip);
      recordTrackedDevice(req, {
        role: 'owner',
        keyCode: null,
        keyLabel: 'Owner Master Password',
        lastAction: 'Owner Login',
        resetFailures: true,
      });
      saveAccessPolicy();
      const issued = createSessionToken({
        role: 'owner',
        deviceHash,
        uaHash,
        roomId: 'main',
      });
      setSessionCookie(req, res, issued.token, issued.exp);
      res.json({
        ok: true,
        token: issued.token,
        assignedRoomId: issued.assignedRoomId ?? 'main',
        keylessEnabled: false,
        role: 'owner' as AccessRole,
        deviceBlocked: false,
        ownerSetupRequired: false,
        envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
        keyInfo: null,
      });
      return;
    }

    const recordFailAndMaybeAutoBan = (opts: {
      eventType: SecurityEventRecord['type'];
      message: string;
      suspectReason?: string;
      keyCode?: string | null;
      autoBanAt?: number;
      autoBanReason: string;
    }) => {
      recordAuthFailure(ip);
      const rec = recordTrackedDevice(req, {
        lastAction: opts.message,
        incrementFail: true,
        suspectReason: opts.suspectReason,
        keyCode: opts.keyCode,
      });
      appendSecurityEvent({
        type: opts.eventType,
        deviceHash,
        deviceLabel: desc.deviceLabel,
        ipPreview: desc.ipPreview,
        message: opts.message,
        keyCode: opts.keyCode ?? null,
      });
      if (rec.failedAttempts >= (opts.autoBanAt ?? AUTH_MAX_FAILURES)) {
        blockDeviceInternal({
          deviceHash,
          deviceLabel: desc.deviceLabel,
          ipPreview: desc.ipPreview,
          reason: opts.autoBanReason,
          autoBlocked: true,
          keyCode: opts.keyCode ?? null,
        });
      } else {
        saveAccessPolicy();
      }
    };

    const signedCheck = verifySignedAccessKey(rawKey);
    if (signedCheck) {
      if (signedCheck.status === 'revoked') {
        recordFailAndMaybeAutoBan({
          eventType: 'auth_fail',
          message: `Attempted revoked key (${signedCheck.code ?? 'signed'})`,
          suspectReason: 'Attempted revoked access key',
          keyCode: signedCheck.code ?? null,
          autoBanAt: 3,
          autoBanReason: 'Auto-blocked: repeated attempts with revoked key',
        });
        clearSessionCookie(req, res);
        res.status(401).json({ ok: false, error: 'This key has been revoked by the owner.' });
        return;
      }
      if (signedCheck.status === 'exhausted') {
        clearSessionCookie(req, res);
        res.status(403).json({
          ok: false,
          error: 'Trial allowance for this key has been exhausted and access was revoked.',
        });
        return;
      }
      if (signedCheck.status === 'expired') {
        recordFailAndMaybeAutoBan({
          eventType: 'auth_fail',
          message: `Attempted expired key (${signedCheck.code ?? 'signed'})`,
          keyCode: signedCheck.code ?? null,
          autoBanReason: 'Auto-blocked: repeated failed login attempts',
        });
        clearSessionCookie(req, res);
        res.status(401).json({ ok: false, error: 'This key has expired.' });
        return;
      }
      if (signedCheck.status === 'valid' && signedCheck.code && signedCheck.duration) {
        const existingSessionForBrowser = (accessPolicy.activeSessions ?? []).find(
          (s) =>
            s.role === 'key' &&
            s.uaHash === uaHash &&
            s.keyCode?.toUpperCase() === signedCheck.code?.toUpperCase() &&
            s.epoch === (accessPolicy.sessionEpoch ?? 1)
        );
        const bindCandidate = existingSessionForBrowser?.deviceHash ?? deviceHash;
        const devCheck = checkAndBindDevice(
          signedCheck.code,
          signedCheck.maxDevices,
          bindCandidate,
          true
        );
        if (!devCheck.allowed) {
          recordFailAndMaybeAutoBan({
            eventType: 'key_leak',
            message: `Possible leaked key (${signedCheck.code}): device-limit exceeded (${devCheck.activeDevices}/${devCheck.limit})`,
            suspectReason: 'Key sharing / device-limit exceeded',
            keyCode: signedCheck.code,
            autoBanAt: 2,
            autoBanReason: `Auto-blocked: repeated leaked-key attempt (${signedCheck.code})`,
          });
          res.status(403).json({
            ok: false,
            error: `Device limit reached (${devCheck.activeDevices}/${devCheck.limit} devices). Contact owner to reset devices.`,
          });
          return;
        }
        clearAuthFailures(ip);
        const keyInfo = {
          id: signedCheck.id ?? `global-${signedCheck.code}`,
          code: signedCheck.code,
          duration: signedCheck.duration,
          label: signedCheck.label ?? 'Global Key',
          expiresAt: signedCheck.expiresAt ?? null,
          maxDevices: signedCheck.maxDevices ?? null,
          activeDevices: devCheck.activeDevices,
          trialLimit: signedCheck.trialLimit ?? null,
          trialUsed: signedCheck.trialUsed ?? 0,
        };
        recordTrackedDevice(req, {
          role: 'key',
          keyCode: keyInfo.code,
          keyLabel: keyInfo.label,
          lastAction: `Key Login (${keyInfo.code})`,
          resetFailures: true,
        });
        saveAccessPolicy();
        const issued = createSessionToken({
          role: 'key',
          deviceHash: bindCandidate,
          uaHash,
          keyId: keyInfo.id,
          keyCode: keyInfo.code,
          expiresAt: keyInfo.expiresAt,
        });
        const assignedRoom = issued.assignedRoomId ?? allocateUniqueRoomId();
        const assignedRuntime = getOrCreateRoom(assignedRoom);
        assignedRuntime.ownerKeyCode = keyInfo.code.toUpperCase();
        setSessionCookie(req, res, issued.token, issued.exp);
        res.json({
          ok: true,
          token: issued.token,
          assignedRoomId: assignedRoom,
          keylessEnabled: false,
          role: 'key' as AccessRole,
          deviceBlocked: false,
          ownerSetupRequired: isOwnerSetupRequired(),
          envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
          keyInfo,
        });
        return;
      }
      recordFailAndMaybeAutoBan({
        eventType: 'forged_token',
        message: 'Submitted malformed or forged KEN-key signature',
        suspectReason: 'Forged access key signature',
        autoBanAt: 3,
        autoBanReason: 'Auto-blocked: forged access key signature attempts',
      });
      res.status(401).json({ ok: false, error: 'Invalid access key.' });
      return;
    }

    const matched = accessPolicy.keys.find((k) =>
      timingSafeEqualStrings(k.code.toLowerCase(), rawKey.toLowerCase())
    );
    if (!matched) {
      recordFailAndMaybeAutoBan({
        eventType: 'auth_fail',
        message: 'Failed password / access key verification',
        autoBanReason: 'Auto-blocked: repeated invalid password or key attempts',
      });
      res.status(401).json({ ok: false, error: 'Invalid access key or owner password.' });
      return;
    }
    if (isKeyTrialExhausted(matched.code, matched)) {
      clearSessionCookie(req, res);
      res.status(403).json({
        ok: false,
        error: 'Trial allowance for this key has been exhausted and access was revoked.',
      });
      return;
    }
    if (matched.revoked) {
      recordFailAndMaybeAutoBan({
        eventType: 'auth_fail',
        message: `Attempted revoked key (${matched.code})`,
        suspectReason: 'Attempted revoked access key',
        keyCode: matched.code,
        autoBanAt: 3,
        autoBanReason: 'Auto-blocked: repeated attempts with revoked key',
      });
      clearSessionCookie(req, res);
      res.status(401).json({ ok: false, error: 'This key has been revoked by the owner.' });
      return;
    }
    if (matched.expiresAt !== null && matched.expiresAt <= Date.now()) {
      recordFailAndMaybeAutoBan({
        eventType: 'auth_fail',
        message: `Attempted expired key (${matched.code})`,
        keyCode: matched.code,
        autoBanReason: 'Auto-blocked: repeated failed login attempts',
      });
      clearSessionCookie(req, res);
      res.status(401).json({ ok: false, error: 'This key has expired.' });
      return;
    }

    const existingSessionForCustom = (accessPolicy.activeSessions ?? []).find(
      (s) =>
        s.role === 'key' &&
        s.uaHash === uaHash &&
        s.keyCode?.toUpperCase() === matched.code.toUpperCase() &&
        s.epoch === (accessPolicy.sessionEpoch ?? 1)
    );
    const customBindCandidate = existingSessionForCustom?.deviceHash ?? deviceHash;
    const limit = matched.maxDevices !== undefined ? matched.maxDevices : 1;
    const devCheck = checkAndBindDevice(matched.code, limit, customBindCandidate, true);
    if (!devCheck.allowed) {
      recordFailAndMaybeAutoBan({
        eventType: 'key_leak',
        message: `Possible leaked key (${matched.code}): device-limit exceeded (${devCheck.activeDevices}/${devCheck.limit})`,
        suspectReason: 'Key sharing / device-limit exceeded',
        keyCode: matched.code,
        autoBanAt: 2,
        autoBanReason: `Auto-blocked: repeated leaked-key attempt (${matched.code})`,
      });
      res.status(403).json({
        ok: false,
        error: `Device limit reached (${devCheck.activeDevices}/${devCheck.limit} devices). Contact owner to reset devices.`,
      });
      return;
    }

    clearAuthFailures(ip);
    const usage = getKeyTrialUsage(matched.code, matched);
    const keyInfo = {
      id: matched.id,
      code: matched.code,
      duration: matched.duration,
      label: matched.label,
      expiresAt: matched.expiresAt,
      maxDevices: limit ?? null,
      activeDevices: devCheck.activeDevices,
      trialLimit: usage.trialLimit,
      trialUsed: usage.trialUsed,
    };
    recordTrackedDevice(req, {
      role: 'key',
      keyCode: keyInfo.code,
      keyLabel: keyInfo.label,
      lastAction: `Key Login (${keyInfo.code})`,
      resetFailures: true,
    });
    saveAccessPolicy();
    const issued = createSessionToken({
      role: 'key',
      deviceHash: customBindCandidate,
      uaHash,
      keyId: keyInfo.id,
      keyCode: keyInfo.code,
      expiresAt: keyInfo.expiresAt,
    });
    const assignedRoom = issued.assignedRoomId ?? allocateUniqueRoomId();
    const assignedRuntime = getOrCreateRoom(assignedRoom);
    assignedRuntime.ownerKeyCode = keyInfo.code.toUpperCase();
    setSessionCookie(req, res, issued.token, issued.exp);
    res.json({
      ok: true,
      token: issued.token,
      assignedRoomId: assignedRoom,
      keylessEnabled: false,
      role: 'key' as AccessRole,
      deviceBlocked: false,
      ownerSetupRequired: isOwnerSetupRequired(),
      envOwnerConfigured: Boolean(getEnvOwnerMasterKey()),
      keyInfo,
    });
  });

  // Scoped read-only overlay token minting (for OBS Browser Source)
  app.post('/api/access/overlay-token', (req, res) => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(getTokenForRequest(req, true), desc.deviceHash, undefined, uaHash);
    if (!canControlWithStatus(access)) {
      res.status(403).json({ error: 'Authentication required to generate an overlay token.' });
      return;
    }

    const requestedRoom = typeof req.body?.roomId === 'string' ? req.body.roomId.trim() : '';
    const roomId = requestedRoom
      ? normalizeRoomId(requestedRoom)
      : access.role === 'key' && access.assignedRoomId
        ? access.assignedRoomId
        : 'main';

    if (!isRoomAuthorizedForAccess(access, roomId)) {
      res.status(403).json({ error: 'Not authorized to generate an overlay URL for another user room.' });
      return;
    }

    const requestedKeyId = typeof req.body?.keyId === 'string' ? req.body.keyId : '';
    let keyCode: string | undefined;
    let keyId: string | undefined;
    let expiresAt: number | null | undefined;

    if (access.role === 'key' && access.keyInfo) {
      keyCode = access.keyInfo.code;
      keyId = access.keyInfo.id;
      expiresAt = access.keyInfo.expiresAt;
    } else if (access.role === 'owner' && requestedKeyId) {
      const targetKey = accessPolicy.keys.find((k) => k.id === requestedKeyId && !k.revoked);
      if (targetKey) {
        keyCode = targetKey.code;
        keyId = targetKey.id;
        expiresAt = targetKey.expiresAt;
      }
    }

    const overlayToken = issueSessionToken({
      role: 'overlay',
      deviceHash: 'obs-overlay',
      roomId,
      keyId,
      keyCode,
      expiresAt,
    });
    res.json({ ok: true, overlayToken, roomId });
  });

  app.post('/api/access/verify-overlay', (req, res) => {
    const rawOverlayToken = typeof req.body?.overlayToken === 'string' ? req.body.overlayToken.trim() : '';
    const roomId = normalizeRoomId(typeof req.body?.roomId === 'string' ? req.body.roomId : 'main');
    const deviceHash = computeServerDeviceId(req);
    const status = resolveTokenAccess(rawOverlayToken, deviceHash, roomId);
    if (status.role !== 'overlay') {
      res.status(401).json({ ok: false, error: 'Invalid or expired overlay link.' });
      return;
    }
    res.json({
      ok: true,
      token: rawOverlayToken,
      role: 'overlay' as AccessRole,
      roomId: status.authorizedRoomId ?? roomId,
    });
  });

  const requireOwnerAccess = (req: express.Request, res: express.Response): boolean => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const status = resolveTokenAccess(getTokenForRequest(req, true), desc.deviceHash, undefined, uaHash);
    if (status.deviceBlocked) {
      res.status(403).json({ blocked: true, error: 'Access permanently denied for this device.' });
      return false;
    }
    if (status.role !== 'owner') {
      if (status.role === 'key' || status.role === 'overlay' || status.tamperedToken) {
        const eventType = status.tamperedToken ? 'forged_token' : 'privilege_escalation';
        const msg = status.tamperedToken
          ? `Tampered session token on owner route (${req.path})`
          : `Non-owner (${status.role}) attempted owner route (${req.path})`;
        const rec = recordTrackedDevice(req, {
          lastAction: msg,
          incrementFail: true,
          suspectReason: msg,
        });
        appendSecurityEvent({
          type: eventType,
          deviceHash: desc.deviceHash,
          deviceLabel: desc.deviceLabel,
          ipPreview: desc.ipPreview,
          message: msg,
        });
        if (rec.failedAttempts >= 2) {
          blockDeviceInternal({
            deviceHash: desc.deviceHash,
            deviceLabel: desc.deviceLabel,
            ipPreview: desc.ipPreview,
            reason: `Auto-blocked: ${msg}`,
            autoBlocked: true,
          });
        } else {
          saveAccessPolicy();
        }
      }
      res.status(403).json({ error: 'Owner authentication required.' });
      return false;
    }
    return true;
  };

  app.post('/api/owner/password', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    if (getEnvOwnerMasterKey()) {
      res.status(400).json({
        ok: false,
        error: 'Owner password is managed by KENTOK_OWNER_PASSWORD in Secrets.',
      });
      return;
    }

    const ip = getClientIp(req);
    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ ok: false, error: 'Too many attempts. Try again later.' });
      return;
    }

    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!verifyOwnerPassword(currentPassword)) {
      recordAuthFailure(ip);
      res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      return;
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ ok: false, error: 'New password must be 8 to 128 characters.' });
      return;
    }

    if (isRetiredLegacyPassword(newPassword)) {
      res.status(400).json({ ok: false, error: 'Choose a new password instead of the retired legacy password.' });
      return;
    }

    clearAuthFailures(ip);
    accessPolicy.ownerAuth = hashOwnerPassword(newPassword);
    accessPolicy.sessionEpoch = (accessPolicy.sessionEpoch ?? 1) + 1;
    accessPolicy.activeSessions = [];
    saveAccessPolicy();
    broadcastAccessPolicy();

    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const issued = createSessionToken({ role: 'owner', deviceHash, uaHash, roomId: 'main' });
    setSessionCookie(req, res, issued.token, issued.exp);
    res.json({ ok: true, token: issued.token });
  });

  app.get('/api/owner/keys', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    res.json(formatOwnerKeysResponse());
  });

  app.post('/api/owner/keys/keyless', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    accessPolicy.keylessEnabled = false;
    saveAccessPolicy();
    broadcastAccessPolicy();
    res.json(formatOwnerKeysResponse());
  });

  app.post('/api/owner/keys/generate', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const rawDuration = String(req.body?.duration ?? '1d').trim().toLowerCase() as AccessKeyDuration;
    const duration: AccessKeyDuration =
      rawDuration in KEY_DURATION_MS ? rawDuration : '1d';
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 48) : '';
    const customRaw = typeof req.body?.customCode === 'string' ? req.body.customCode.trim() : '';
    const maxDevices = normalizeMaxDevices(req.body?.maxDevices, 1);
    const trialLimit = normalizeTrialLimit(req.body?.trialLimit);

    const now = Date.now();
    const ttlMs = KEY_DURATION_MS[duration];
    const expiresAt = ttlMs === null ? null : now + ttlMs;

    let code = customRaw
      ? customRaw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
      : generateAccessKeyCode(duration, expiresAt, maxDevices);

    if (!code || verifyOwnerPassword(code) || isRetiredLegacyPassword(code)) {
      code = generateAccessKeyCode(duration, expiresAt, maxDevices);
    }

    if (accessPolicy.keys.some((k) => k.code.toLowerCase() === code.toLowerCase())) {
      code = customRaw
        ? `${code}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : generateAccessKeyCode(duration, expiresAt, maxDevices);
    }

    const record: AccessKeyRecord = {
      id: crypto.randomUUID(),
      code,
      duration,
      label: label || `${duration === 'lifetime' ? 'Lifetime' : duration.toUpperCase()} Key`,
      createdAt: now,
      expiresAt,
      revoked: false,
      maxDevices,
      trialLimit,
      trialUsed: 0,
    };

    accessPolicy.keys = [record, ...accessPolicy.keys].slice(0, 200);
    saveAccessPolicy();

    res.json({
      key: {
        ...record,
        boundDevices: getBoundDevicesForKey(record.code),
      },
      ...formatOwnerKeysResponse(),
    });
  });

  app.post('/api/owner/keys/reset-devices', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const target = accessPolicy.keys.find((k) => k.id === id);
    if (target && accessPolicy.keyDevices) {
      delete accessPolicy.keyDevices[target.code.toUpperCase()];
      saveAccessPolicy();
      broadcastAccessPolicy();
    }
    res.json(formatOwnerKeysResponse());
  });

  app.post('/api/owner/keys/revoke', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const revoked = typeof req.body?.revoked === 'boolean' ? req.body.revoked : true;
    const target = accessPolicy.keys.find((k) => k.id === id);
    if (target) {
      const upper = target.code.toUpperCase();
      const revokedSet = new Set(accessPolicy.revokedCodes ?? []);
      if (revoked) {
        revokedSet.add(upper);
        purgeSessionsForKey(upper, 'This access key has been revoked by the owner.');
      } else {
        revokedSet.delete(upper);
      }
      accessPolicy.revokedCodes = Array.from(revokedSet).slice(-500);
    }
    accessPolicy.keys = accessPolicy.keys.map((k) => (k.id === id ? { ...k, revoked } : k));
    saveAccessPolicy();
    broadcastAccessPolicy();
    res.json(formatOwnerKeysResponse());
  });

  app.delete('/api/owner/keys/:id', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const id = req.params.id;
    const target = accessPolicy.keys.find((k) => k.id === id);
    if (target) {
      const upper = target.code.toUpperCase();
      const revokedSet = new Set(accessPolicy.revokedCodes ?? []);
      revokedSet.add(upper);
      accessPolicy.revokedCodes = Array.from(revokedSet).slice(-500);
      if (accessPolicy.keyDevices) {
        delete accessPolicy.keyDevices[upper];
      }
      purgeSessionsForKey(upper, 'This access key has been deleted by the owner.');
    }
    accessPolicy.keys = accessPolicy.keys.filter((k) => k.id !== id);
    saveAccessPolicy();
    broadcastAccessPolicy();
    res.json(formatOwnerKeysResponse());
  });

  app.get('/api/owner/devices', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const currentDeviceHash = computeServerDeviceId(req);
    res.json({
      currentDeviceHash,
      devices: accessPolicy.trackedDevices ?? [],
      blockedDevices: accessPolicy.blockedDevices ?? [],
      securityEvents: accessPolicy.securityEvents ?? [],
    });
  });

  app.post('/api/owner/devices/block', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const currentDeviceHash = computeServerDeviceId(req);
    const targetHash = typeof req.body?.deviceHash === 'string' ? req.body.deviceHash.trim() : '';
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 180)
        : 'Blocked by owner (suspected leak/crack)';

    if (!targetHash) {
      res.status(400).json({ error: 'Missing deviceHash.' });
      return;
    }
    if (targetHash === currentDeviceHash) {
      res.status(400).json({ error: 'Cannot block your current active owner device.' });
      return;
    }

    blockDeviceInternal({
      deviceHash: targetHash,
      reason,
      autoBlocked: false,
    });
    res.json({
      currentDeviceHash,
      devices: accessPolicy.trackedDevices ?? [],
      blockedDevices: accessPolicy.blockedDevices ?? [],
      securityEvents: accessPolicy.securityEvents ?? [],
    });
  });

  app.post('/api/owner/devices/unblock', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const currentDeviceHash = computeServerDeviceId(req);
    const targetHash = typeof req.body?.deviceHash === 'string' ? req.body.deviceHash.trim() : '';
    if (targetHash) {
      unblockDeviceInternal(targetHash);
    }
    res.json({
      currentDeviceHash,
      devices: accessPolicy.trackedDevices ?? [],
      blockedDevices: accessPolicy.blockedDevices ?? [],
      securityEvents: accessPolicy.securityEvents ?? [],
    });
  });

  app.post('/api/owner/devices/ban-suspects', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const currentDeviceHash = computeServerDeviceId(req);
    const suspects = (accessPolicy.trackedDevices ?? []).filter(
      (d) => d.isSuspect && !d.isBlocked && d.deviceHash !== currentDeviceHash
    );
    for (const s of suspects) {
      blockDeviceInternal({
        deviceHash: s.deviceHash,
        deviceLabel: s.deviceLabel,
        ipPreview: s.ipPreview,
        reason: s.suspectReason || 'Bulk-blocked suspect device by owner',
        autoBlocked: false,
        keyCode: s.keyCode,
      });
    }
    res.json({
      currentDeviceHash,
      devices: accessPolicy.trackedDevices ?? [],
      blockedDevices: accessPolicy.blockedDevices ?? [],
      securityEvents: accessPolicy.securityEvents ?? [],
    });
  });

  app.post('/api/owner/devices/clear-alerts', (req, res) => {
    if (!requireOwnerAccess(req, res)) return;
    const currentDeviceHash = computeServerDeviceId(req);
    accessPolicy.securityEvents = [];
    saveAccessPolicy();
    res.json({
      currentDeviceHash,
      devices: accessPolicy.trackedDevices ?? [],
      blockedDevices: accessPolicy.blockedDevices ?? [],
      securityEvents: accessPolicy.securityEvents ?? [],
    });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const desc = getDeviceDescriptor(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      desc.deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canViewWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      if (access.tamperedToken) {
        const rec = recordTrackedDevice(req, {
          lastAction: `Tampered token on room ${req.params.roomId}`,
          incrementFail: true,
          suspectReason: 'Tampered session token',
        });
        appendSecurityEvent({
          type: 'forged_token',
          deviceHash: desc.deviceHash,
          deviceLabel: desc.deviceLabel,
          ipPreview: desc.ipPreview,
          message: `Tampered session token sent to GET /api/rooms/${req.params.roomId}`,
        });
        if (rec.failedAttempts >= 3) {
          blockDeviceInternal({
            deviceHash: desc.deviceHash,
            deviceLabel: desc.deviceLabel,
            ipPreview: desc.ipPreview,
            reason: 'Auto-blocked: repeated forged session tokens',
            autoBlocked: true,
          });
        } else {
          saveAccessPolicy();
        }
      }
      res.status(403).json({
        locked: true,
        blocked: Boolean(access.deviceBlocked),
        error: access.deviceLimitText ?? 'Access key required for this session.',
      });
      return;
    }
    if (access.role === 'owner' || access.role === 'key') {
      recordTrackedDevice(req, {
        role: access.role,
        keyCode: access.keyInfo?.code ?? undefined,
        keyLabel: access.keyInfo?.label ?? undefined,
        lastAction: `Viewing room ${normalizeRoomId(req.params.roomId)}`,
      });
    }
    try {
      const room = getOrCreateRoom(req.params.roomId);
      if (access.role === 'key' && access.keyInfo?.code) {
        room.ownerKeyCode = access.keyInfo.code.toUpperCase();
      }
      res.json(sanitizeStateForRole(room.state, access.role));
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.post('/api/rooms/:roomId/action', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({
        error: access.deviceLimitText ?? 'Not authorized to control this auction session.',
      });
      return;
    }

    const body = req.body as { type?: unknown; payload?: unknown };
    if (typeof body?.type !== 'string') {
      res.status(400).json({ error: 'Missing action type' });
      return;
    }
    if (body.type === 'room:clearDemo' && access.role !== 'owner') {
      res.status(403).json({ error: 'Owner authentication required for this action.' });
      return;
    }

    try {
      const room = getOrCreateRoom(req.params.roomId);
      if (access.role === 'key' && access.keyInfo?.code) {
        room.ownerKeyCode = access.keyInfo.code.toUpperCase();
      }
      const rawPayload =
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : {};
      const payload =
        access.role === 'owner'
          ? rawPayload
          : { ...rawPayload, source: rawPayload.source === 'host' ? 'web' : rawPayload.source };
      handleRoomAction(room, body.type, payload);
      res.json(sanitizeStateForRole(room.state, access.role));
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.get('/api/auth/tiktok/status', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const rawRoom = typeof req.query.roomId === 'string' ? req.query.roomId : 'main';
    const access = resolveTokenAccess(getTokenForRequest(req, true), deviceHash, rawRoom, uaHash);
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, rawRoom)) {
      res.status(403).json({ error: 'Not authorized for TikTok account status in this session.' });
      return;
    }

    const room = getOrCreateRoom(rawRoom);
    const cfg = getTikTokOAuthConfig();
    const cookies = parseCookies(req);
    const oauthSid = cookies[OAUTH_SESSION_COOKIE_NAME];
    const oauthSess = getTikTokOAuthSession(oauthSid);

    if (oauthSess && oauthSess.roomId === room.state.roomId) {
      room.state.tiktok.accountAuthStatus = 'connected';
      room.state.tiktok.accountAuthError = null;
      room.state.tiktok.account = oauthSess.account;
      if (!room.state.tiktok.username && oauthSess.account.username) {
        room.state.tiktok.username = oauthSess.account.username;
      }
      room.lastDiagnostics = applyAuthStagesToDiagnostics(
        room.lastDiagnostics ?? createDiagnosticSkeleton(),
        room,
        room.state.tiktok.username
      );
      room.state.tiktok.diagnostics = room.lastDiagnostics;
    } else if (oauthSid && !oauthSess) {
      clearTikTokOAuthCookie(req, res, OAUTH_SESSION_COOKIE_NAME, '/');
    }

    res.json({
      ok: true,
      oauthConfigured: cfg.configured,
      pkceEnabled: cfg.pkceEnabled,
      signingKeyConfigured: Boolean(getConfiguredSignApiKey()),
      callbackUri: getTikTokRedirectUri(req),
      accountAuthStatus: room.state.tiktok.accountAuthStatus ?? 'disconnected',
      accountAuthError: room.state.tiktok.accountAuthError ?? null,
      account: room.state.tiktok.account ?? null,
      connectionMethod: room.state.tiktok.connectionMethod ?? 'direct',
      diagnostics: room.lastDiagnostics,
    });
  });

  app.get('/api/auth/tiktok/url', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const rawRoom = typeof req.query.roomId === 'string' ? req.query.roomId : 'main';
    const access = resolveTokenAccess(getTokenForRequest(req, true), deviceHash, rawRoom, uaHash);
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, rawRoom)) {
      res.status(403).json({ error: 'Not authorized to initiate TikTok account login.' });
      return;
    }

    const room = getOrCreateRoom(rawRoom);
    const cfg = getTikTokOAuthConfig();
    const callbackUri = getTikTokRedirectUri(req);

    if (!cfg.configured) {
      res.json({
        ok: false,
        oauthConfigured: false,
        callbackUri,
        error:
          'TikTok Login Kit credentials (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET) are not configured on the server yet.',
      });
      return;
    }

    const { state, nonce, codeChallenge } = createTikTokOAuthState({
      roomId: room.state.roomId,
      usePkce: cfg.pkceEnabled,
    });

    appendTikTokOAuthCookie(req, res, OAUTH_STATE_COOKIE_NAME, nonce, {
      path: '/auth/callback',
      maxAgeSec: 600,
    });

    const url = buildTikTokAuthorizeUrl({
      clientKey: cfg.clientKey,
      redirectUri: callbackUri,
      scope: cfg.scopes,
      state,
      codeChallenge,
    });

    room.state.tiktok.accountAuthStatus = 'waiting';
    room.state.tiktok.accountAuthError = null;
    room.lastDiagnostics = applyAuthStagesToDiagnostics(
      room.lastDiagnostics ?? createDiagnosticSkeleton(),
      room,
      room.state.tiktok.username
    );
    room.state.tiktok.diagnostics = room.lastDiagnostics;
    broadcast(room, 'tiktok:status', room.state.tiktok);

    res.json({
      ok: true,
      oauthConfigured: true,
      url,
      state,
      callbackUri,
    });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const rawState = typeof req.query.state === 'string' ? req.query.state : '';
    const rawCode = typeof req.query.code === 'string' ? req.query.code : '';
    const rawError = typeof req.query.error === 'string' ? req.query.error : '';
    const rawErrorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const cookies = parseCookies(req);
    const cookieNonce = cookies[OAUTH_STATE_COOKIE_NAME] ?? '';

    clearTikTokOAuthCookie(req, res, OAUTH_STATE_COOKIE_NAME, '/auth/callback');

    const stateCheck = consumeTikTokOAuthState(rawState, cookieNonce);
    if (!stateCheck.ok) {
      if (stateCheck.roomId) {
        try {
          const room = getOrCreateRoom(stateCheck.roomId);
          room.state.tiktok.accountAuthStatus = 'error';
          room.state.tiktok.accountAuthError = stateCheck.error;
          room.lastDiagnostics = applyAuthStagesToDiagnostics(
            room.lastDiagnostics ?? createDiagnosticSkeleton(),
            room,
            room.state.tiktok.username
          );
          room.state.tiktok.diagnostics = room.lastDiagnostics;
          broadcastFullState(room);
        } catch {
          // Ignore room errors
        }
      }
      res
        .status(400)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: false,
            roomId: stateCheck.roomId,
            errorMessage: stateCheck.error,
          })
        );
      return;
    }

    const room = getOrCreateRoom(stateCheck.roomId);

    if (rawError) {
      const msg = rawErrorDesc || `TikTok authorization cancelled (${rawError}).`;
      room.state.tiktok.accountAuthStatus = 'error';
      room.state.tiktok.accountAuthError = msg;
      room.lastDiagnostics = applyAuthStagesToDiagnostics(
        room.lastDiagnostics ?? createDiagnosticSkeleton(),
        room,
        room.state.tiktok.username
      );
      room.state.tiktok.diagnostics = room.lastDiagnostics;
      broadcastFullState(room);

      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: false,
            roomId: room.state.roomId,
            errorMessage: msg,
          })
        );
      return;
    }

    if (!rawCode) {
      const msg = 'Missing authorization code from TikTok.';
      room.state.tiktok.accountAuthStatus = 'error';
      room.state.tiktok.accountAuthError = msg;
      room.lastDiagnostics = applyAuthStagesToDiagnostics(
        room.lastDiagnostics ?? createDiagnosticSkeleton(),
        room,
        room.state.tiktok.username
      );
      room.state.tiktok.diagnostics = room.lastDiagnostics;
      broadcastFullState(room);

      res
        .status(400)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: false,
            roomId: room.state.roomId,
            errorMessage: msg,
          })
        );
      return;
    }

    const cfg = getTikTokOAuthConfig();
    if (!cfg.configured) {
      res
        .status(500)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: false,
            roomId: room.state.roomId,
            errorMessage: 'TikTok OAuth credentials are not configured on the server.',
          })
        );
      return;
    }

    try {
      const redirectUri = getTikTokRedirectUri(req);
      const token = await exchangeTikTokCodeForToken({
        clientKey: cfg.clientKey,
        clientSecret: cfg.clientSecret,
        code: rawCode,
        redirectUri,
        codeVerifier: stateCheck.codeVerifier,
      });

      const account = await fetchTikTokUserInfo(token.accessToken, {
        openIdFallback: token.openId,
        scopes: token.scopes,
      });

      const oauthSession = createTikTokOAuthSession({
        roomId: room.state.roomId,
        token,
        account,
      });

      appendTikTokOAuthCookie(req, res, OAUTH_SESSION_COOKIE_NAME, oauthSession.sessionId, {
        path: '/',
        maxAgeSec: token.expiresIn,
      });

      room.state.tiktok.accountAuthStatus = 'connected';
      room.state.tiktok.accountAuthError = null;
      room.state.tiktok.account = account;
      room.state.tiktok.oauthConfigured = true;
      if (account.username && room.state.tiktok.status !== 'connected') {
        room.state.tiktok.username = account.username;
      }
      room.lastDiagnostics = applyAuthStagesToDiagnostics(
        room.lastDiagnostics ?? createDiagnosticSkeleton(),
        room,
        room.state.tiktok.username
      );
      room.state.tiktok.diagnostics = room.lastDiagnostics;
      broadcastFullState(room);

      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: true,
            roomId: room.state.roomId,
            account,
          })
        );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not verify TikTok authorization with server.';
      room.state.tiktok.accountAuthStatus = 'error';
      room.state.tiktok.accountAuthError = msg;
      room.lastDiagnostics = applyAuthStagesToDiagnostics(
        room.lastDiagnostics ?? createDiagnosticSkeleton(),
        room,
        room.state.tiktok.username
      );
      room.state.tiktok.diagnostics = room.lastDiagnostics;
      broadcastFullState(room);

      res
        .status(500)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            success: false,
            roomId: room.state.roomId,
            errorMessage: msg,
          })
        );
    }
  });

  app.post('/api/auth/tiktok/disconnect', async (req, res) => {
    if (!isAllowedOAuthOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin for TikTok OAuth disconnect.' });
      return;
    }

    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const rawRoom = typeof req.body?.roomId === 'string' ? req.body.roomId : 'main';
    const access = resolveTokenAccess(getTokenForRequest(req, true), deviceHash, rawRoom, uaHash);
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, rawRoom)) {
      res.status(403).json({ error: 'Not authorized to disconnect TikTok account in this session.' });
      return;
    }

    const room = getOrCreateRoom(rawRoom);
    const cookies = parseCookies(req);
    const oauthSid = cookies[OAUTH_SESSION_COOKIE_NAME];
    const removedByCookie = deleteTikTokOAuthSession(oauthSid);
    const removedByRoom = clearTikTokOAuthSessionsForRoom(room.state.roomId);

    const cfg = getTikTokOAuthConfig();
    if (cfg.configured) {
      const tokens = new Set<string>();
      if (removedByCookie?.accessToken) tokens.add(removedByCookie.accessToken);
      for (const s of removedByRoom) {
        if (s.accessToken) tokens.add(s.accessToken);
      }
      for (const token of tokens) {
        await revokeTikTokToken({
          clientKey: cfg.clientKey,
          clientSecret: cfg.clientSecret,
          token,
        });
      }
    }

    clearTikTokOAuthCookie(req, res, OAUTH_SESSION_COOKIE_NAME, '/');

    room.state.tiktok.accountAuthStatus = 'disconnected';
    room.state.tiktok.accountAuthError = null;
    room.state.tiktok.account = null;
    room.lastDiagnostics = applyAuthStagesToDiagnostics(
      room.lastDiagnostics ?? createDiagnosticSkeleton(),
      room,
      room.state.tiktok.username
    );
    room.state.tiktok.diagnostics = room.lastDiagnostics;
    broadcastFullState(room);

    res.json({
      ok: true,
      tiktok: room.state.tiktok,
      state: sanitizeStateForRole(room.state, access.role),
    });
  });

  app.post('/api/rooms/:roomId/tiktok/method', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({ error: 'Not authorized to change provider method in this session.' });
      return;
    }
    const room = getOrCreateRoom(req.params.roomId);
    const nextMethod: TikTokConnectionMethod =
      req.body?.method === 'eulerstream' ? 'eulerstream' : 'direct';
    room.state.tiktok.connectionMethod = nextMethod;
    const apiKey = getConfiguredSignApiKey();
    room.lastDiagnostics = setDiagnosticStage(
      room.lastDiagnostics ?? createDiagnosticSkeleton(),
      'provider_initialized',
      {
        status: nextMethod === 'eulerstream' && !apiKey ? 'warn' : 'pass',
        detail:
          nextMethod === 'eulerstream'
            ? apiKey
              ? 'EulerStream managed provider selected (server API key active)'
              : 'EulerStream selected without EULERSTREAM_API_KEY (using public rate-limited pool)'
            : 'Direct TikTok connector selected',
      }
    );
    room.state.tiktok.diagnostics = room.lastDiagnostics;
    broadcastFullState(room);
    res.json({
      ok: true,
      tiktok: room.state.tiktok,
      state: sanitizeStateForRole(room.state, access.role),
    });
  });

  app.post('/api/rooms/:roomId/tiktok/connect', async (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({
        error: access.deviceLimitText ?? 'Not authorized to connect TikTok in this session.',
      });
      return;
    }
    try {
      const room = getOrCreateRoom(req.params.roomId);
      if (access.role === 'key' && access.keyInfo?.code) {
        room.ownerKeyCode = access.keyInfo.code.toUpperCase();
      }
      const methodOverride: TikTokConnectionMethod | undefined =
        req.body?.method === 'eulerstream' || req.body?.method === 'direct'
          ? req.body.method
          : undefined;
      const usernameInput =
        typeof req.body?.username === 'string' && req.body.username.trim()
          ? req.body.username
          : room.state.tiktok.account?.username || '';
      if (!usernameInput.trim()) {
        const status = await connectTikTok(room, usernameInput, false, methodOverride);
        res.status(400).json({
          ok: false,
          tiktok: status,
          state: sanitizeStateForRole(room.state, access.role),
        });
        return;
      }
      const status = await connectTikTok(room, usernameInput, false, methodOverride);
      res.status(200).json({
        ok: status.status === 'connected',
        tiktok: status,
        state: sanitizeStateForRole(room.state, access.role),
      });
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.post('/api/rooms/:roomId/tiktok/disconnect', async (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({
        error: access.deviceLimitText ?? 'Not authorized to disconnect TikTok in this session.',
      });
      return;
    }
    try {
      const room = getOrCreateRoom(req.params.roomId);
      await disconnectTikTok(room, true);
      res.json({
        tiktok: room.state.tiktok,
        state: sanitizeStateForRole(room.state, access.role),
      });
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.get('/api/rooms/:roomId/tiktok/diagnostics', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({ error: 'Not authorized to view TikTok diagnostics for this session.' });
      return;
    }
    try {
      const room = getOrCreateRoom(req.params.roomId);
      res.json({
        roomId: room.state.roomId,
        signingKeyConfigured: Boolean(getConfiguredSignApiKey()),
        oauthConfigured: getTikTokOAuthConfig().configured,
        tiktok: room.state.tiktok,
        diagnostics: room.lastDiagnostics,
      });
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.post('/api/rooms/:roomId/tiktok/diagnose', async (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(
      getTokenForRequest(req, true),
      deviceHash,
      req.params.roomId,
      uaHash
    );
    if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, req.params.roomId)) {
      res.status(403).json({ error: 'Not authorized to run TikTok diagnostics in this session.' });
      return;
    }
    try {
      const room = getOrCreateRoom(req.params.roomId);
      const methodOverride: TikTokConnectionMethod =
        req.body?.method === 'eulerstream'
          ? 'eulerstream'
          : req.body?.method === 'direct'
            ? 'direct'
            : room.state.tiktok.connectionMethod === 'eulerstream'
              ? 'eulerstream'
              : 'direct';
      const rawInput =
        typeof req.body?.username === 'string' && req.body.username.trim()
          ? req.body.username.trim()
          : room.state.tiktok.username || room.state.tiktok.account?.username || '';
      const clearCache = Boolean(req.body?.fresh);
      if (clearCache) clearTikTokProbeCaches();

      const apiKey = getConfiguredSignApiKey();
      let stages = applyAuthStagesToDiagnostics(createDiagnosticSkeleton(), room, rawInput);
      stages = setDiagnosticStage(stages, 'provider_initialized', {
        status: methodOverride === 'eulerstream' && !apiKey ? 'warn' : 'pass',
        detail:
          methodOverride === 'eulerstream'
            ? apiKey
              ? 'EulerStream managed provider ready (server API key active)'
              : 'EulerStream selected without server EULERSTREAM_API_KEY (public pool)'
            : apiKey
              ? 'Direct TikTok connector ready (server signing fallback ready)'
              : 'Direct TikTok connector ready',
      });

      const parseStart = Date.now();
      const target = await resolveTikTokTargetInput(rawInput);
      if (!target.valid) {
        stages = setDiagnosticStage(stages, 'room_resolved', {
          status: 'fail',
          detail: target.error ?? 'Invalid TikTok input.',
          durationMs: Date.now() - parseStart,
        });
        room.lastDiagnostics = stages;
        res.json({
          ok: false,
          signingKeyConfigured: Boolean(apiKey),
          oauthConfigured: getTikTokOAuthConfig().configured,
          target,
          diagnostics: stages,
        });
        return;
      }

      const probeConn = createConnectorInstance(target.username || `room_${target.roomId ?? 'probe'}`, {
        fetchRoomInfoOnConnect: false,
        apiKey,
        method: methodOverride,
      });
      const probe = await probeTikTokRoomResolution(target, probeConn, apiKey, {
        method: methodOverride,
      });

      stages = setDiagnosticStage(stages, 'room_resolved', {
        status: probe.ok ? (probe.roomId ? 'pass' : 'warn') : 'fail',
        detail: probe.ok
          ? `Resolved roomId=${probe.roomId ?? 'euler-deferred'} (${probe.source}, viewers=${probe.viewerCount})`
          : `${probe.classifiedError?.code ?? 'FAILED'}: ${probe.classifiedError?.rawSummary ?? 'Resolution failed'}`,
        durationMs: probe.probeDurationMs,
      });

      const streamConnected = room.state.tiktok.status === 'connected' && room.tiktokConn !== null;
      stages = setDiagnosticStage(stages, 'stream_connected', {
        status: streamConnected ? 'pass' : probe.ok ? 'pending' : 'skip',
        detail: streamConnected
          ? `Connected to roomId=${room.state.tiktok.roomId ?? 'live'} (${room.state.tiktok.viewerCount} viewers)`
          : probe.ok
            ? 'Room looks reachable; press Connect LIVE to open WebSocket stream'
            : 'Skipped WebSocket handshake because room resolution failed',
      });

      const eventsCount = room.state.tiktok.receivedEventsCount ?? 0;
      stages = setDiagnosticStage(stages, 'events_received', {
        status: streamConnected && eventsCount > 0 ? 'pass' : streamConnected ? 'pending' : 'skip',
        detail:
          streamConnected && eventsCount > 0
            ? `Received ${eventsCount} real LIVE event(s)`
            : streamConnected
              ? 'Waiting for first real LIVE event on stream...'
              : 'Awaiting active LIVE stream connection',
      });

      room.lastDiagnostics = stages;
      res.json({
        ok: probe.ok,
        signingKeyConfigured: Boolean(apiKey),
        oauthConfigured: getTikTokOAuthConfig().configured,
        target,
        probe,
        diagnostics: stages,
      });
    } catch {
      res.status(429).json({ error: 'Room capacity limit reached.' });
    }
  });

  app.post('/api/media', (req, res) => {
    const deviceHash = computeServerDeviceId(req);
    const uaHash = computeUaHash(req);
    const access = resolveTokenAccess(getTokenForRequest(req, true), deviceHash, undefined, uaHash);
    if (!canControlWithStatus(access)) {
      res.status(403).json({ error: access.deviceLimitText ?? 'Control access required.' });
      return;
    }
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.toLowerCase() : '';
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
    const spec = ALLOWED_MEDIA_MIME[mimeType];
    if (!spec) {
      res.status(400).json({ error: 'Unsupported media format. Use PNG, JPG, WEBP, GIF, MP4, or WEBM.' });
      return;
    }
    const base64Clean = dataBase64.replace(/^data:[^;]+;base64,/, '');
    if (!base64Clean) {
      res.status(400).json({ error: 'Empty media payload.' });
      return;
    }
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0 || buffer.length > 12 * 1024 * 1024) {
      res.status(400).json({ error: 'Media file must be between 1 byte and 12 MB.' });
      return;
    }
    if (!validateMediaMagicBytes(mimeType, buffer)) {
      res.status(400).json({ error: 'File contents do not match declared media type.' });
      return;
    }
    const filename = `${crypto.randomUUID()}${spec.ext}`;
    const dest = path.resolve(UPLOADS_DIR, filename);
    if (!dest.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(dest, buffer);
    res.json({
      url: `/uploads/${filename}`,
      mediaType: spec.type,
    });
  });

  app.get('/uploads/:filename', (req, res) => {
    const rawName = String(req.params.filename ?? '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|mp4|webm)$/i.test(rawName)) {
      res.status(404).end();
      return;
    }
    const safeName = path.basename(rawName);
    const resolved = path.resolve(UPLOADS_DIR, safeName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET') {
      next();
      return;
    }
    const p = req.path;
    if (
      p === '/terms' ||
      p === '/terms/' ||
      p === '/privacy' ||
      p === '/privacy/' ||
      p.startsWith('/api/') ||
      p.startsWith('/uploads/') ||
      p.startsWith('/assets/') ||
      p.startsWith('/@') ||
      p.startsWith('/src/') ||
      p.startsWith('/node_modules/')
    ) {
      next();
      return;
    }
    const { blocked } = isRequestBlocked(req);
    if (blocked) {
      res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access Permanently Blocked</title></head><body style="margin:0;min-height:100vh;background:#050509;color:#fee2e2;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;"><div style="max-width:420px;width:100%;background:#12070b;border:1px solid rgba(239,68,68,.55);border-radius:20px;padding:24px;"><h1 style="margin:0 0 8px;font-size:18px;font-weight:800;">ACCESS PERMANENTLY BLOCKED</h1><p style="margin:0;font-size:13px;line-height:1.5;color:#fecaca;">This device has been permanently blocked from opening this site due to unauthorized access attempts, key sharing, or an owner block.</p></div></body></html>'
        );
      return;
    }
    next();
  });

  const publicDir = path.resolve(__dirname, 'public');

  app.get(['/terms', '/terms/'], (req, res) => {
    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(renderPublicLegalPageHtml('terms', getAppBaseUrl(req)));
  });

  app.get(['/privacy', '/privacy/'], (req, res) => {
    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(renderPublicLegalPageHtml('privacy', getAppBaseUrl(req)));
  });

  app.get(['/:tiktokVerifyFile', '/auth/:tiktokVerifyFile', '/.well-known/:tiktokVerifyFile'], (req, res, next) => {
    const content = resolveTikTokVerificationText(req.params.tiktokVerifyFile, publicDir);
    if (!content) {
      next();
      return;
    }
    res
      .status(200)
      .setHeader('Content-Type', 'text/plain; charset=utf-8')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .setHeader('Cache-Control', 'no-store')
      .send(content);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
    verifyClient: (info, done) => {
      const origin = info.origin;
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const expectedHost = String(
            info.req.headers['x-forwarded-host'] ?? info.req.headers.host ?? ''
          )
            .split(',')[0]
            .trim()
            .toLowerCase();
          if (expectedHost && originHost !== expectedHost) {
            done(false, 403, 'Forbidden origin');
            return;
          }
        } catch {
          done(false, 403, 'Invalid origin');
          return;
        }
      }
      done(true);
    },
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.ping();
        } catch {
          // Ignore ping failures
        }
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(wsHeartbeatTimer);
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url ?? '/ws', 'http://localhost');
    const roomId = normalizeRoomId(reqUrl.searchParams.get('room'));
    const { blocked: blockedMatch, desc } = isRequestBlocked(req);
    const deviceHash = desc.deviceHash;
    const uaHash = computeUaHash(req);
    const clientIp = desc.ip;

    if (blockedMatch) {
      try {
        ws.send(
          JSON.stringify({
            type: 'device:blocked',
            payload: {
              error: 'Access permanently denied for this device.',
              blockedRef: signBlockedRef(blockedMatch.deviceHash),
            },
          })
        );
      } catch {
        // Ignore send errors
      }
      ws.close(4003, 'Device blocked');
      return;
    }

    let room: RoomRuntime;
    try {
      room = getOrCreateRoom(roomId);
    } catch {
      ws.close(1013, 'Room limit reached');
      return;
    }

    const initialCookieToken = getRequestSessionToken(req, true);
    const initialAccess = resolveTokenAccess(initialCookieToken, deviceHash, roomId, uaHash);

    wsAuthMap.set(ws, {
      token: initialCookieToken,
      deviceHash,
      uaHash,
      sessionId: initialAccess.sessionId,
      keyCode: initialAccess.keyInfo?.code,
      roomId,
      msgCount: 0,
      msgResetAt: Date.now() + 2000,
      failCount: 0,
    });
    room.clients.add(ws);

    if (
      initialAccess.role === 'key' &&
      initialAccess.keyInfo?.code &&
      isRoomAuthorizedForAccess(initialAccess, roomId)
    ) {
      room.ownerKeyCode = initialAccess.keyInfo.code.toUpperCase();
    }

    ws.send(
      JSON.stringify({
        type: 'access:policy',
        payload: {
          keylessEnabled: false,
          ownerSetupRequired: isOwnerSetupRequired(),
        },
      })
    );

    if (canViewWithStatus(initialAccess) && isRoomAuthorizedForAccess(initialAccess, roomId)) {
      ws.send(
        JSON.stringify({
          type: 'state:sync',
          payload: sanitizeStateForRole(room.state, initialAccess.role),
        })
      );
    }

    ws.on('message', (raw) => {
      try {
        if (isDeviceBlocked(deviceHash)) {
          ws.send(
            JSON.stringify({
              type: 'device:blocked',
              payload: { error: 'Access permanently denied for this device.' },
            })
          );
          ws.close(4003, 'Device blocked');
          return;
        }

        const authState = wsAuthMap.get(ws) ?? {
          token: initialCookieToken,
          deviceHash,
          uaHash,
          roomId,
          msgCount: 0,
          msgResetAt: Date.now() + 2000,
          failCount: 0,
        };

        const now = Date.now();
        if (now > authState.msgResetAt) {
          authState.msgCount = 0;
          authState.msgResetAt = now + 2000;
        }
        authState.msgCount += 1;
        if (authState.msgCount > 40) {
          ws.close(1008, 'Rate limit exceeded');
          return;
        }

        const msg = JSON.parse(raw.toString()) as {
          type?: unknown;
          payload?: unknown;
          token?: unknown;
        };
        if (typeof msg?.type !== 'string') return;

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: now }));
          return;
        }

        if (typeof msg.token === 'string') {
          if (msg.token.trim()) {
            authState.token = msg.token.trim();
          } else if (msg.type === 'auth:sync') {
            authState.token = '';
          }
        }

        const access = resolveTokenAccess(authState.token, authState.deviceHash, roomId, authState.uaHash);
        authState.sessionId = access.sessionId;
        authState.keyCode = access.keyInfo?.code;
        wsAuthMap.set(ws, authState);

        if (access.role === 'key' && access.keyInfo?.code && isRoomAuthorizedForAccess(access, roomId)) {
          room.ownerKeyCode = access.keyInfo.code.toUpperCase();
        }

        if (msg.type === 'auth:sync') {
          if (canViewWithStatus(access) && isRoomAuthorizedForAccess(access, roomId)) {
            authState.failCount = 0;
            ws.send(
              JSON.stringify({
                type: 'state:sync',
                payload: sanitizeStateForRole(room.state, access.role),
              })
            );
          } else {
            if (authState.token) {
              authState.failCount += 1;
              if (access.tamperedToken) {
                appendSecurityEvent({
                  type: 'forged_token',
                  deviceHash,
                  deviceLabel: desc.deviceLabel,
                  ipPreview: desc.ipPreview,
                  message: 'Tampered WebSocket session token',
                });
              }
              if (authState.failCount >= 5) {
                recordAuthFailure(clientIp);
                blockDeviceInternal({
                  deviceHash,
                  deviceLabel: desc.deviceLabel,
                  ipPreview: desc.ipPreview,
                  reason: 'Auto-blocked: repeated failed WebSocket auth attempts',
                  autoBlocked: true,
                });
                ws.close(4003, 'Too many failed auth attempts');
                return;
              }
            }
            ws.send(
              JSON.stringify({
                type: 'access:denied',
                payload: {
                  error:
                    canViewWithStatus(access) && !isRoomAuthorizedForAccess(access, roomId)
                      ? 'Not authorized for this auction session.'
                      : (access.deviceLimitText ?? 'Access key required.'),
                },
              })
            );
          }
          return;
        }

        if (!canControlWithStatus(access) || !isRoomAuthorizedForAccess(access, roomId)) {
          ws.send(
            JSON.stringify({
              type: 'access:denied',
              payload: {
                error:
                  access.role === 'overlay'
                    ? 'Overlay mode is read-only.'
                    : canViewWithStatus(access) && !isRoomAuthorizedForAccess(access, roomId)
                      ? 'Not authorized to control this auction session.'
                      : (access.deviceLimitText ?? 'Access key required.'),
              },
            })
          );
          return;
        }

        if (msg.type === 'room:clearDemo' && access.role !== 'owner') {
          return;
        }

        const rawPayload =
          msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload)
            ? (msg.payload as Record<string, unknown>)
            : {};
        const payload =
          access.role === 'owner'
            ? rawPayload
            : { ...rawPayload, source: rawPayload.source === 'host' ? 'web' : rawPayload.source };
        handleRoomAction(room, msg.type, payload);
      } catch {
        // Ignore malformed WS packets
      }
    });

    ws.on('close', () => {
      room.clients.delete(ws);
    });
  });

  startAuthoritativeCountdownLoop();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KENTOK Live Auction Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
