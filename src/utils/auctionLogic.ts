import type {
  AuctionSlot,
  GiftExtendMode,
  GiftExtensionTier,
  LiveComment,
  StreamSettings,
  TopBidderEntry,
  VouchRecord,
  WinnerRecord,
} from '../types/auction';

export function normalizeBidderKey(username: string): string {
  return username.replace(/^@+/, '').trim().toLowerCase();
}

export function cleanBidderDisplayName(username: string): string {
  return username.replace(/^@+/, '').trim() || 'guest';
}

export interface BidParseResult {
  isBidAttempt: boolean;
  amount: number | null;
  isValidBid: boolean;
  isQuestion: boolean;
  reason?: string;
}

export interface BidRuleOptions {
  noMinimum?: boolean;
  allowNumericOnlyBids?: boolean;
}

const DEFAULT_KEYWORDS = ['mine', 'steal', 'bid', 'grab', 'lock', 'g', 'get'];

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCompactCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatCurrency(amount: number, symbol = 'c'): string {
  if (symbol === 'c' || symbol.toLowerCase() === 'coins') {
    return `${amount.toLocaleString('en-US')} c`;
  }
  return `${symbol}${amount.toLocaleString('en-US')}`;
}

export function parseCommentBid(
  rawText: string,
  currentBid: number,
  minIncrement: number,
  hasLeadingBidder: boolean,
  keywords: string[] = DEFAULT_KEYWORDS,
  options: BidRuleOptions = {}
): BidParseResult {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const isQuestion = text.includes('?');
  const noMinimum = options.noMinimum ?? false;
  const allowNumericOnlyBids = options.allowNumericOnlyBids ?? true;

  const normalizedKeywords = keywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  const keywordPattern = normalizedKeywords.length
    ? `(?:${normalizedKeywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`
    : '(?:mine|steal|bid|g)';

  // Match keyword + amount (e.g. "mine 950", "steal $1,050", "@kentok bid 1200")
  const keywordWithAmount = new RegExp(`\\b${keywordPattern}\\b[^\\d]{0,12}\\$?([\\d,]+)`, 'i');
  // Match amount + keyword (e.g. "500 mine", "1000 g")
  const amountWithKeyword = new RegExp(`^\\s*\\$?([\\d,]+)\\s*${keywordPattern}\\b`, 'i');
  const pureAmount = /^\s*\$?([\d,]+)\s*$/;

  const kwMatch = lower.match(keywordWithAmount);
  const revMatch = lower.match(amountWithKeyword);
  const pureMatch = allowNumericOnlyBids ? text.match(pureAmount) : null;
  const matchedStr = kwMatch?.[1] ?? revMatch?.[1] ?? pureMatch?.[1] ?? null;

  if (!matchedStr) {
    return {
      isBidAttempt: false,
      amount: null,
      isValidBid: false,
      isQuestion,
    };
  }

  const parsed = Number.parseInt(matchedStr.replace(/,/g, ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      isBidAttempt: true,
      amount: null,
      isValidBid: false,
      isQuestion,
      reason: 'Invalid amount',
    };
  }

  const minimumRequired = noMinimum
    ? hasLeadingBidder
      ? currentBid + 1
      : 1
    : hasLeadingBidder
      ? currentBid + minIncrement
      : currentBid;

  if (parsed < minimumRequired) {
    return {
      isBidAttempt: true,
      amount: parsed,
      isValidBid: false,
      isQuestion,
      reason: `Minimum bid is ${minimumRequired}`,
    };
  }

  return {
    isBidAttempt: true,
    amount: parsed,
    isValidBid: true,
    isQuestion,
  };
}

export function applyCommentToSlot(
  slot: AuctionSlot,
  input: {
    id: string;
    username: string;
    handle: string;
    avatarUrl?: string | null;
    source?: 'tiktok' | 'web' | 'host';
    text: string;
    timestamp: string;
  },
  settings: Pick<StreamSettings, 'bidKeywords'> &
    Partial<Pick<StreamSettings, 'noMinimum' | 'allowNumericOnlyBids'>>
): { updatedSlot: AuctionSlot; comment: LiveComment } {
  if (slot.status === 'sold') {
    const comment: LiveComment = {
      id: input.id,
      slotId: slot.id,
      username: input.username,
      handle: input.handle,
      avatarUrl: input.avatarUrl ?? null,
      source: input.source ?? 'web',
      text: input.text,
      timestamp: input.timestamp,
      isBidAttempt: false,
      parsedBidAmount: null,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: input.text.includes('?'),
      rejectionReason: 'Round already locked',
    };
    return { updatedSlot: slot, comment };
  }

  const parsed = parseCommentBid(
    input.text,
    slot.currentBid,
    slot.minIncrement,
    slot.leadingBidder !== null,
    settings.bidKeywords,
    {
      noMinimum: settings.noMinimum ?? false,
      allowNumericOnlyBids: settings.allowNumericOnlyBids ?? true,
    }
  );

  if (parsed.isValidBid && parsed.amount !== null) {
    const existingAll = normalizeAndSortTopBidders(
      Array.isArray(slot.topBidders) ? slot.topBidders : getTopBidders(slot, 30)
    );
    const cleanUser = cleanBidderDisplayName(input.username);
    const key = normalizeBidderKey(cleanUser);
    const nextEntry: TopBidderEntry = {
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: input.avatarUrl ?? null,
      amount: parsed.amount,
      comment: input.text.trim(),
      timestamp: input.timestamp,
    };
    const mergedTop = normalizeAndSortTopBidders([
      nextEntry,
      ...existingAll.filter((entry) => normalizeBidderKey(entry.username) !== key),
    ]).slice(0, 30);

    const updatedSlot: AuctionSlot = {
      ...slot,
      currentBid: parsed.amount,
      bidCount: slot.bidCount + 1,
      leadingBidder: cleanUser,
      leadingAvatarUrl: input.avatarUrl ?? null,
      leadingComment: input.text.trim(),
      topBidders: mergedTop,
    };
    const comment: LiveComment = {
      id: input.id,
      slotId: slot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: input.avatarUrl ?? null,
      source: input.source ?? 'web',
      text: input.text.trim(),
      timestamp: input.timestamp,
      isBidAttempt: true,
      parsedBidAmount: parsed.amount,
      isValidBid: true,
      isWinningBid: true,
      isQuestion: parsed.isQuestion,
    };
    return { updatedSlot, comment };
  }

  const comment: LiveComment = {
    id: input.id,
    slotId: slot.id,
    username: input.username,
    handle: input.handle,
    avatarUrl: input.avatarUrl ?? null,
    source: input.source ?? 'web',
    text: input.text.trim(),
    timestamp: input.timestamp,
    isBidAttempt: parsed.isBidAttempt,
    parsedBidAmount: parsed.amount,
    isValidBid: false,
    isWinningBid: false,
    isQuestion: parsed.isQuestion,
    rejectionReason: parsed.reason,
  };

  return { updatedSlot: slot, comment };
}

export function normalizeAndSortTopBidders(entries: TopBidderEntry[]): TopBidderEntry[] {
  const deduped = new Map<string, TopBidderEntry>();
  for (const raw of entries) {
    if (!raw || typeof raw.username !== 'string') continue;
    const cleanUser = cleanBidderDisplayName(raw.username);
    const key = normalizeBidderKey(cleanUser);
    if (!key) continue;
    const amount = Number.isFinite(raw.amount) ? Math.max(0, Math.round(raw.amount)) : 0;
    if (amount <= 0) continue;

    const normalized: TopBidderEntry = {
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: raw.avatarUrl ?? null,
      amount,
      comment: raw.comment ?? '',
      timestamp: raw.timestamp ?? '',
    };

    const existing = deduped.get(key);
    if (!existing || normalized.amount > existing.amount) {
      deduped.set(key, normalized);
    }
  }
  return Array.from(deduped.values()).sort((a, b) => b.amount - a.amount);
}

export function getTopBidders(slot: AuctionSlot, limit = 3): TopBidderEntry[] {
  if (Array.isArray(slot.topBidders) && slot.topBidders.length > 0) {
    return normalizeAndSortTopBidders(slot.topBidders).slice(0, limit);
  }
  if (slot.leadingBidder && slot.currentBid > 0) {
    const cleanUser = cleanBidderDisplayName(slot.leadingBidder);
    return [
      {
        username: cleanUser,
        handle: `@${cleanUser}`,
        avatarUrl: slot.leadingAvatarUrl ?? null,
        amount: slot.currentBid,
        comment: slot.leadingComment ?? '',
        timestamp: '',
      },
    ];
  }
  return [];
}

export function getGiftTimeBonusSeconds(
  giftValue: number | null | undefined,
  customTiers?: GiftExtensionTier[]
): number {
  if (giftValue === null || giftValue === undefined || !Number.isFinite(giftValue) || giftValue <= 0) {
    return 0;
  }
  if (Array.isArray(customTiers)) {
    const sorted = [...customTiers]
      .filter((t) => Number.isFinite(t.minValue) && t.minValue > 0 && Number.isFinite(t.addSeconds) && t.addSeconds >= 0)
      .sort((a, b) => b.minValue - a.minValue);
    for (const tier of sorted) {
      if (giftValue >= tier.minValue) {
        return Math.round(tier.addSeconds);
      }
    }
    return 0;
  }
  if (giftValue < 10) return 0;
  if (giftValue >= 500) return 30;
  if (giftValue >= 100) return 15;
  if (giftValue >= 30) return 10;
  return 5;
}

export function resolveEffectiveGiftValue(
  giftName: string,
  reportedUnitValue: number | null,
  quantity: number,
  settings?: Pick<StreamSettings, 'giftValueOverrides'>
): number | null {
  const safeQty = Math.max(1, Math.round(quantity || 1));
  const cleanName = giftName.trim().toLowerCase();
  const overrides = settings?.giftValueOverrides;
  if (overrides && cleanName) {
    for (const [k, val] of Object.entries(overrides)) {
      if (k.trim().toLowerCase() === cleanName && typeof val === 'number' && Number.isFinite(val) && val > 0) {
        return Math.round(val * safeQty);
      }
    }
  }
  if (reportedUnitValue !== null && reportedUnitValue !== undefined && Number.isFinite(reportedUnitValue) && reportedUnitValue > 0) {
    return Math.round(reportedUnitValue * safeQty);
  }
  return null;
}

export function evaluateGiftQualification(
  giftName: string,
  totalValue: number | null,
  settings?: Pick<StreamSettings, 'giftsQualifyForBids' | 'minGiftValue' | 'giftFilterMode' | 'qualifyingGifts'>
): { qualifies: boolean; reason?: string } {
  if (settings?.giftsQualifyForBids === false) {
    return { qualifies: false, reason: 'Gift bidding disabled' };
  }
  if (settings?.giftFilterMode === 'allowlist') {
    const allowed = (settings.qualifyingGifts ?? []).map((g) => g.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(giftName.trim().toLowerCase())) {
      return { qualifies: false, reason: `${giftName} not in qualifying gifts` };
    }
  }
  if (totalValue === null || !Number.isFinite(totalValue) || totalValue <= 0) {
    return { qualifies: false, reason: 'Gift value unavailable from TikTok' };
  }
  const minVal = Math.max(1, Math.round(settings?.minGiftValue ?? 1));
  if (totalValue < minVal) {
    return { qualifies: false, reason: `Below minimum gift value (${minVal})` };
  }
  return { qualifies: true };
}

export function detectTopTie(topBidders: TopBidderEntry[]): {
  isTie: boolean;
  tieAmount: number;
  tieBidders: string[];
} {
  if (topBidders.length >= 2 && topBidders[0].amount > 0 && topBidders[0].amount === topBidders[1].amount) {
    const tieAmount = topBidders[0].amount;
    const tieBidders = topBidders
      .filter((b) => b.amount === tieAmount)
      .map((b) => b.username);
    return {
      isTie: true,
      tieAmount,
      tieBidders,
    };
  }
  return {
    isTie: false,
    tieAmount: 0,
    tieBidders: [],
  };
}

export function applyGiftToSlot(
  slot: AuctionSlot,
  input: {
    id: string;
    username: string;
    handle: string;
    avatarUrl?: string | null;
    source?: 'tiktok' | 'web' | 'host';
    giftName: string;
    giftQuantity?: number;
    giftValue: number;
    bonusGiftValue?: number;
    extensionTiers?: GiftExtensionTier[];
    timestamp: string;
  }
): {
  updatedSlot: AuctionSlot;
  comment: LiveComment;
  isTie: boolean;
  tieAmount: number;
  tieBidders: string[];
  timeBonusSeconds: number;
} {
  const cleanValue = Math.max(1, Math.round(input.giftValue));
  const cleanQty = Math.max(1, Math.round(input.giftQuantity ?? 1));
  const timeBonusSeconds = getGiftTimeBonusSeconds(input.bonusGiftValue ?? cleanValue, input.extensionTiers);
  const cleanUser = cleanBidderDisplayName(input.username);

  if (slot.status === 'sold') {
    const comment: LiveComment = {
      id: input.id,
      slotId: slot.id,
      username: cleanUser,
      handle: `@${cleanUser}`,
      avatarUrl: input.avatarUrl ?? null,
      source: input.source ?? 'tiktok',
      text: `Sent ${cleanQty > 1 ? `${cleanQty}x ` : ''}${input.giftName} (${cleanValue} c)`,
      timestamp: input.timestamp,
      isBidAttempt: true,
      isGift: true,
      giftName: input.giftName,
      giftQuantity: cleanQty,
      giftValue: cleanValue,
      timeBonusSeconds: 0,
      parsedBidAmount: cleanValue,
      isValidBid: false,
      isWinningBid: false,
      isQuestion: false,
      rejectionReason: 'Round already locked',
    };
    return {
      updatedSlot: slot,
      comment,
      isTie: false,
      tieAmount: 0,
      tieBidders: [],
      timeBonusSeconds: 0,
    };
  }

  const existingAll = normalizeAndSortTopBidders(
    Array.isArray(slot.topBidders) ? slot.topBidders : getTopBidders(slot, 30)
  );
  const key = normalizeBidderKey(cleanUser);
  const prevEntry = existingAll.find((e) => normalizeBidderKey(e.username) === key);
  const newTotal = (prevEntry?.amount ?? 0) + cleanValue;

  const nextEntry: TopBidderEntry = {
    username: cleanUser,
    handle: `@${cleanUser}`,
    avatarUrl: input.avatarUrl ?? prevEntry?.avatarUrl ?? null,
    amount: newTotal,
    comment: `${cleanQty > 1 ? `${cleanQty}x ` : ''}${input.giftName} (+${cleanValue})`,
    timestamp: input.timestamp,
  };

  // Preserve chronological precedence on equal amounts while putting newest tied bidder in Top 2
  const others = existingAll.filter((e) => normalizeBidderKey(e.username) !== key);
  const mergedTop = [...others, nextEntry]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 30);

  const leader = mergedTop[0];
  const tieInfo = detectTopTie(mergedTop);

  const updatedSlot: AuctionSlot = {
    ...slot,
    currentBid: leader.amount,
    bidCount: slot.bidCount + 1,
    leadingBidder: leader.username,
    leadingAvatarUrl: leader.avatarUrl ?? null,
    leadingComment: leader.comment,
    topBidders: mergedTop,
  };

  const comment: LiveComment = {
    id: input.id,
    slotId: slot.id,
    username: cleanUser,
    handle: `@${cleanUser}`,
    avatarUrl: input.avatarUrl ?? null,
    source: input.source ?? 'tiktok',
    text: `Sent ${cleanQty > 1 ? `${cleanQty}x ` : ''}${input.giftName} (${cleanValue.toLocaleString('en-US')} c) · Total ${newTotal.toLocaleString('en-US')} c`,
    timestamp: input.timestamp,
    isBidAttempt: true,
    isGift: true,
    giftName: input.giftName,
    giftQuantity: cleanQty,
    giftValue: cleanValue,
    timeBonusSeconds,
    parsedBidAmount: newTotal,
    isValidBid: true,
    isWinningBid: normalizeBidderKey(leader.username) === key && !tieInfo.isTie,
    isQuestion: false,
  };

  return {
    updatedSlot,
    comment,
    isTie: tieInfo.isTie,
    tieAmount: tieInfo.tieAmount,
    tieBidders: tieInfo.tieBidders,
    timeBonusSeconds,
  };
}

export function isSnipePhaseActive(
  snipeActive: boolean,
  timerRunning: boolean,
  secondsLeft: number
): boolean {
  return snipeActive && timerRunning && secondsLeft > 0;
}

export function shouldTriggerSnipeDelay(
  secondsLeft: number,
  timerRunning: boolean,
  snipeDelaySeconds: number
): boolean {
  return timerRunning && snipeDelaySeconds > 0 && secondsLeft > 0 && secondsLeft <= snipeDelaySeconds;
}

export function computeSnipeSecondsLeft(
  _secondsLeft: number,
  snipeDelaySeconds: number
): number {
  if (snipeDelaySeconds <= 0) return _secondsLeft;
  return snipeDelaySeconds;
}

export interface CoinSnipeDelayInput {
  giftValue: number | null | undefined;
  customTiers?: GiftExtensionTier[];
  secondsLeft: number;
  timerRunning: boolean;
  snipeActive: boolean;
  extendMode?: GiftExtendMode;
  isSlotSold?: boolean;
  bonusSecondsOverride?: number;
  currentActiveSnipeDelaySeconds?: number | null;
}

export interface CoinSnipeDelayResult {
  tierDelaySeconds: number;
  appliedDelaySeconds: number;
  nextSecondsLeft: number;
  nextSnipeActive: boolean;
  nextActiveSnipeDelaySeconds: number | null;
  snipeTriggered: boolean;
}

export function resolveCoinSnipeDelayUpdate(input: CoinSnipeDelayInput): CoinSnipeDelayResult {
  const tierDelaySeconds =
    typeof input.bonusSecondsOverride === 'number' && Number.isFinite(input.bonusSecondsOverride)
      ? Math.max(0, Math.round(input.bonusSecondsOverride))
      : getGiftTimeBonusSeconds(input.giftValue, input.customTiers);

  const extendMode = input.extendMode ?? 'always_when_running';
  const isRunning = !input.isSlotSold && input.timerRunning && input.secondsLeft > 0;
  const inSnipe = isSnipePhaseActive(input.snipeActive, input.timerRunning, input.secondsLeft);
  const currentDelay =
    typeof input.currentActiveSnipeDelaySeconds === 'number' && input.currentActiveSnipeDelaySeconds > 0
      ? input.currentActiveSnipeDelaySeconds
      : null;

  if (!isRunning || tierDelaySeconds <= 0) {
    return {
      tierDelaySeconds,
      appliedDelaySeconds: 0,
      nextSecondsLeft: input.secondsLeft,
      nextSnipeActive: input.snipeActive,
      nextActiveSnipeDelaySeconds: currentDelay,
      snipeTriggered: false,
    };
  }

  // Phase 1 (LIVE BID running): NEVER immediately trigger Snipe Delay or alter/pause/reset main timer.
  // Only store the coin-based Snipe Delay tier if extendMode allows updating during the running round.
  if (!inSnipe) {
    return {
      tierDelaySeconds,
      appliedDelaySeconds: 0,
      nextSecondsLeft: input.secondsLeft,
      nextSnipeActive: false,
      nextActiveSnipeDelaySeconds:
        extendMode === 'always_when_running' ? tierDelaySeconds : currentDelay,
      snipeTriggered: false,
    };
  }

  // Phase 2 (SNIPE DELAY already active): recalculate/reset the Snipe Delay countdown to the fixed coin tier.
  return {
    tierDelaySeconds,
    appliedDelaySeconds: tierDelaySeconds,
    nextSecondsLeft: tierDelaySeconds,
    nextSnipeActive: true,
    nextActiveSnipeDelaySeconds: tierDelaySeconds,
    snipeTriggered: true,
  };
}

export function generateClaimCode(slotNumber: string, bid: number): string {
  const cleanNum = slotNumber.replace(/[^A-Z0-9]/gi, '').slice(-2).padStart(2, '0');
  const suffix = ((bid * 37) % 8999) + 1000;
  return `KT-${cleanNum}-${suffix}`;
}

export function lockSlotWinner(
  slot: AuctionSlot,
  lockedAt: string
): { updatedSlot: AuctionSlot; winner: WinnerRecord | null } {
  if (slot.status === 'sold' || !slot.leadingBidder) {
    return { updatedSlot: slot, winner: null };
  }

  const cleanLeading = cleanBidderDisplayName(slot.leadingBidder);
  const compactHandle = cleanLeading.replace(/\s+/g, '');
  const asciiOnly = /^[a-zA-Z0-9_.]+$/.test(compactHandle);
  const handle = `@${(asciiOnly ? compactHandle.toLowerCase() : compactHandle) || 'winner'}`;
  const winner: WinnerRecord = {
    id: `win-${slot.id}-${Date.now()}`,
    slotId: slot.id,
    slotNumber: slot.slotNumber,
    slotTitle: slot.title,
    username: slot.leadingBidder,
    handle,
    winningBid: slot.currentBid,
    winningComment: slot.leadingComment ?? `mine ${slot.currentBid}`,
    claimCode: generateClaimCode(slot.slotNumber, slot.currentBid),
    claimStatus: 'Pending Claim',
    lockedAt,
  };

  return {
    updatedSlot: {
      ...slot,
      status: 'sold',
      winnerComment: null,
    },
    winner,
  };
}

export function getNextQueuedSlotId(slots: AuctionSlot[], currentId: string): string | null {
  const currentIndex = slots.findIndex((s) => s.id === currentId);
  const after = slots.slice(currentIndex + 1).find((s) => s.status === 'queued');
  if (after) return after.id;
  const anyQueued = slots.find((s) => s.status === 'queued' && s.id !== currentId);
  return anyQueued ? anyQueued.id : null;
}

export function buildWinnerCsv(winners: WinnerRecord[]): string {
  const header = ['Claim Code', 'Slot', 'Item', 'Winner', 'Handle', 'Winning Bid', 'Comment', 'Status', 'Locked At'];
  const escape = (val: string | number) => {
    const raw = String(val);
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const rows = winners.map((w) =>
    [
      w.claimCode,
      w.slotNumber,
      w.slotTitle,
      w.username,
      w.handle,
      w.winningBid,
      w.winningComment,
      w.claimStatus,
      w.lockedAt,
    ]
      .map(escape)
      .join(',')
  );
  return [header.map(escape).join(','), ...rows].join('\n');
}

export interface VouchTemplate {
  countryCode: string;
  countryName: string;
  message: string;
}

export const VOUCH_COUNTRY_OPTIONS: Array<{ code: string; name: string }> = [
  { code: 'PH', name: 'Philippines' },
  { code: 'US', name: 'United States' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'SG', name: 'Singapore' },
  { code: 'JP', name: 'Japan' },
  { code: 'KR', name: 'South Korea' },
  { code: 'ES', name: 'Spain / LatAm' },
  { code: 'BR', name: 'Brazil' },
  { code: 'TH', name: 'Thailand' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'FR', name: 'France' },
  { code: 'DE', name: 'Germany' },
  { code: 'AE', name: 'UAE' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'AU', name: 'Australia' },
  { code: 'CA', name: 'Canada' },
  { code: 'GLOBAL', name: 'Global' },
];

export const COUNTRY_NAMES: Record<string, string> = {
  PH: 'Philippines',
  US: 'United States',
  ID: 'Indonesia',
  MY: 'Malaysia',
  SG: 'Singapore',
  JP: 'Japan',
  KR: 'South Korea',
  CN: 'China',
  TW: 'Taiwan',
  TH: 'Thailand',
  VN: 'Vietnam',
  ES: 'Spain / LatAm',
  MX: 'Mexico',
  BR: 'Brazil',
  PT: 'Portugal',
  FR: 'France',
  DE: 'Germany',
  RU: 'Russia',
  SA: 'Saudi Arabia',
  AE: 'UAE',
  IN: 'India',
  PK: 'Pakistan',
  BD: 'Bangladesh',
  GB: 'United Kingdom',
  AU: 'Australia',
  CA: 'Canada',
  TR: 'Turkey',
  KH: 'Cambodia',
  MM: 'Myanmar',
  TROLL: 'Anti-Vouch / Troll',
  ALL: 'Global (All Countries)',
  GLOBAL: 'Global',
};

export function getCountryFlag(countryCode?: string | null): string {
  const clean = String(countryCode ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return '🌍';
  return String.fromCodePoint(
    0x1f1e6 + (clean.charCodeAt(0) - 65),
    0x1f1e6 + (clean.charCodeAt(1) - 65)
  );
}

export function getCountryName(countryCode?: string | null): string {
  const clean = String(countryCode ?? '').trim().toUpperCase();
  return COUNTRY_NAMES[clean] ?? (clean || 'Global');
}

export const AUTO_VOUCH_TEMPLATES: VouchTemplate[] = [
  { countryCode: 'PH', countryName: 'Philippines', message: 'Legit boss!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Legit robux! Salamat boss' },
  { countryCode: 'PH', countryName: 'Philippines', message: '100% legit boss, nareceive na robux!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Thanks boss, legit na legit!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Solid legit boss! Next round ulit' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Thank you po, legit robux!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'W host! Legit boss!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Salamat boss, legit talaga!' },
  { countryCode: 'PH', countryName: 'Philippines', message: '100% legit, received agad robux!' },
  { countryCode: 'PH', countryName: 'Philippines', message: 'Legit na legit! Ty sa robux boss' },
  { countryCode: 'US', countryName: 'United States', message: 'Legit boss! Fast robux gift, tysm!' },
  { countryCode: 'US', countryName: 'United States', message: '100% legit robux gifting, W stream!' },
  { countryCode: 'ID', countryName: 'Indonesia', message: 'Mantap boss, legit robux masuk!' },
  { countryCode: 'MY', countryName: 'Malaysia', message: 'Padu boss, memang legit robux!' },
  { countryCode: 'SG', countryName: 'Singapore', message: '100% legit bro, robux received!' },
  { countryCode: 'ES', countryName: 'Spain / LatAm', message: '¡100% legit bro, gracias por los robux!' },
  { countryCode: 'BR', countryName: 'Brazil', message: 'Muito legit mano, valeu pelos robux!' },
  { countryCode: 'JP', countryName: 'Japan', message: 'マジで本物！Robuxありがとう！' },
  { countryCode: 'KR', countryName: 'South Korea', message: '진짜 레짓! 로벅스 감사합니다!' },
  { countryCode: 'TH', countryName: 'Thailand', message: 'ของแท้แน่นอน ได้ Robux แล้ว ขอบคุณครับ!' },
  { countryCode: 'VN', countryName: 'Vietnam', message: 'Uy tín quá bạn ơi, đã nhận Robux!' },
  { countryCode: 'FR', countryName: 'France', message: '100% legit merci pour les robux !' },
  { countryCode: 'DE', countryName: 'Germany', message: 'Absolut legit, danke für die Robux!' },
  { countryCode: 'AE', countryName: 'UAE', message: 'مضمون 100% شكرا على الروبوكس!' },
];

export const AUTO_VOUCH_MESSAGES: string[] = AUTO_VOUCH_TEMPLATES.map((t) => t.message);

export function pickRandomVouchTemplate(seedIndex?: number, countryCode?: string): VouchTemplate {
  const cleanCode = countryCode?.trim().toUpperCase();
  const pool =
    cleanCode && cleanCode !== 'GLOBAL'
      ? AUTO_VOUCH_TEMPLATES.filter((t) => t.countryCode === cleanCode)
      : AUTO_VOUCH_TEMPLATES;
  const activePool = pool.length > 0 ? pool : AUTO_VOUCH_TEMPLATES;

  if (typeof seedIndex === 'number' && Number.isFinite(seedIndex)) {
    return activePool[Math.abs(Math.floor(seedIndex)) % activePool.length];
  }
  const idx = Math.floor(Math.random() * activePool.length);
  return activePool[idx];
}

export const THANK_YOU_VOUCH_MESSAGES: string[] = [
  'THANK YOU FOR THE VOUCH!',
  'THANK YOU! LEGIT SUPPORT!',
  'THANK YOU FOR TRUSTING US!',
  'THANK YOU FOR YOUR SUPPORT!',
  'THANK YOU! LEGIT VOUCH!',
  'THANK YOU FOR JOINING!',
  'THANK YOU FOR THE SUPPORT!',
];

export function pickRandomThankYouMessage(
  excludeMessage?: string | null,
  seedIndex?: number
): string {
  const cleanExclude = excludeMessage?.trim();
  const candidates =
    cleanExclude && THANK_YOU_VOUCH_MESSAGES.length > 1
      ? THANK_YOU_VOUCH_MESSAGES.filter((msg) => msg !== cleanExclude)
      : THANK_YOU_VOUCH_MESSAGES;
  const pool = candidates.length > 0 ? candidates : THANK_YOU_VOUCH_MESSAGES;
  if (typeof seedIndex === 'number' && Number.isFinite(seedIndex)) {
    return pool[Math.abs(Math.floor(seedIndex)) % pool.length];
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickRandomVouchMessage(seedIndex?: number, countryCode?: string): string {
  return pickRandomVouchTemplate(seedIndex, countryCode).message;
}

export function createAutoVouchForWinner(
  winner: WinnerRecord,
  avatarUrl?: string | null,
  seedIndex?: number,
  countryCode?: string
): VouchRecord {
  const chosen = pickRandomVouchTemplate(seedIndex, countryCode);
  return {
    id: `vouch-${winner.id}-${Date.now()}`,
    slotId: winner.slotId,
    slotNumber: winner.slotNumber,
    slotTitle: winner.slotTitle,
    username: winner.username,
    handle: winner.handle,
    avatarUrl: avatarUrl ?? null,
    winningBid: winner.winningBid,
    message: chosen.message,
    countryCode: countryCode?.trim().toUpperCase() || chosen.countryCode,
    timestamp: winner.lockedAt,
    autoGenerated: true,
  };
}

export interface ForeignBidderCheckInput {
  username: string;
  nickname?: string | null;
  bio?: string | null;
  text: string;
  regionHint?: string | null;
  languageHint?: string | null;
  allowedCountries?: string[];
}

export interface ForeignBidderCheckResult {
  isForeign: boolean;
  countryCode: string | null;
  countryName: string | null;
  reason: string | null;
}

const LANGUAGE_TO_COUNTRY: Record<string, string> = {
  id: 'ID',
  in: 'ID',
  ms: 'MY',
  ja: 'JP',
  jp: 'JP',
  ko: 'KR',
  kr: 'KR',
  th: 'TH',
  vi: 'VN',
  vn: 'VN',
  ar: 'SA',
  ru: 'RU',
  zh: 'CN',
  es: 'ES',
  pt: 'BR',
  fr: 'FR',
  de: 'DE',
  tr: 'TR',
  hi: 'IN',
  bn: 'BD',
  ur: 'PK',
};

const ALLOWED_LANGUAGES_BY_COUNTRY: Record<string, string[]> = {
  PH: ['tl', 'fil', 'ceb', 'ilo', 'en', 'ph'],
  US: ['en', 'us'],
  GB: ['en', 'gb', 'uk'],
  AU: ['en', 'au'],
  CA: ['en', 'fr', 'ca'],
  SG: ['en', 'zh', 'ms', 'ta', 'sg'],
  ID: ['id', 'in', 'jv', 'su', 'en'],
  MY: ['ms', 'en', 'zh', 'my'],
  JP: ['ja', 'jp', 'en'],
  KR: ['ko', 'kr', 'en'],
  TH: ['th', 'en'],
  VN: ['vi', 'vn', 'en'],
  ES: ['es', 'en'],
  MX: ['es', 'en'],
  BR: ['pt', 'en'],
  FR: ['fr', 'en'],
  DE: ['de', 'en'],
  AE: ['ar', 'en'],
  SA: ['ar', 'en'],
  IN: ['hi', 'en', 'ta', 'te'],
};

const COUNTRY_MENTION_PATTERNS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:usa|u\.s\.a|united states|america|amerika|states)\b/i, code: 'US' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:indonesia|indo|jakarta|bali)\b/i, code: 'ID' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:malaysia|kuala lumpur)\b/i, code: 'MY' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:singapore|sg)\b/i, code: 'SG' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:japan|tokyo|osaka)\b/i, code: 'JP' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:korea|south korea|seoul)\b/i, code: 'KR' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:india|delhi|mumbai)\b/i, code: 'IN' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:brazil|brasil|rio)\b/i, code: 'BR' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:mexico|cdmx)\b/i, code: 'MX' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:spain|espana|españa)\b/i, code: 'ES' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:vietnam|hanoi|saigon)\b/i, code: 'VN' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:thailand|bangkok)\b/i, code: 'TH' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:russia|moscow)\b/i, code: 'RU' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:saudi|dubai|uae|arab)\b/i, code: 'AE' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:uk|london|england|britain)\b/i, code: 'GB' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:canada|toronto|vancouver)\b/i, code: 'CA' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:australia|sydney|melbourne)\b/i, code: 'AU' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:france|paris)\b/i, code: 'FR' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:germany|berlin)\b/i, code: 'DE' },
  { pattern: /\b(?:from|im from|i'm from|taga)\s+(?:turkey|istanbul)\b/i, code: 'TR' },
  { pattern: /\btaga\s+ibang\s+bansa\b/i, code: 'FOREIGN' },
];

const FOREIGN_SCRIPT_PATTERNS: Array<{ pattern: RegExp; code: string; label: string }> = [
  { pattern: /[\uAC00-\uD7AF\u1100-\u11FF]/, code: 'KR', label: 'Korean script' },
  { pattern: /[\u3040-\u309F\u30A0-\u30FF]/, code: 'JP', label: 'Japanese script' },
  { pattern: /[\u4E00-\u9FFF]/, code: 'CN', label: 'Chinese/CJK script' },
  { pattern: /[\u0E00-\u0E7F]/, code: 'TH', label: 'Thai script' },
  { pattern: /[\u0600-\u06FF]/, code: 'SA', label: 'Arabic script' },
  { pattern: /[\u0400-\u04FF]/, code: 'RU', label: 'Cyrillic script' },
  { pattern: /[\u0900-\u097F]/, code: 'IN', label: 'Devanagari script' },
  { pattern: /[\u1780-\u17FF]/, code: 'KH', label: 'Khmer script' },
  { pattern: /[\u1000-\u109F]/, code: 'MM', label: 'Myanmar script' },
  { pattern: /[ăđơưĂĐƠƯ]|[ằắẳẵặầấẩẫậềếểễệồốổỗộờớởỡợừứửữựỷỹ]/, code: 'VN', label: 'Vietnamese script' },
];

const FOREIGN_SLANG_PATTERNS: Array<{ pattern: RegExp; code: string; label: string }> = [
  { pattern: /\b(?:berapa|mau\s+beli|indo\s+hadir|wkwk+|anjir|anjay)\b/i, code: 'ID', label: 'Indonesian phrase' },
  { pattern: /\b(?:malaysia\s+hadir|berapa\s+rm|boleh\s+lah)\b/i, code: 'MY', label: 'Malaysian phrase' },
  { pattern: /\b(?:cuanto|quiero|hola\s+amigos|soy\s+de|buenas\s+noches)\b/i, code: 'ES', label: 'Spanish phrase' },
  { pattern: /\b(?:quanto\s+custa|obrigado|valeu\s+mano|rsrs+)\b/i, code: 'BR', label: 'Portuguese phrase' },
  { pattern: /\b(?:bonjour|combien|merci\s+beaucoup)\b/i, code: 'FR', label: 'French phrase' },
  { pattern: /\b(?:wieviel|danke\s+schon|hallo\s+leute)\b/i, code: 'DE', label: 'German phrase' },
  { pattern: /\b(?:selam|ne\s+kadar|merhaba)\b/i, code: 'TR', label: 'Turkish phrase' },
];

function extractFlagCountries(combined: string): string[] {
  const matches = combined.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu);
  if (!matches) return [];
  const codes: string[] = [];
  for (const flag of matches) {
    const cps = Array.from(flag).map((ch) => ch.codePointAt(0) ?? 0);
    if (cps.length === 2 && cps[0] >= 0x1f1e6 && cps[1] >= 0x1f1e6) {
      const code = String.fromCharCode(65 + (cps[0] - 0x1f1e6), 65 + (cps[1] - 0x1f1e6));
      codes.push(code);
    }
  }
  return codes;
}

export function detectForeignBidder(input: ForeignBidderCheckInput): ForeignBidderCheckResult {
  const allowed = (input.allowedCountries ?? ['PH'])
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);

  if (allowed.length === 0 || allowed.includes('*') || allowed.includes('ALL')) {
    return { isForeign: false, countryCode: null, countryName: null, reason: null };
  }

  const allowedSet = new Set(allowed);

  // 1. Explicit region metadata from TikTok
  const regionCode = input.regionHint?.trim().toUpperCase() ?? '';
  if (/^[A-Z]{2}$/.test(regionCode) && !allowedSet.has(regionCode)) {
    const name = getCountryName(regionCode);
    return {
      isForeign: true,
      countryCode: regionCode,
      countryName: name,
      reason: `Foreign TikTok region (${name})`,
    };
  }

  // 2. Explicit language metadata from TikTok
  const langCode = input.languageHint?.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (langCode) {
    const isLangAllowed = allowed.some((c) => (ALLOWED_LANGUAGES_BY_COUNTRY[c] ?? []).includes(langCode));
    const mappedCountry = LANGUAGE_TO_COUNTRY[langCode];
    if (!isLangAllowed && mappedCountry && !allowedSet.has(mappedCountry)) {
      const name = getCountryName(mappedCountry);
      return {
        isForeign: true,
        countryCode: mappedCountry,
        countryName: name,
        reason: `Foreign TikTok language (${langCode.toUpperCase()} · ${name})`,
      };
    }
  }

  const combined = [input.username, input.nickname ?? '', input.bio ?? '', input.text]
    .filter(Boolean)
    .join(' ');

  // 3. Flag emojis in username, nickname, bio, or comment
  const flagCodes = extractFlagCountries(combined);
  const foreignFlag = flagCodes.find((code) => !allowedSet.has(code));
  if (foreignFlag) {
    const name = getCountryName(foreignFlag);
    return {
      isForeign: true,
      countryCode: foreignFlag,
      countryName: name,
      reason: `Foreign country flag (${getCountryFlag(foreignFlag)} ${name})`,
    };
  }

  // 4. Non-Latin foreign scripts
  for (const spec of FOREIGN_SCRIPT_PATTERNS) {
    if (!allowedSet.has(spec.code) && spec.pattern.test(combined)) {
      const name = getCountryName(spec.code);
      return {
        isForeign: true,
        countryCode: spec.code,
        countryName: name,
        reason: `${spec.label} detected (${name})`,
      };
    }
  }

  // 5. Explicit country claims in comment/bio/nickname
  for (const spec of COUNTRY_MENTION_PATTERNS) {
    if (!allowedSet.has(spec.code) && spec.pattern.test(combined)) {
      const name = spec.code === 'FOREIGN' ? 'Foreign Country' : getCountryName(spec.code);
      return {
        isForeign: true,
        countryCode: spec.code,
        countryName: name,
        reason: `Foreign location stated (${name})`,
      };
    }
  }

  // 6. Distinct foreign-only phrases
  for (const spec of FOREIGN_SLANG_PATTERNS) {
    if (!allowedSet.has(spec.code) && spec.pattern.test(combined)) {
      const name = getCountryName(spec.code);
      return {
        isForeign: true,
        countryCode: spec.code,
        countryName: name,
        reason: `${spec.label} (${name})`,
      };
    }
  }

  return { isForeign: false, countryCode: null, countryName: null, reason: null };
}

export function stripBidderFromSlot(slot: AuctionSlot, username: string): AuctionSlot {
  if (slot.status === 'sold') return slot;
  const targetKey = normalizeBidderKey(username);
  if (!targetKey) return slot;

  const currentTop = normalizeAndSortTopBidders(
    Array.isArray(slot.topBidders) ? slot.topBidders : getTopBidders(slot, 30)
  );
  const filteredTop = currentTop.filter((entry) => normalizeBidderKey(entry.username) !== targetKey);
  const hadLeader = slot.leadingBidder ? normalizeBidderKey(slot.leadingBidder) === targetKey : false;

  if (filteredTop.length === currentTop.length && !hadLeader) {
    return slot;
  }

  const nextLeader = filteredTop[0] ?? null;
  return {
    ...slot,
    currentBid: nextLeader ? nextLeader.amount : 0,
    leadingBidder: nextLeader ? nextLeader.username : null,
    leadingAvatarUrl: nextLeader ? (nextLeader.avatarUrl ?? null) : null,
    leadingComment: nextLeader ? nextLeader.comment : null,
    topBidders: filteredTop,
  };
}

const ANTI_VOUCH_PATTERNS: RegExp[] = [
  /\b(?:di|hindi|d|hnd)\s*(?:ako\s*)?(?:nag\s*vouch|nagvouch|mag\s*vouch|magvouch)\b/i,
  /\b(?:walang|no|not|never|didn'?t|didnt|dont|don'?t)\s*(?:nag\s*)?vouch(?:ed|ing)?\b/i,
  /\bwag\s*(?:mag\s*vouch|maniwala|mag\s*gift|mag\s*bid)\b/i,
  /\b(?:di|hindi|d|not)\s+legit\b/i,
  /\b(?:fake\s*(?:vouch|robux|rbx|gift)|auto\s*vouch|bot\s*vouch|scam(?:mer)?|budol|pekeng)\b/i,
];

export function detectAntiVouchComment(rawText: string): {
  isBlocked: boolean;
  reason: string | null;
} {
  const text = rawText.trim();
  if (!text) return { isBlocked: false, reason: null };
  for (const pattern of ANTI_VOUCH_PATTERNS) {
    if (pattern.test(text)) {
      return {
        isBlocked: true,
        reason: 'Anti-vouch / negative comment filtered',
      };
    }
  }
  return { isBlocked: false, reason: null };
}

const POSITIVE_VOUCH_PATTERNS: RegExp[] = [
  /\blegit\b/i,
  /\bvouch\b/i,
  /\bnareceive\b/i,
  /\breceived\s+(?:na|robux|rbx)\b/i,
  /\bsalamat\s+(?:sa\s+)?(?:robux|rbx|boss)\b/i,
  /\bmantap\b/i,
  /\buy\s*t[íi]n\b/i,
];

export function detectRealVouchComment(rawText: string): boolean {
  const text = rawText.trim();
  if (!text) return false;
  if (detectAntiVouchComment(text).isBlocked) return false;
  return POSITIVE_VOUCH_PATTERNS.some((pattern) => pattern.test(text));
}
