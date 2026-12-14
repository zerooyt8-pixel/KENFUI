import test from 'node:test';
import assert from 'node:assert/strict';
import { IsLiveRouteConfig, RoomIdRouteConfig } from 'tiktok-live-connector';
import {
  buildEventDedupId,
  classifyTikTokError,
  configureConnectorRoutes,
  createDiagnosticSkeleton,
  extractDocumentedGiftUnitValue,
  InvalidUniqueIdError,
  normalizeChatEvent,
  normalizeGiftEvent,
  normalizeSimpleEvent,
  setDiagnosticStage,
  UserOfflineError,
} from './tiktokAdapter.ts';

test('classifyTikTokError categorizes offline, invalid username, WAF 403, rate limits, auth, timeout, WS, and room failure', () => {
  const offline = classifyTikTokError(new UserOfflineError('User is offline'), 'kenshop099');
  assert.equal(offline.code, 'CREATOR_OFFLINE');
  assert.equal(offline.status, 'offline');

  const invalidUser = classifyTikTokError(new InvalidUniqueIdError('19881007'), 'not_a_user');
  assert.equal(invalidUser.code, 'INVALID_USERNAME');
  assert.equal(invalidUser.status, 'error');

  const waf = classifyTikTokError(new Error('Request failed with status code 403 SlardarWAF'), 'kenshop099');
  assert.equal(waf.code, 'WAF_BLOCKED');
  assert.equal(waf.status, 'error');

  const rate = classifyTikTokError(new Error('HTTP 429 rate limit exceeded'), 'kenshop099');
  assert.equal(rate.code, 'RATE_LIMITED');

  const auth = classifyTikTokError(new Error('HTTP 401 unauthorized'), 'kenshop099', { hasApiKey: true });
  assert.equal(auth.code, 'PROVIDER_AUTH_ERROR');

  const timeout = classifyTikTokError(new Error('ETIMEDOUT waiting for TikTok'), 'kenshop099');
  assert.equal(timeout.code, 'NETWORK_TIMEOUT');

  const wsFail = classifyTikTokError(new Error('WebSocket handshake failed fetchSignedWebsocket'), 'kenshop099');
  assert.equal(wsFail.code, 'WEBSOCKET_FAILURE');

  const roomFail = classifyTikTokError(new Error('fetchRoomIdRoute returned empty roomId'), 'kenshop099');
  assert.equal(roomFail.code, 'ROOM_ID_RESOLUTION_FAILED');
});

test('normalizeChatEvent creates standardized event structure with displayName and roomId', () => {
  const ev = normalizeChatEvent(
    {
      common: { msgId: '991122' },
      user: {
        uniqueId: 'juan_ph',
        nickname: 'Juan Dela Cruz',
        region: 'PH',
      },
      content: 'mine 500',
    },
    '7441122334455667788'
  );
  assert.ok(ev);
  assert.equal(ev?.normalized.type, 'chat');
  assert.equal(ev?.normalized.username, 'juan_ph');
  assert.equal(ev?.normalized.displayName, 'Juan Dela Cruz');
  assert.equal(ev?.normalized.text, 'mine 500');
  assert.equal(ev?.normalized.giftValue, null);
  assert.equal(ev?.normalized.roomId, '7441122334455667788');
  assert.equal(ev?.normalized.id, 'chat:991122');
});

test('normalizeGiftEvent keeps giftValue null when undocumented and uses documented catalog diamondCount when present', () => {
  const unknownGift = normalizeGiftEvent(
    {
      common: { msgId: 'g-100' },
      user: { uniqueId: 'ken_buyer', nickname: 'Ken Buyer' },
      giftId: 99999,
      giftName: 'Unknown Special',
      repeatCount: 2,
    },
    '7441122334455667788'
  );
  assert.equal(unknownGift.unitValue, null);
  assert.equal(unknownGift.normalized.giftValue, null);
  assert.equal(unknownGift.normalized.giftQuantity, 2);

  const catalog = new Map([[5655, { id: 5655, diamond_count: 1, name: 'Rose' }]]);
  const knownFromCatalog = normalizeGiftEvent(
    {
      common: { msgId: 'g-101' },
      user: { uniqueId: 'ken_buyer', nickname: 'Ken Buyer' },
      giftId: 5655,
      giftName: 'Rose',
      repeatCount: 5,
      groupId: 'grp-1',
      gift: { id: 5655, type: 1 },
    },
    '7441122334455667788',
    catalog as unknown as Parameters<typeof extractDocumentedGiftUnitValue>[1]
  );
  assert.equal(knownFromCatalog.unitValue, 1);
  assert.equal(knownFromCatalog.normalized.giftValue, 5);
  assert.equal(knownFromCatalog.isStreakable, true);
});

test('buildEventDedupId distinguishes gift streak steps while deduping identical message IDs', () => {
  const step1 = buildEventDedupId('gift', { common: { msgId: 'm1' }, groupId: 'g1', repeatCount: 1 }, 'f');
  const step1Dup = buildEventDedupId('gift', { common: { msgId: 'm1' }, groupId: 'g1', repeatCount: 1 }, 'f');
  const step2 = buildEventDedupId('gift', { common: { msgId: 'm1' }, groupId: 'g1', repeatCount: 2 }, 'f');
  assert.equal(step1, step1Dup);
  assert.notEqual(step1, step2);
});

test('normalizeSimpleEvent formats like/follow/share/member events consistently', () => {
  const likeEv = normalizeSimpleEvent(
    'like',
    {
      common: { msgId: 'lk-1' },
      user: { uniqueId: '@supporter', nickname: 'Supporter' },
      likeCount: 15,
    },
    '7441122334455667788'
  );
  assert.equal(likeEv.type, 'like');
  assert.equal(likeEv.username, 'supporter');
  assert.equal(likeEv.displayName, 'Supporter');
  assert.equal(likeEv.likeCount, 15);
  assert.equal(likeEv.giftValue, null);
  assert.equal(likeEv.roomId, '7441122334455667788');
});

test('createDiagnosticSkeleton creates all 7 pipeline stages and setDiagnosticStage updates cleanly', () => {
  const stages = createDiagnosticSkeleton();
  assert.equal(stages.length, 7);
  assert.deepEqual(
    stages.map((s) => s.id),
    [
      'auth_initiated',
      'auth_completed',
      'identity_verified',
      'room_resolved',
      'provider_initialized',
      'stream_connected',
      'events_received',
    ]
  );
  const updated = setDiagnosticStage(stages, 'room_resolved', {
    status: 'pass',
    detail: 'Resolved roomId=123',
    durationMs: 42,
  });
  const target = updated.find((s) => s.id === 'room_resolved');
  assert.equal(target?.status, 'pass');
  assert.equal(target?.durationMs, 42);
});

test('configureConnectorRoutes toggles Euler route between direct and eulerstream modes', () => {
  configureConnectorRoutes(undefined, 'direct');
  assert.equal(RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute, true);
  assert.equal(IsLiveRouteConfig.skipFetchRoomIdFromEulerRoute, true);

  configureConnectorRoutes(undefined, 'eulerstream');
  assert.equal(RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute, false);
  assert.equal(IsLiveRouteConfig.skipFetchRoomIdFromEulerRoute, false);
});

test('classifyTikTokError identifies geo/region restrictions and normalizeChatEvent preserves Unicode users', () => {
  const geo = classifyTikTokError(new Error('Stream is not available in your region'), 'tv_asahi_news');
  assert.equal(geo.code, 'ROOM_PRIVATE_OR_INACCESSIBLE');
  assert.equal(geo.status, 'error');

  const jpEv = normalizeChatEvent(
    {
      common: { msgId: 'jp-77' },
      user: {
        uniqueId: 'はたや_jp',
        nickname: 'はたや',
        region: 'JP',
      },
      contentLanguage: 'ja',
      content: '内閣 500',
    },
    '7717613722567707399'
  );
  assert.ok(jpEv);
  assert.equal(jpEv?.normalized.username, 'はたや_jp');
  assert.equal(jpEv?.normalized.displayName, 'はたや');
  assert.equal(jpEv?.regionHint, 'JP');
  assert.equal(jpEv?.languageHint, 'ja');
});

