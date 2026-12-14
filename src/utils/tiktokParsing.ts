export interface ParsedTikTokTarget {
  valid: boolean;
  inputType: 'username' | 'profile_url' | 'live_url' | 'short_url' | 'room_id' | 'invalid';
  username: string;
  roomId: string | null;
  shortUrl: string | null;
  canonicalDisplay: string;
  error?: string;
}

const ALLOWED_TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'live.tiktok.com',
  'webcast.tiktok.com',
]);

const SHORT_TIKTOK_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com']);

export function isAllowedTikTokHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  if (!clean) return false;
  if (ALLOWED_TIKTOK_HOSTS.has(clean)) return true;
  return clean.endsWith('.tiktok.com') && !clean.startsWith('.');
}

export function normalizeTikTokUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '')
    .toLowerCase()
    .slice(0, 32);
}

export function isValidTikTokUsername(username: string): boolean {
  if (!username || username.length < 2 || username.length > 32) return false;
  if (/^\.+$/.test(username) || username.endsWith('.')) return false;
  return /^[a-zA-Z0-9._]+$/.test(username);
}

export function parseTikTokInput(rawInput: string): ParsedTikTokTarget {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      inputType: 'invalid',
      username: '',
      roomId: null,
      shortUrl: null,
      canonicalDisplay: '',
      error: 'Enter a TikTok @username, profile URL, LIVE URL, or Room ID.',
    };
  }

  // Bare numeric TikTok LIVE room ID (typically 16-20 digits)
  if (/^\d{15,22}$/.test(trimmed)) {
    return {
      valid: true,
      inputType: 'room_id',
      username: '',
      roomId: trimmed,
      shortUrl: null,
      canonicalDisplay: `Room ${trimmed}`,
    };
  }

  // Bare domain URLs without protocol (e.g. "tiktok.com/@user/live", "vm.tiktok.com/Z...")
  const maybeUrl =
    /^(?:https?:\/\/)/i.test(trimmed)
      ? trimmed
      : /^(?:www\.|m\.|vm\.|vt\.|live\.)?tiktok\.com\//i.test(trimmed)
        ? `https://${trimmed}`
        : null;

  if (maybeUrl) {
    try {
      const parsed = new URL(maybeUrl);
      const host = parsed.hostname.toLowerCase();
      if (!isAllowedTikTokHost(host)) {
        return {
          valid: false,
          inputType: 'invalid',
          username: '',
          roomId: null,
          shortUrl: null,
          canonicalDisplay: trimmed,
          error: 'Only official tiktok.com URLs or TikTok @usernames are supported.',
        };
      }

      const roomIdParam = parsed.searchParams.get('room_id') ?? parsed.searchParams.get('roomId');
      const validRoomId = roomIdParam && /^\d{15,22}$/.test(roomIdParam.trim()) ? roomIdParam.trim() : null;

      if (SHORT_TIKTOK_HOSTS.has(host) || /^\/t\/[a-zA-Z0-9_-]+/i.test(parsed.pathname)) {
        return {
          valid: true,
          inputType: 'short_url',
          username: '',
          roomId: validRoomId,
          shortUrl: parsed.toString(),
          canonicalDisplay: parsed.toString(),
        };
      }

      let decodedPath = parsed.pathname;
      try {
        decodedPath = decodeURIComponent(parsed.pathname);
      } catch {
        decodedPath = parsed.pathname;
      }

      const pathRoomMatch = decodedPath.match(/^\/(?:share\/)?live\/(\d{15,22})(?:\/|$)/i);
      const effectiveRoomId = validRoomId ?? (pathRoomMatch ? pathRoomMatch[1] : null);
      const handleMatch = decodedPath.match(/^\/@([a-zA-Z0-9._]+)/);
      const isLivePath = /\/live(?:\/|$)/i.test(decodedPath) || decodedPath.startsWith('/live');
      const username = handleMatch ? normalizeTikTokUsername(handleMatch[1]) : '';

      if (username && !isValidTikTokUsername(username)) {
        return {
          valid: false,
          inputType: 'invalid',
          username: '',
          roomId: effectiveRoomId,
          shortUrl: null,
          canonicalDisplay: trimmed,
          error: 'Invalid TikTok username inside URL.',
        };
      }

      if (!username && !effectiveRoomId) {
        return {
          valid: false,
          inputType: 'invalid',
          username: '',
          roomId: null,
          shortUrl: null,
          canonicalDisplay: trimmed,
          error: 'TikTok URL does not include a @username or room_id.',
        };
      }

      return {
        valid: true,
        inputType: isLivePath || effectiveRoomId ? 'live_url' : 'profile_url',
        username,
        roomId: effectiveRoomId,
        shortUrl: null,
        canonicalDisplay: username ? `@${username}` : `Room ${effectiveRoomId}`,
      };
    } catch {
      return {
        valid: false,
        inputType: 'invalid',
        username: '',
        roomId: null,
        shortUrl: null,
        canonicalDisplay: trimmed,
        error: 'Invalid TikTok URL format.',
      };
    }
  }

  // Plain @username or username
  const username = normalizeTikTokUsername(trimmed);
  if (!isValidTikTokUsername(username)) {
    return {
      valid: false,
      inputType: 'invalid',
      username: '',
      roomId: null,
      shortUrl: null,
      canonicalDisplay: trimmed,
      error: 'Enter a valid TikTok @username (2–32 letters, numbers, underscores, or periods) or Live URL.',
    };
  }

  return {
    valid: true,
    inputType: 'username',
    username,
    roomId: null,
    shortUrl: null,
    canonicalDisplay: `@${username}`,
  };
}
