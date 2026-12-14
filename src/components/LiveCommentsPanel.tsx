import { useState, type FormEvent } from 'react';
import {
  Ban,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  MessageSquareText,
  Radio,
  Send,
  ShieldBan,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type {
  AccessRole,
  AccessStatus,
  CommentFilter,
  GiftExtensionTier,
  LiveComment,
  TikTokConnectionStatus,
} from '../types/auction';
import { formatCurrency, getCountryFlag, getGiftTimeBonusSeconds } from '../utils/auctionLogic';

interface LiveCommentsPanelProps {
  comments: LiveComment[];
  filter: CommentFilter;
  currencySymbol: string;
  isSlotSold: boolean;
  leadingBidder: string | null;
  currentBid: number;
  tiktok: TikTokConnectionStatus;
  extensionTiers?: GiftExtensionTier[];
  wsConnected: boolean;
  isOwnerMode: boolean;
  accessRole: AccessRole;
  activeKeyInfo: AccessStatus['keyInfo'];
  blockedCount: number;
  onUnlockAccess: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  onLockOwnerMode: () => void;
  onChangeFilter: (filter: CommentFilter) => void;
  onOpenConnectTikTok: () => void;
  onOpenBlockedUsers: () => void;
  onBlockUser: (username: string) => void;
  onSubmitComment: (username: string, text: string) => void;
  onSendExampleGift: (username: string, giftName: string, giftValue: number) => void;
  onLockWinner: () => void;
  onClearDemoComments?: () => void;
  expanded?: boolean;
}

export function LiveCommentsPanel({
  comments,
  filter,
  currencySymbol,
  isSlotSold,
  leadingBidder,
  currentBid,
  tiktok,
  extensionTiers,
  wsConnected,
  isOwnerMode,
  accessRole,
  activeKeyInfo,
  blockedCount,
  onUnlockAccess,
  onLockOwnerMode,
  onChangeFilter,
  onOpenConnectTikTok,
  onOpenBlockedUsers,
  onBlockUser,
  onSubmitComment,
  onSendExampleGift,
  onLockWinner,
  onClearDemoComments,
  expanded = false,
}: LiveCommentsPanelProps) {
  const [username, setUsername] = useState('guest_bidder');
  const [commentText, setCommentText] = useState('');
  const [showUnlockPrompt, setShowUnlockPrompt] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const filtered = comments.filter((c) => {
    if (filter === 'bids') return c.isValidBid;
    if (filter === 'questions') return c.isQuestion;
    return true;
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanText = commentText.trim();
    const cleanUser = username.trim() || 'guest_bidder';
    if (!cleanText) return;
    onSubmitComment(cleanUser, cleanText);
    setCommentText('');
  };

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setVerifying(true);
    setPasscodeError(null);
    try {
      const result = await onUnlockAccess(passcodeInput);
      if (result.ok) {
        setShowUnlockPrompt(false);
        setPasscodeInput('');
        setPasscodeError(null);
      } else {
        setPasscodeError(result.error ?? 'Invalid code');
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleRunTieExample = () => {
    if (isSlotSold) return;
    if (leadingBidder && currentBid > 0) {
      const tieUser = leadingBidder.toLowerCase() === 'gifter_tie' ? 'gifter_two' : 'gifter_tie';
      onSendExampleGift(tieUser, 'Sunglasses', currentBid);
    } else {
      onSendExampleGift('gifter_one', 'Sunglasses', 200);
      window.setTimeout(() => {
        onSendExampleGift('gifter_two', 'Sunglasses', 200);
      }, 120);
    }
  };

  return (
    <section
      aria-label="Live Comments"
      className="kentok-panel rounded-2xl p-5 flex flex-col gap-4 h-full"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7C3AED]/25 border border-[#A855F7]/45 text-[#D8B4FE]">
            <MessageSquareText className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Live Comment Feed</h2>
            <p className="text-xs text-[#C084FC]">
              {tiktok.status === 'connected'
                ? `Streaming live from @${tiktok.username}`
                : tiktok.status === 'resolving'
                  ? `Resolving LIVE room for @${tiktok.username}...`
                  : tiktok.status === 'connecting'
                    ? `Connecting to @${tiktok.username}...`
                    : tiktok.status === 'reconnecting'
                      ? `Reconnecting to @${tiktok.username}...`
                      : tiktok.status === 'offline'
                        ? `@${tiktok.username} is currently offline`
                        : tiktok.status === 'error'
                          ? 'TikTok LIVE connection failed — inspect status'
                          : 'Listening for TikTok Live & global web events'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
              wsConnected ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{wsConnected ? 'Synced' : 'Syncing'}</span>
          </span>

          <button
            type="button"
            onClick={() => {
              if (isOwnerMode) {
                onLockOwnerMode();
              } else {
                setShowUnlockPrompt((prev) => !prev);
                setPasscodeError(null);
              }
            }}
            title={isOwnerMode ? 'Lock Owner Controls' : 'Enter Access Key or Owner Code'}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              isOwnerMode
                ? 'border-amber-400/50 bg-amber-950/35 text-amber-200 hover:bg-amber-950/55'
                : accessRole === 'key'
                  ? 'border-emerald-400/50 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/55'
                  : 'border-[#A855F7]/30 bg-[#0D0B18] text-[#C4B5FD]/80 hover:text-white'
            }`}
          >
            {isOwnerMode ? (
              <EyeOff className="h-3 w-3" />
            ) : accessRole === 'key' ? (
              <KeyRound className="h-3 w-3" />
            ) : (
              <Lock className="h-3 w-3" />
            )}
            <span>
              {isOwnerMode
                ? 'Owner'
                : accessRole === 'key' && activeKeyInfo
                  ? typeof activeKeyInfo.trialLimit === 'number' && activeKeyInfo.trialLimit > 0
                    ? `Key · ${activeKeyInfo.duration.toUpperCase()} · ${activeKeyInfo.trialUsed ?? 0}/${activeKeyInfo.trialLimit}`
                    : `Key · ${activeKeyInfo.duration.toUpperCase()}`
                  : 'Host Key'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenBlockedUsers}
            data-testid="open-blocked-users-btn"
            title="Auto-blocked foreign TikTok bidders"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              blockedCount > 0
                ? 'border-red-400/50 bg-red-950/40 text-red-200 hover:bg-red-900/55'
                : 'border-[#A855F7]/30 bg-[#0D0B18] text-[#C4B5FD]/80 hover:text-white'
            }`}
          >
            <ShieldBan className="h-3.5 w-3.5" />
            <span>Blocked</span>
            {blockedCount > 0 && (
              <span className="font-mono-tabular rounded bg-red-500/80 px-1.5 py-0.2 text-[10px] font-black text-white">
                {blockedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenConnectTikTok}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              tiktok.status === 'connected'
                ? 'border-emerald-400/50 bg-emerald-950/40 text-emerald-200'
                : tiktok.status === 'offline' || tiktok.status === 'error'
                  ? 'border-orange-400/50 bg-orange-950/40 text-orange-200'
                  : 'border-[#C084FC]/45 bg-[#171130] text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>
              {tiktok.status === 'connected'
                ? `@${tiktok.username}`
                : tiktok.status === 'resolving'
                  ? 'Resolving...'
                  : tiktok.status === 'connecting'
                    ? 'Connecting...'
                    : tiktok.status === 'reconnecting'
                      ? 'Reconnecting...'
                      : 'Connect TikTok'}
            </span>
          </button>
        </div>
      </div>

      {!isOwnerMode && showUnlockPrompt && (
        <form
          onSubmit={handleUnlockSubmit}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#A855F7]/35 bg-[#090913] px-3 py-2.5"
        >
          <Unlock className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
          <input
            type="password"
            value={passcodeInput}
            onChange={(e) => {
              setPasscodeInput(e.target.value);
              setPasscodeError(null);
            }}
            placeholder="Enter 1d/3d/7d/15d/30d/lifetime key or owner code"
            className="min-w-0 flex-1 rounded-lg border border-[#A855F7]/35 bg-[#05050A] px-2.5 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none"
          />
          <button
            type="submit"
            disabled={verifying}
            className="kentok-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {verifying ? 'Checking...' : 'Unlock'}
          </button>
          {accessRole === 'key' && (
            <button
              type="button"
              onClick={() => {
                onLockOwnerMode();
                setShowUnlockPrompt(false);
              }}
              className="rounded-lg border border-red-400/35 bg-red-950/35 px-2.5 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-900/50 cursor-pointer"
            >
              Remove Key
            </button>
          )}
          {passcodeError && <span className="w-full text-[11px] text-red-300">{passcodeError}</span>}
        </form>
      )}

      <div className="flex items-center gap-1 rounded-xl bg-[#07070D] p-1 border border-[#A855F7]/25 w-fit">
        {(
          [
            { id: 'all', label: 'All Feed' },
            { id: 'bids', label: 'Valid Bids' },
            { id: 'questions', label: 'Questions' },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#7C3AED] text-white shadow-[0_0_14px_rgba(147,51,234,0.45)]'
                  : 'text-[#C4B5FD]/80 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        data-testid="comments-feed"
        className={`flex flex-col gap-2.5 overflow-y-auto kentok-scrollbar pr-1 ${
          expanded ? 'max-h-[440px]' : 'max-h-[260px]'
        }`}
      >
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-10 px-4 text-center text-xs text-[#C4B5FD]/75">
            Waiting for gifter or comment... Connect your TikTok Live to stream live events.
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl px-3.5 py-2.5 border transition-colors ${
                item.isBlocked
                  ? 'bg-red-950/30 border-red-500/45'
                  : item.isWinningBid
                    ? 'bg-gradient-to-r from-[#23144A]/85 via-[#161030]/85 to-[#0D0B1A] border-[#C084FC]/65 shadow-[0_0_16px_rgba(168,85,247,0.22)]'
                    : item.isValidBid
                      ? 'bg-[#120F24] border-[#A855F7]/40'
                      : 'bg-[#090912] border-[#A855F7]/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {item.avatarUrl && (
                    <img
                      src={item.avatarUrl}
                      alt={item.handle}
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded-full object-cover shrink-0"
                    />
                  )}
                  <span className="text-xs font-semibold text-white truncate">{item.handle}</span>
                  <span aria-hidden="true" className="text-[#A855F7]/50 text-[11px]">·</span>
                  <span className="text-[11px] text-[#C084FC]/85 shrink-0">
                    {item.source === 'tiktok' ? 'TikTok' : 'Owner'}
                  </span>
                  <span aria-hidden="true" className="text-[#A855F7]/50 text-[11px]">·</span>
                  <span className="font-mono-tabular text-[11px] text-[#A855F7]/80 shrink-0">
                    {item.timestamp}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.isBlocked ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-500/25 border border-red-400/40 px-1.5 py-0.5 text-[10px] font-bold text-red-200 shrink-0">
                      <span>{getCountryFlag(item.detectedCountry)}</span>
                      <span>{item.rejectionReason ?? 'Blocked'}</span>
                    </span>
                  ) : item.isWinningBid ? (
                    <span className="font-mono-tabular text-[11px] font-bold text-[#E9D5FF] shrink-0">
                      Top #1 · {formatCurrency(item.parsedBidAmount ?? 0, currencySymbol)}
                      {item.timeBonusSeconds && item.timeBonusSeconds > 0 ? ` · ${item.timeBonusSeconds}s Snipe` : ''}
                    </span>
                  ) : item.isValidBid ? (
                    <span className="font-mono-tabular text-[11px] font-semibold text-[#C084FC] shrink-0">
                      Bid · {formatCurrency(item.parsedBidAmount ?? 0, currencySymbol)}
                      {item.timeBonusSeconds && item.timeBonusSeconds > 0 ? ` · ${item.timeBonusSeconds}s Snipe` : ''}
                    </span>
                  ) : item.isGift ? (
                    <span className="text-[11px] font-medium text-amber-300/90 shrink-0">
                      {item.rejectionReason ?? 'Gift event'}
                    </span>
                  ) : item.isBidAttempt ? (
                    <span className="text-[11px] font-medium text-[#F472B6] shrink-0">
                      {item.rejectionReason ?? 'Invalid bid'}
                    </span>
                  ) : item.isQuestion ? (
                    <span className="text-[11px] font-medium text-[#D8B4FE] shrink-0">Question</span>
                  ) : null}

                  {!item.isBlocked && (
                    <button
                      type="button"
                      onClick={() => onBlockUser(item.username)}
                      title={`Block @${item.username}`}
                      aria-label={`Block @${item.username}`}
                      className="rounded-md p-1 text-[#C4B5FD]/55 hover:bg-red-950/60 hover:text-red-300 transition-colors cursor-pointer"
                    >
                      <Ban className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-sm text-[#F5F3FF] break-words">{item.text}</p>
            </div>
          ))
        )}
      </div>

      {/* Owner-Only Example Triggers & Private Comment Box (Dashboard Only) */}
      {isOwnerMode && (
        <div
          data-testid="owner-demo-panel"
          className="mt-auto flex flex-col gap-3 pt-3 border-t border-[#A855F7]/25"
        >
          <div className="rounded-xl border border-amber-400/35 bg-[#120E1D] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Owner Examples (Dashboard Only)</span>
              </span>
              <div className="flex items-center gap-2">
                {leadingBidder && (
                  <button
                    type="button"
                    onClick={() => setUsername(leadingBidder)}
                    className="text-[11px] font-semibold text-[#C084FC] hover:text-white cursor-pointer"
                  >
                    Use Top 1 (@{leadingBidder})
                  </button>
                )}
                {onClearDemoComments && (
                  <button
                    type="button"
                    onClick={onClearDemoComments}
                    data-testid="clear-demo-btn"
                    className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:bg-red-950/50 hover:border-red-400/40 hover:text-red-200 cursor-pointer"
                  >
                    Clear Test
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isSlotSold}
                onClick={() => onSendExampleGift('demo_ken', 'Rosa', 30)}
                className="rounded-lg border border-amber-400/35 bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-800/45 disabled:opacity-40 cursor-pointer"
              >
                {`Ex 1: Gift 30c (${getGiftTimeBonusSeconds(30, extensionTiers)}s Snipe)`}
              </button>
              <button
                type="button"
                disabled={isSlotSold}
                onClick={handleRunTieExample}
                className="rounded-lg border border-red-400/35 bg-red-950/35 px-2.5 py-1.5 text-[11px] font-semibold text-red-100 hover:bg-red-800/45 disabled:opacity-40 cursor-pointer"
              >
                Ex 2: Tie 200c (0:00 → 15s)
              </button>
              <button
                type="button"
                disabled={isSlotSold}
                onClick={() => onSendExampleGift('whale_vip', 'Galaxy', 500)}
                className="rounded-lg border border-purple-400/35 bg-purple-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-purple-100 hover:bg-purple-800/50 disabled:opacity-40 cursor-pointer"
              >
                {`Ex 3: Gift 500c (${getGiftTimeBonusSeconds(500, extensionTiers)}s Snipe)`}
              </button>
              <button
                type="button"
                disabled={isSlotSold || !leadingBidder}
                onClick={onLockWinner}
                className="rounded-lg border border-emerald-400/40 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-800/50 disabled:opacity-40 cursor-pointer"
              >
                Ex 4: Lock Winner (Wait Comment)
              </button>
              <button
                type="button"
                onClick={() => onSubmitComment(`foreign_${Date.now().toString().slice(-3)}`, 'from usa 500 🇺🇸')}
                className="rounded-lg border border-red-400/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-red-100 hover:bg-red-800/50 cursor-pointer"
              >
                Ex 5: Auto-Block Foreign (🇺🇸)
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
            <label className="sr-only" htmlFor="comment-username">
              Owner Username
            </label>
            <input
              id="comment-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="w-full sm:w-32 shrink-0 rounded-xl border border-[#A855F7]/35 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none focus:ring-1 focus:ring-[#A855F7]"
            />

            <label className="sr-only" htmlFor="comment-message">
              Owner Comment or Bid
            </label>
            <input
              id="comment-message"
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={
                isSlotSold && leadingBidder
                  ? `Comment as Top 1 (@${leadingBidder}) to claim...`
                  : 'Owner comment or test bid (e.g. "mine" or "500")'
              }
              className="flex-1 min-w-0 rounded-xl border border-[#A855F7]/35 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none focus:ring-1 focus:ring-[#A855F7]"
            />

            <button
              type="submit"
              className="kentok-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
