import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type http from 'node:http';
import type express from 'express';
import {
  appendTikTokOAuthCookie,
  buildTikTokAuthorizeUrl,
  clearAllTikTokOAuthStores,
  computeTikTokCodeChallenge,
  consumeTikTokOAuthState,
  createTikTokOAuthSession,
  createTikTokOAuthState,
  deleteTikTokOAuthSession,
  exchangeTikTokCodeForToken,
  fetchTikTokUserInfo,
  generatePkceCodeVerifier,
  getTikTokOAuthSession,
  isAllowedOAuthOrigin,
  OAUTH_STATE_COOKIE_NAME,
  renderOAuthCallbackHtml,
  renderPublicLegalPageHtml,
  resolveTikTokVerificationText,
} from './tiktokOAuth.ts';

test('createTikTokOAuthState and consumeTikTokOAuthState enforce single-use nonce and timingSafeEqual', () => {
  clearAllTikTokOAuthStores();
  const created = createTikTokOAuthState({ roomId: 'main', usePkce: true });
  assert.ok(created.state.length > 20);
  assert.ok(created.nonce.length > 20);
  assert.ok(created.codeChallenge && /^[0-9a-f]{64}$/.test(created.codeChallenge));

  // Wrong nonce rejected AND state invalidated (cannot retry brute force)
  const bad = consumeTikTokOAuthState(created.state, 'wrong-nonce');
  assert.equal(bad.ok, false);

  const replayAfterBad = consumeTikTokOAuthState(created.state, created.nonce);
  assert.equal(replayAfterBad.ok, false);

  // Fresh state succeeds once, then replay fails
  const second = createTikTokOAuthState({ roomId: 'room-vip', usePkce: true });
  const good = consumeTikTokOAuthState(second.state, second.nonce);
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.roomId, 'room-vip');
    assert.ok(good.codeVerifier && good.codeVerifier.length === 64);
    assert.equal(computeTikTokCodeChallenge(good.codeVerifier), second.codeChallenge);
  }

  const replay = consumeTikTokOAuthState(second.state, second.nonce);
  assert.equal(replay.ok, false);
});

test('computeTikTokCodeChallenge generates lowercase hex SHA-256 matching TikTok Login Kit spec', () => {
  const verifier = generatePkceCodeVerifier(64);
  assert.equal(verifier.length, 64);
  const expected = crypto.createHash('sha256').update(verifier, 'utf8').digest('hex');
  assert.equal(computeTikTokCodeChallenge(verifier), expected);
});

test('buildTikTokAuthorizeUrl encodes official Login Kit v2 parameters and optional PKCE', () => {
  const urlStr = buildTikTokAuthorizeUrl({
    clientKey: 'aw_test_key',
    redirectUri: 'https://example.run.app/auth/callback',
    scope: 'user.info.basic,user.info.profile',
    state: 'state_123',
    codeChallenge: 'abc123hex',
  });
  const url = new URL(urlStr);
  assert.equal(url.origin + url.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(url.searchParams.get('client_key'), 'aw_test_key');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.run.app/auth/callback');
  assert.equal(url.searchParams.get('scope'), 'user.info.basic,user.info.profile');
  assert.equal(url.searchParams.get('state'), 'state_123');
  assert.equal(url.searchParams.get('code_challenge'), 'abc123hex');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
});

test('exchangeTikTokCodeForToken sends form-urlencoded body and parses token fields', async () => {
  let seenUrl = '';
  let seenContentType = '';
  let seenBody = '';
  const mockFetch: typeof fetch = async (input, init) => {
    seenUrl = String(input);
    seenContentType = String((init?.headers as Record<string, string>)['Content-Type'] ?? '');
    seenBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        access_token: 'act.mock123',
        expires_in: 86400,
        open_id: 'open_999',
        refresh_token: 'rft.mock456',
        refresh_expires_in: 31536000,
        scope: 'user.info.basic,user.info.profile',
        token_type: 'Bearer',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const token = await exchangeTikTokCodeForToken(
    {
      clientKey: 'ck_1',
      clientSecret: 'cs_1',
      code: 'auth_code_xyz',
      redirectUri: 'https://example.run.app/auth/callback',
      codeVerifier: 'verifier_abc',
    },
    mockFetch
  );

  assert.equal(seenUrl, 'https://open.tiktokapis.com/v2/oauth/token/');
  assert.equal(seenContentType, 'application/x-www-form-urlencoded');
  const params = new URLSearchParams(seenBody);
  assert.equal(params.get('grant_type'), 'authorization_code');
  assert.equal(params.get('code'), 'auth_code_xyz');
  assert.equal(params.get('code_verifier'), 'verifier_abc');
  assert.equal(token.accessToken, 'act.mock123');
  assert.equal(token.openId, 'open_999');
  assert.deepEqual(token.scopes, ['user.info.basic', 'user.info.profile']);
});

test('fetchTikTokUserInfo falls back to user.info.basic when user.info.profile scope is unauthorized and sanitizes URLs', async () => {
  let callCount = 0;
  const mockFetch: typeof fetch = async (input) => {
    callCount++;
    const url = String(input);
    if (callCount === 1) {
      assert.ok(url.includes('username'));
      return new Response(
        JSON.stringify({
          error: { code: 'scope_not_authorized', message: 'user.info.profile not authorized' },
        }),
        { status: 401 }
      );
    }
    return new Response(
      JSON.stringify({
        data: {
          user: {
            open_id: 'open_abc',
            display_name: 'Ken Creator',
            avatar_url: 'javascript:alert(1)',
          },
        },
        error: { code: 'ok' },
      }),
      { status: 200 }
    );
  };

  const account = await fetchTikTokUserInfo('act.token', { scopes: ['user.info.basic'] }, mockFetch);
  assert.equal(callCount, 2);
  assert.equal(account.openId, 'open_abc');
  assert.equal(account.displayName, 'Ken Creator');
  assert.equal(account.username, null);
  assert.equal(account.avatarUrl, null);
});

test('renderOAuthCallbackHtml escapes XSS payloads and preserves Return to KENTOK V3 link', () => {
  const html = renderOAuthCallbackHtml({
    success: true,
    roomId: 'main',
    account: {
      openId: 'oid_1',
      username: 'ken</script><script>alert(1)',
      displayName: 'Ken <img src=x onerror=alert(1)>',
      scopes: ['user.info.basic'],
      connectedAtIso: new Date().toISOString(),
    },
  });
  assert.equal(html.includes('<script>alert(1)'), false);
  assert.ok(html.includes('\\u003c/script>'));
  assert.ok(html.includes('href="/?room=main"'));
  assert.ok(html.includes('window.opener.postMessage(payload, window.location.origin)'));
});

test('appendTikTokOAuthCookie omits Partitioned on HTTPS SameSite=None and respects HTTP Lax', () => {
  const appended: string[] = [];
  const fakeRes = {
    append(_header: string, value: string) {
      appended.push(value);
    },
  } as unknown as express.Response;

  const httpsReq = {
    headers: { 'x-forwarded-proto': 'https', host: 'example.run.app' },
    socket: {},
  } as unknown as http.IncomingMessage;

  appendTikTokOAuthCookie(httpsReq, fakeRes, OAUTH_STATE_COOKIE_NAME, 'nonce-abc', {
    path: '/auth/callback',
    maxAgeSec: 600,
  });
  assert.equal(appended.length, 1);
  assert.ok(appended[0].includes('HttpOnly'));
  assert.ok(appended[0].includes('Secure'));
  assert.ok(appended[0].includes('SameSite=None'));
  assert.equal(appended[0].includes('Partitioned'), false);

  const httpReq = {
    headers: { host: 'localhost:3000' },
    socket: {},
  } as unknown as http.IncomingMessage;
  appendTikTokOAuthCookie(httpReq, fakeRes, OAUTH_STATE_COOKIE_NAME, 'nonce-local', {
    path: '/auth/callback',
    maxAgeSec: 600,
  });
  assert.ok(appended[1].includes('SameSite=Lax'));
  assert.equal(appended[1].includes('Partitioned'), false);
});

test('isAllowedOAuthOrigin and server-side OAuth session store behave securely', () => {
  clearAllTikTokOAuthStores();
  const validReq = {
    headers: {
      origin: 'https://kentok.example.run.app',
      'x-forwarded-host': 'kentok.example.run.app',
      'x-forwarded-proto': 'https',
    },
    socket: {},
  } as unknown as http.IncomingMessage;
  assert.equal(isAllowedOAuthOrigin(validReq), true);

  const evilReq = {
    headers: {
      origin: 'https://evil.attacker.com',
      'x-forwarded-host': 'kentok.example.run.app',
      'x-forwarded-proto': 'https',
    },
    socket: {},
  } as unknown as http.IncomingMessage;
  assert.equal(isAllowedOAuthOrigin(evilReq), false);

  const noOriginReq = {
    headers: {
      'x-forwarded-host': 'kentok.example.run.app',
      'x-forwarded-proto': 'https',
    },
    socket: {},
  } as unknown as http.IncomingMessage;
  assert.equal(isAllowedOAuthOrigin(noOriginReq), false);

  const sess = createTikTokOAuthSession({
    roomId: 'main',
    token: {
      accessToken: 'secret-token',
      refreshToken: null,
      expiresIn: 3600,
      refreshExpiresIn: null,
      openId: 'oid_1',
      scopes: ['user.info.basic'],
      tokenType: 'Bearer',
    },
    account: {
      openId: 'oid_1',
      username: 'kenshop099',
      displayName: 'Ken Shop',
      scopes: ['user.info.basic'],
      connectedAtIso: new Date().toISOString(),
    },
  });
  assert.equal(getTikTokOAuthSession(sess.sessionId)?.accessToken, 'secret-token');
  deleteTikTokOAuthSession(sess.sessionId);
  assert.equal(getTikTokOAuthSession(sess.sessionId), null);
});

test('resolveTikTokVerificationText reads env verification files safely and rejects path traversal', () => {
  const prevFile = process.env.TIKTOK_SITE_VERIFICATION_FILE;
  const prevContent = process.env.TIKTOK_SITE_VERIFICATION_CONTENT;
  try {
    process.env.TIKTOK_SITE_VERIFICATION_FILE = 'tiktokAbCd1234.txt,tiktokEfGh5678.txt';
    process.env.TIKTOK_SITE_VERIFICATION_CONTENT =
      'tiktok-developers-site-verification=AbCd1234;tiktok-developers-site-verification=EfGh5678';

    assert.equal(
      resolveTikTokVerificationText('tiktokAbCd1234.txt'),
      'tiktok-developers-site-verification=AbCd1234'
    );
    assert.equal(
      resolveTikTokVerificationText('tiktokEfGh5678.txt'),
      'tiktok-developers-site-verification=EfGh5678'
    );
    assert.equal(resolveTikTokVerificationText('../package.json'), null);
    assert.equal(resolveTikTokVerificationText('robots.txt'), null);
    assert.equal(resolveTikTokVerificationText('tiktokUnknown999.txt'), null);
  } finally {
    process.env.TIKTOK_SITE_VERIFICATION_FILE = prevFile;
    process.env.TIKTOK_SITE_VERIFICATION_CONTENT = prevContent;
  }
});

test('renderPublicLegalPageHtml renders public Terms of Service and Privacy Policy pages cleanly', () => {
  const termsHtml = renderPublicLegalPageHtml('terms', 'https://kentok.example.run.app');
  assert.ok(termsHtml.includes('Terms of Service'));
  assert.ok(termsHtml.includes('KENSUI'));
  assert.ok(termsHtml.includes('https://kentok.example.run.app'));
  assert.ok(termsHtml.includes('href="/terms"'));
  assert.ok(termsHtml.includes('href="/privacy"'));

  const privacyHtml = renderPublicLegalPageHtml('privacy', 'https://kentok.example.run.app');
  assert.ok(privacyHtml.includes('Privacy Policy'));
  assert.ok(privacyHtml.includes('KENSUI'));
  assert.ok(privacyHtml.includes('user.info.basic'));
});
