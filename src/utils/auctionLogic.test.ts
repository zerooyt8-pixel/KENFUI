import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCommentToSlot,
  applyGiftToSlot,
  AUTO_VOUCH_MESSAGES,
  AUTO_VOUCH_TEMPLATES,
  buildWinnerCsv,
  computeSnipeSecondsLeft,
  createAutoVouchForWinner,
  detectAntiVouchComment,
  detectForeignBidder,
  detectRealVouchComment,
  evaluateGiftQualification,
  formatCompactCountdown,
  formatCountdown,
  getGiftTimeBonusSeconds,
  getNextQueuedSlotId,
  getTopBidders,
  isSnipePhaseActive,
  lockSlotWinner,
  parseCommentBid,
  pickRandomThankYouMessage,
  resolveCoinSnipeDelayUpdate,
  resolveEffectiveGiftValue,
  shouldTriggerSnipeDelay,
  stripBidderFromSlot,
  THANK_YOU_VOUCH_MESSAGES,
} from './auctionLogic.ts';
import { isAllowedTikTokHost, parseTikTokInput } from './tiktokParsing.ts';
import type { AuctionSlot } from '../types/auction.ts';

const baseSlot: AuctionSlot = {
  id: 'slot-1',
  slotNumber: 'SLOT 01',
  title: 'Aurora X-1 Wireless Studio Headset',
  category: 'Audio Hardware',
  startingBid: 450,
  currentBid: 620,
  minIncrement: 20,
  bidCount: 4,
  leadingBidder: 'kai_vault',
  leadingComment: 'mine 620',
  status: 'live',
  durationSeconds: 120,
};

test('formatCountdown and formatCompactCountdown format properly', () => {
  assert.equal(formatCountdown(125), '02:05');
  assert.equal(formatCountdown(9), '00:09');
  assert.equal(formatCountdown(-12), '00:00');
  assert.equal(formatCompactCountdown(90), '1:30');
  assert.equal(formatCompactCountdown(0), '0:00');
});

test('parseCommentBid accepts valid keyword and numeric bids above min increment', () => {
  const valid = parseCommentBid('mine 650', 620, 20, true);
  assert.equal(valid.isBidAttempt, true);
  assert.equal(valid.amount, 650);
  assert.equal(valid.isValidBid, true);

  const steal = parseCommentBid('@kentok steal $1,200!', 620, 20, true);
  assert.equal(steal.isValidBid, true);
  assert.equal(steal.amount, 1200);
});

test('parseCommentBid supports noMinimum mode for opening and competing bids', () => {
  const opening = parseCommentBid('50', 0, 20, false, undefined, { noMinimum: true });
  assert.equal(opening.isValidBid, true);
  assert.equal(opening.amount, 50);

  const beatByOne = parseCommentBid('51', 50, 20, true, undefined, { noMinimum: true });
  assert.equal(beatByOne.isValidBid, true);
  assert.equal(beatByOne.amount, 51);

  const tieRejected = parseCommentBid('50', 50, 20, true, undefined, { noMinimum: true });
  assert.equal(tieRejected.isValidBid, false);
});

test('snipe delay triggers only inside snipe window when timer is running', () => {
  assert.equal(shouldTriggerSnipeDelay(12, true, 15), true);
  assert.equal(shouldTriggerSnipeDelay(25, true, 15), false);
  assert.equal(shouldTriggerSnipeDelay(5, false, 15), false);
  assert.equal(computeSnipeSecondsLeft(6, 15), 15);
  assert.equal(isSnipePhaseActive(false, true, 25), false);
  assert.equal(isSnipePhaseActive(true, true, 25), true);
  assert.equal(isSnipePhaseActive(true, false, 25), false);
});

test('parseCommentBid rejects under-bids and non-bid chat', () => {
  const low = parseCommentBid('mine 630', 620, 20, true);
  assert.equal(low.isBidAttempt, true);
  assert.equal(low.isValidBid, false);
  assert.equal(low.reason, 'Minimum bid is 640');

  const chat = parseCommentBid('Does this come with the flight case?', 620, 20, true);
  assert.equal(chat.isBidAttempt, false);
  assert.equal(chat.isQuestion, true);
  assert.equal(chat.isValidBid, false);
});

test('applyCommentToSlot updates leading bidder, bid count, and top 3 unique leaderboard', () => {
  const step1 = applyCommentToSlot(
    { ...baseSlot, currentBid: 0, bidCount: 0, leadingBidder: null, leadingComment: null, topBidders: [] },
    { id: 'c-1', username: 'alice', handle: '@alice', text: '100', timestamp: '14:01:00' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );
  const step2 = applyCommentToSlot(
    step1.updatedSlot,
    { id: 'c-2', username: 'bob', handle: '@bob', text: '200', timestamp: '14:01:05' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );
  const step3 = applyCommentToSlot(
    step2.updatedSlot,
    { id: 'c-3', username: 'carol', handle: '@carol', text: '300', timestamp: '14:01:10' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );
  const step4 = applyCommentToSlot(
    step3.updatedSlot,
    { id: 'c-4', username: 'alice', handle: '@alice', text: '450', timestamp: '14:01:15' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );

  assert.equal(step4.updatedSlot.currentBid, 450);
  assert.equal(step4.updatedSlot.bidCount, 4);
  assert.equal(step4.updatedSlot.leadingBidder, 'alice');
  assert.equal(step4.updatedSlot.topBidders?.length, 3);
  assert.deepEqual(
    step4.updatedSlot.topBidders?.map((b) => [b.username, b.amount]),
    [
      ['alice', 450],
      ['carol', 300],
      ['bob', 200],
    ]
  );
});

test('lockSlotWinner creates WinnerRecord and prevents double locking', () => {
  const first = lockSlotWinner(baseSlot, '14:05:00');
  assert.equal(first.updatedSlot.status, 'sold');
  assert.equal(first.updatedSlot.winnerComment, null);
  assert.ok(first.winner);
  assert.equal(first.winner?.username, 'kai_vault');
  assert.equal(first.winner?.winningBid, 620);

  const second = lockSlotWinner(first.updatedSlot, '14:06:00');
  assert.equal(second.winner, null);
});

test('getNextQueuedSlotId finds next queued slot cleanly', () => {
  const slots: AuctionSlot[] = [
    baseSlot,
    { ...baseSlot, id: 'slot-2', slotNumber: 'SLOT 02', status: 'sold' },
    { ...baseSlot, id: 'slot-3', slotNumber: 'SLOT 03', status: 'queued' },
  ];
  assert.equal(getNextQueuedSlotId(slots, 'slot-1'), 'slot-3');
});

test('buildWinnerCsv escapes fields and includes headers', () => {
  const csv = buildWinnerCsv([
    {
      id: 'w1',
      slotId: 'slot-1',
      slotNumber: 'SLOT 01',
      slotTitle: 'Headset "Pro"',
      username: 'kai_vault',
      handle: '@kai_vault',
      winningBid: 620,
      winningComment: 'mine 620',
      claimCode: 'KT-01-4321',
      claimStatus: 'Pending Claim',
      lockedAt: '14:05:00',
    },
  ]);
  assert.match(csv, /^"Claim Code","Slot"/);
  assert.match(csv, /"Headset ""Pro"""/);
  assert.match(csv, /"'@kai_vault"/);

  const formulaCsv = buildWinnerCsv([
    {
      id: 'w2',
      slotId: 'slot-2',
      slotNumber: 'SLOT 02',
      slotTitle: '=CMD("calc")',
      username: '+attacker',
      handle: '-1+1',
      winningBid: 100,
      winningComment: '=HYPERLINK("https://example.com")',
      claimCode: 'KT-02-9999',
      claimStatus: 'Pending Claim',
      lockedAt: '14:06:00',
    },
  ]);
  assert.match(formulaCsv, /"'=CMD\(""calc""\)"/);
  assert.match(formulaCsv, /"'\+attacker"/);
  assert.match(formulaCsv, /"'-1\+1"/);
});

test('getGiftTimeBonusSeconds applies exact tiers for 10+, 30+, 100+, and 500+ coins', () => {
  assert.equal(getGiftTimeBonusSeconds(1), 0);
  assert.equal(getGiftTimeBonusSeconds(9), 0);
  assert.equal(getGiftTimeBonusSeconds(10), 5);
  assert.equal(getGiftTimeBonusSeconds(29), 5);
  assert.equal(getGiftTimeBonusSeconds(30), 10);
  assert.equal(getGiftTimeBonusSeconds(99), 10);
  assert.equal(getGiftTimeBonusSeconds(100), 15);
  assert.equal(getGiftTimeBonusSeconds(499), 15);
  assert.equal(getGiftTimeBonusSeconds(500), 30);
  assert.equal(getGiftTimeBonusSeconds(9999), 30);
});

test('resolveCoinSnipeDelayUpdate never interrupts main Live Bid timer and applies all 4 coin tiers in Snipe phase without accumulating seconds', () => {
  // During Phase 1 (main Live Bid running, snipeActive: false):
  // Gifts MUST NEVER immediately trigger Snipe Delay or alter secondsLeft — even if secondsLeft <= tierDelaySeconds!
  const mainRoundBidPlenty = resolveCoinSnipeDelayUpdate({
    giftValue: 30,
    secondsLeft: 60,
    timerRunning: true,
    snipeActive: false,
  });
  assert.equal(mainRoundBidPlenty.tierDelaySeconds, 10);
  assert.equal(mainRoundBidPlenty.appliedDelaySeconds, 0);
  assert.equal(mainRoundBidPlenty.nextSecondsLeft, 60);
  assert.equal(mainRoundBidPlenty.nextSnipeActive, false);
  assert.equal(mainRoundBidPlenty.nextActiveSnipeDelaySeconds, 10);
  assert.equal(mainRoundBidPlenty.snipeTriggered, false);

  const mainRoundLowSeconds500 = resolveCoinSnipeDelayUpdate({
    giftValue: 500,
    secondsLeft: 20,
    timerRunning: true,
    snipeActive: false,
  });
  assert.equal(mainRoundLowSeconds500.nextSecondsLeft, 20);
  assert.equal(mainRoundLowSeconds500.nextSnipeActive, false);
  assert.equal(mainRoundLowSeconds500.nextActiveSnipeDelaySeconds, 30);
  assert.equal(mainRoundLowSeconds500.snipeTriggered, false);

  const mainRoundLowSeconds10 = resolveCoinSnipeDelayUpdate({
    giftValue: 10,
    secondsLeft: 4,
    timerRunning: true,
    snipeActive: false,
  });
  assert.equal(mainRoundLowSeconds10.nextSecondsLeft, 4);
  assert.equal(mainRoundLowSeconds10.nextSnipeActive, false);
  assert.equal(mainRoundLowSeconds10.nextActiveSnipeDelaySeconds, 5);
  assert.equal(mainRoundLowSeconds10.snipeTriggered, false);

  // snipe_only mode leaves pending activeSnipeDelaySeconds untouched during Phase 1
  const snipeOnlyPhase1 = resolveCoinSnipeDelayUpdate({
    giftValue: 100,
    secondsLeft: 8,
    timerRunning: true,
    snipeActive: false,
    extendMode: 'snipe_only',
    currentActiveSnipeDelaySeconds: 15,
  });
  assert.equal(snipeOnlyPhase1.nextSecondsLeft, 8);
  assert.equal(snipeOnlyPhase1.nextSnipeActive, false);
  assert.equal(snipeOnlyPhase1.nextActiveSnipeDelaySeconds, 15);
  assert.equal(snipeOnlyPhase1.snipeTriggered, false);

  // During Phase 2 (snipeActive: true), all 4 coin tiers reset/recalculate exact fixed Snipe Delay without accumulating
  const tier10 = resolveCoinSnipeDelayUpdate({
    giftValue: 10,
    secondsLeft: 4,
    timerRunning: true,
    snipeActive: true,
  });
  assert.equal(tier10.nextSecondsLeft, 5);
  assert.equal(tier10.nextSnipeActive, true);
  assert.equal(tier10.nextActiveSnipeDelaySeconds, 5);

  const tier30 = resolveCoinSnipeDelayUpdate({
    giftValue: 30,
    secondsLeft: 4,
    timerRunning: true,
    snipeActive: true,
  });
  assert.equal(tier30.nextSecondsLeft, 10);
  assert.equal(tier30.nextSnipeActive, true);
  assert.equal(tier30.nextActiveSnipeDelaySeconds, 10);

  const tier100 = resolveCoinSnipeDelayUpdate({
    giftValue: 100,
    secondsLeft: 7,
    timerRunning: true,
    snipeActive: true,
  });
  assert.equal(tier100.nextSecondsLeft, 15);
  assert.equal(tier100.nextSnipeActive, true);
  assert.equal(tier100.nextActiveSnipeDelaySeconds, 15);

  const tier500 = resolveCoinSnipeDelayUpdate({
    giftValue: 500,
    secondsLeft: 12,
    timerRunning: true,
    snipeActive: true,
  });
  assert.equal(tier500.nextSecondsLeft, 30);
  assert.equal(tier500.nextSnipeActive, true);
  assert.equal(tier500.nextActiveSnipeDelaySeconds, 30);

  // Consecutive smaller bid during an active 30s snipe resets/recalculates to 5s (never adds or keeps 25s)
  const recalculatedDown = resolveCoinSnipeDelayUpdate({
    giftValue: 15,
    secondsLeft: 25,
    timerRunning: true,
    snipeActive: true,
  });
  assert.equal(recalculatedDown.nextSecondsLeft, 5);
  assert.equal(recalculatedDown.nextActiveSnipeDelaySeconds, 5);

  // Below 10 coins does not reset/extend timer or clear existing delay
  const belowTier = resolveCoinSnipeDelayUpdate({
    giftValue: 5,
    secondsLeft: 8,
    timerRunning: true,
    snipeActive: true,
    currentActiveSnipeDelaySeconds: 15,
  });
  assert.equal(belowTier.appliedDelaySeconds, 0);
  assert.equal(belowTier.nextSecondsLeft, 8);
  assert.equal(belowTier.nextActiveSnipeDelaySeconds, 15);
});

test('applyGiftToSlot detects Top 1 and Top 2 tie and computes gift bonus seconds', () => {
  const emptySlot: AuctionSlot = {
    ...baseSlot,
    currentBid: 0,
    bidCount: 0,
    leadingBidder: null,
    leadingComment: null,
    topBidders: [],
  };

  const g1 = applyGiftToSlot(emptySlot, {
    id: 'g-1',
    username: 'ken',
    handle: '@ken',
    giftName: 'Sunglasses',
    giftValue: 200,
    timestamp: '14:10:00',
  });
  assert.equal(g1.isTie, false);
  assert.equal(g1.timeBonusSeconds, 15);

  const g2 = applyGiftToSlot(g1.updatedSlot, {
    id: 'g-2',
    username: 'rey',
    handle: '@rey',
    giftName: 'Sunglasses',
    giftValue: 200,
    timestamp: '14:10:05',
  });
  assert.equal(g2.isTie, true);
  assert.equal(g2.tieAmount, 200);
  assert.deepEqual(g2.tieBidders.sort(), ['ken', 'rey']);

  const g3 = applyGiftToSlot(g2.updatedSlot, {
    id: 'g-3',
    username: 'rey',
    handle: '@rey',
    giftName: 'Galaxy',
    giftValue: 1000,
    timestamp: '14:10:08',
  });
  assert.equal(g3.isTie, false);
  assert.equal(g3.timeBonusSeconds, 30);
  assert.equal(g3.updatedSlot.currentBid, 1200);
});

test('createAutoVouchForWinner generates multi-country Robux vouches without seller/shop wording', () => {
  for (const msg of AUTO_VOUCH_MESSAGES) {
    assert.equal(/\bseller\b/i.test(msg), false);
    assert.equal(/\bshop\b/i.test(msg), false);
  }
  const countries = new Set(AUTO_VOUCH_TEMPLATES.map((t) => t.countryCode));
  assert.ok(countries.size >= 8);

  const locked = lockSlotWinner(baseSlot, '14:20:00');
  assert.ok(locked.winner);
  const vouch = createAutoVouchForWinner(locked.winner!);
  assert.equal(vouch.username, 'kai_vault');
  assert.equal(vouch.handle, '@kai_vault');
  assert.equal(vouch.winningBid, 620);
  assert.equal(vouch.autoGenerated, true);
  assert.ok(vouch.countryCode);
  assert.ok(AUTO_VOUCH_MESSAGES.includes(vouch.message));
});

test('detectForeignBidder catches foreign bidders while allowing PH/English bids', () => {
  assert.equal(
    detectForeignBidder({ username: 'juan_ph', text: 'mine 500 legit boss 🇵🇭', allowedCountries: ['PH'] }).isForeign,
    false
  );
  assert.equal(
    detectForeignBidder({ username: 'ken_rbx', text: '500', languageHint: 'tl', allowedCountries: ['PH'] }).isForeign,
    false
  );

  const flagBlock = detectForeignBidder({ username: 'jake_us', text: '500 🇺🇸', allowedCountries: ['PH'] });
  assert.equal(flagBlock.isForeign, true);
  assert.equal(flagBlock.countryCode, 'US');

  const scriptBlock = detectForeignBidder({ username: 'user_jp', text: '500 ありがとう', allowedCountries: ['PH'] });
  assert.equal(scriptBlock.isForeign, true);
  assert.equal(scriptBlock.countryCode, 'JP');

  const claimBlock = detectForeignBidder({ username: 'budi_id', text: 'from indonesia 500', allowedCountries: ['PH'] });
  assert.equal(claimBlock.isForeign, true);
  assert.equal(claimBlock.countryCode, 'ID');
});

test('stripBidderFromSlot removes blocked leader and promotes runner-up', () => {
  const s1 = applyCommentToSlot(
    { ...baseSlot, currentBid: 0, bidCount: 0, leadingBidder: null, leadingComment: null, topBidders: [] },
    { id: 'c1', username: 'local_ph', handle: '@local_ph', text: '300', timestamp: '14:00:00' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );
  const s2 = applyCommentToSlot(
    s1.updatedSlot,
    { id: 'c2', username: 'foreign_us', handle: '@foreign_us', text: '500', timestamp: '14:00:05' },
    { bidKeywords: ['mine'], noMinimum: true, allowNumericOnlyBids: true }
  );
  const stripped = stripBidderFromSlot(s2.updatedSlot, 'foreign_us');
  assert.equal(stripped.leadingBidder, 'local_ph');
  assert.equal(stripped.currentBid, 300);
});

test('detectAntiVouchComment filters negative/anti-vouch comments while allowing legitimate bids and vouches', () => {
  assert.equal(detectAntiVouchComment('di ako nag vouch').isBlocked, true);
  assert.equal(detectAntiVouchComment('di nag vouch yan').isBlocked, true);
  assert.equal(detectAntiVouchComment('hindi ako nagvouch').isBlocked, true);
  assert.equal(detectAntiVouchComment('walang vouch dito').isBlocked, true);
  assert.equal(detectAntiVouchComment('scam yan wag maniwala').isBlocked, true);
  assert.equal(detectAntiVouchComment('fake vouch / budol').isBlocked, true);
  assert.equal(detectAntiVouchComment('not legit').isBlocked, true);

  assert.equal(detectAntiVouchComment('Legit boss!').isBlocked, false);
  assert.equal(detectAntiVouchComment('mine 500').isBlocked, false);
  assert.equal(detectAntiVouchComment('500').isBlocked, false);
  assert.equal(detectAntiVouchComment('vouch legit robux salamat!').isBlocked, false);
});

test('detectRealVouchComment recognizes genuine positive vouches and ignores anti-vouch or normal bids', () => {
  assert.equal(detectRealVouchComment('Legit boss!'), true);
  assert.equal(detectRealVouchComment('100% legit robux salamat!'), true);
  assert.equal(detectRealVouchComment('vouch legit'), true);
  assert.equal(detectRealVouchComment('nareceive na robux ty'), true);

  assert.equal(detectRealVouchComment('di ako nag vouch'), false);
  assert.equal(detectRealVouchComment('not legit'), false);
  assert.equal(detectRealVouchComment('mine 500'), false);
});

test('parseTikTokInput accepts handles, profile URLs, LIVE URLs, room IDs, and rejects non-TikTok URLs', () => {
  const plain = parseTikTokInput('kenshop099');
  assert.equal(plain.valid, true);
  assert.equal(plain.username, 'kenshop099');

  const atHandle = parseTikTokInput('@KenShop.099');
  assert.equal(atHandle.valid, true);
  assert.equal(atHandle.username, 'kenshop.099');

  const liveUrl = parseTikTokInput('https://www.tiktok.com/@kenshop099/live?room_id=7441122334455667788');
  assert.equal(liveUrl.valid, true);
  assert.equal(liveUrl.inputType, 'live_url');
  assert.equal(liveUrl.username, 'kenshop099');
  assert.equal(liveUrl.roomId, '7441122334455667788');

  const profileUrl = parseTikTokInput('https://www.tiktok.com/@creator_ph');
  assert.equal(profileUrl.valid, true);
  assert.equal(profileUrl.inputType, 'profile_url');
  assert.equal(profileUrl.username, 'creator_ph');

  const roomOnly = parseTikTokInput('7441122334455667788');
  assert.equal(roomOnly.valid, true);
  assert.equal(roomOnly.inputType, 'room_id');
  assert.equal(roomOnly.roomId, '7441122334455667788');

  const evilUrl = parseTikTokInput('https://evil.example.com/@kenshop099/live');
  assert.equal(evilUrl.valid, false);

  assert.equal(isAllowedTikTokHost('www.tiktok.com'), true);
  assert.equal(isAllowedTikTokHost('vm.tiktok.com'), true);
  assert.equal(isAllowedTikTokHost('tiktok.com.evil.org'), false);
});

test('getTopBidders normalizes @handles, deduplicates case-insensitively, and returns top 3 sorted descending', () => {
  const top = getTopBidders({
    ...baseSlot,
    topBidders: [
      { username: '@Alice', handle: '@Alice', amount: 150, comment: '150', timestamp: '10:00:01' },
      { username: 'alice', handle: '@alice', amount: 420, comment: '420', timestamp: '10:00:05' },
      { username: 'bob', handle: '@bob', amount: 310, comment: '310', timestamp: '10:00:02' },
      { username: 'carol', handle: '@carol', amount: 500, comment: '500', timestamp: '10:00:03' },
      { username: 'dave', handle: '@dave', amount: 90, comment: '90', timestamp: '10:00:04' },
    ],
  });
  assert.deepEqual(
    top.map((b) => [b.username, b.amount]),
    [
      ['carol', 500],
      ['alice', 420],
      ['bob', 310],
    ]
  );
});

test('resolveEffectiveGiftValue never fabricates unknown gift values and supports explicit overrides', () => {
  assert.equal(resolveEffectiveGiftValue('MysteryGift', null, 3, {}), null);
  assert.equal(resolveEffectiveGiftValue('Rose', 1, 5, {}), 5);
  assert.equal(
    resolveEffectiveGiftValue('Rose', null, 4, { giftValueOverrides: { rose: 2 } }),
    8
  );
});

test('evaluateGiftQualification enforces enabled flag, allowlist mode, non-null value, and minimum value', () => {
  assert.equal(
    evaluateGiftQualification('Rose', 5, { giftsQualifyForBids: false }).qualifies,
    false
  );
  assert.equal(
    evaluateGiftQualification('Rose', null, { giftsQualifyForBids: true }).qualifies,
    false
  );
  assert.equal(
    evaluateGiftQualification('Rose', 10, {
      giftsQualifyForBids: true,
      minGiftValue: 30,
      giftFilterMode: 'all',
    }).qualifies,
    false
  );
  assert.equal(
    evaluateGiftQualification('Rose', 30, {
      giftsQualifyForBids: true,
      minGiftValue: 30,
      giftFilterMode: 'allowlist',
      qualifyingGifts: ['Galaxy', 'Sunglasses'],
    }).qualifies,
    false
  );
  assert.equal(
    evaluateGiftQualification('Galaxy', 1000, {
      giftsQualifyForBids: true,
      minGiftValue: 30,
      giftFilterMode: 'allowlist',
      qualifyingGifts: ['Galaxy', 'Sunglasses'],
    }).qualifies,
    true
  );
});

test('getGiftTimeBonusSeconds respects configurable custom tiers (e.g. 30->15, 100->30, 500->45)', () => {
  const tiers = [
    { minValue: 500, addSeconds: 45 },
    { minValue: 100, addSeconds: 30 },
    { minValue: 30, addSeconds: 15 },
  ];
  assert.equal(getGiftTimeBonusSeconds(10, tiers), 0);
  assert.equal(getGiftTimeBonusSeconds(30, tiers), 15);
  assert.equal(getGiftTimeBonusSeconds(120, tiers), 30);
  assert.equal(getGiftTimeBonusSeconds(500, tiers), 45);
});

test('parseTikTokInput supports international /t/ short links and /live/<roomId> URLs', () => {
  const shortT = parseTikTokInput('https://www.tiktok.com/t/ZT8abc123/');
  assert.equal(shortT.valid, true);
  assert.equal(shortT.inputType, 'short_url');
  assert.equal(shortT.shortUrl, 'https://www.tiktok.com/t/ZT8abc123/');

  const directLiveRoomPath = parseTikTokInput('https://www.tiktok.com/live/7441122334455667788');
  assert.equal(directLiveRoomPath.valid, true);
  assert.equal(directLiveRoomPath.inputType, 'live_url');
  assert.equal(directLiveRoomPath.roomId, '7441122334455667788');
});

test('lockSlotWinner preserves Unicode handles cleanly without collapsing to bare @', () => {
  const jpSlot: AuctionSlot = {
    ...baseSlot,
    leadingBidder: 'はたや',
    leadingComment: 'mine 900',
    currentBid: 900,
  };
  const locked = lockSlotWinner(jpSlot, '14:30:00');
  assert.ok(locked.winner);
  assert.equal(locked.winner?.handle, '@はたや');
  assert.equal(locked.winner?.username, 'はたや');
});

test('detectForeignBidder permits worldwide bidders when allowedCountries includes ALL', () => {
  assert.equal(
    detectForeignBidder({
      username: 'はたや',
      text: '500 🇯🇵',
      regionHint: 'JP',
      languageHint: 'ja',
      allowedCountries: ['ALL'],
    }).isForeign,
    false
  );
});

test('pickRandomThankYouMessage selects from THANK_YOU_VOUCH_MESSAGES and changes when excluding current message', () => {
  assert.ok(THANK_YOU_VOUCH_MESSAGES.length >= 7);
  const first = pickRandomThankYouMessage(null, 0);
  assert.ok(THANK_YOU_VOUCH_MESSAGES.includes(first));
  for (let i = 0; i < 10; i += 1) {
    const next = pickRandomThankYouMessage(first, i);
    assert.ok(THANK_YOU_VOUCH_MESSAGES.includes(next));
    assert.notEqual(next, first);
  }
});

