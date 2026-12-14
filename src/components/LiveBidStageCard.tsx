import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Gift,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import type {
  AuctionSlot,
  LatestGiftRecord,
  StreamSettings,
  TikTokConnectionStatus,
  VouchRecord,
} from '../types/auction';
import {
  formatCompactCountdown,
  formatCurrency,
  getCountryFlag,
  getTopBidders,
  THANK_YOU_VOUCH_MESSAGES,
} from '../utils/auctionLogic';
import { OVERLAY_THEMES } from '../utils/overlayThemes';

interface LiveBidStageCardProps {
  slot: AuctionSlot;
  settings: StreamSettings;
  secondsLeft: number;
  timerRunning: boolean;
  snipeActive: boolean;
  snipeCount: number;
  activeSnipeDelaySeconds?: number | null;
  tieActive: boolean;
  tiePendingSeconds: number;
  tiktok: TikTokConnectionStatus;
  lastQualifyingGift?: LatestGiftRecord | null;
  roomId: string;
  vouches: VouchRecord[];
  thankYouMessage?: string | null;
  hasNextQueued: boolean;
  isOverlayMode?: boolean;
  onOpenConnectTikTok: () => void;
  onOpenCommandModal: () => void;
  onOpenThemeMediaModal: () => void;
  onOpenVouches: () => void;
  onCycleDuration: () => void;
  onToggleNoMinimum: () => void;
  onCycleSnipeDelay: () => void;
  onToggleTimer: () => void;
  onExtend15: () => void;
  onResetTimer: () => void;
  onLockWinner: () => void;
  onClearTopBid: () => void;
  onAdvanceNextSlot: () => void;
  onOpenPopoutOverlay?: () => void;
  onCopyOverlayUrl?: () => void;
  overlayUrlCopied?: boolean;
}

function GoldCoinEmblem({
  sizeClass = 'h-4 w-4',
  label,
}: {
  sizeClass?: string;
  label?: string;
}) {
  return (
    <span
      className={`relative inline-flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FFF3B0] via-[#FACC15] to-[#B45309] ring-1 ring-amber-200/80 shadow-[0_0_12px_rgba(250,204,21,0.75)]`}
    >
      <span className="inset-[2px] absolute rounded-full border border-amber-900/35 bg-gradient-to-t from-amber-500/40 to-yellow-200/50" />
      <span className="relative font-mono-tabular text-[8px] font-black leading-none text-amber-950">
        {label || '◈'}
      </span>
    </span>
  );
}

function StageElectricArcs({
  accentHex,
  secondaryHex,
  intense = false,
}: {
  accentHex: string;
  secondaryHex: string;
  intense?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 480"
      preserveAspectRatio="none"
      className={`pointer-events-none absolute inset-0 z-[4] h-full w-full ${
        intense ? 'opacity-95' : 'opacity-70'
      }`}
    >
      <defs>
        <filter id="kensui-bolt-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* Top-left crackling bolt */}
      <path
        d="M 8 92 L 22 70 L 14 58 L 35 32 L 29 22 L 62 6"
        fill="none"
        stroke={accentHex}
        strokeWidth={intense ? '2.6' : '2.0'}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '2.6s', ['--arc-delay' as string]: '0s' }}
      />
      {/* Top-right crackling bolt */}
      <path
        d="M 392 96 L 376 72 L 385 58 L 364 32 L 371 22 L 338 6"
        fill="none"
        stroke={secondaryHex}
        strokeWidth={intense ? '2.6' : '2.0'}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '3.0s', ['--arc-delay' as string]: '0.6s' }}
      />
      {/* Mid-left energy vein */}
      <path
        d="M 4 205 L 18 230 L 10 246 L 25 276"
        fill="none"
        stroke={secondaryHex}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '3.4s', ['--arc-delay' as string]: '1.1s' }}
      />
      {/* Mid-right energy vein */}
      <path
        d="M 396 220 L 380 246 L 390 262 L 374 294"
        fill="none"
        stroke={accentHex}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '3.2s', ['--arc-delay' as string]: '0.3s' }}
      />
      {/* Bottom-left crackling bolt */}
      <path
        d="M 8 390 L 24 416 L 15 430 L 37 456 L 31 466 L 68 475"
        fill="none"
        stroke={accentHex}
        strokeWidth={intense ? '2.6' : '1.9'}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '2.9s', ['--arc-delay' as string]: '1.5s' }}
      />
      {/* Bottom-right crackling bolt */}
      <path
        d="M 392 388 L 376 414 L 385 428 L 363 454 L 369 464 L 334 475"
        fill="none"
        stroke={secondaryHex}
        strokeWidth={intense ? '2.6' : '1.9'}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#kensui-bolt-glow)"
        className="kentok-electric-arc"
        style={{ ['--arc-dur' as string]: '2.7s', ['--arc-delay' as string]: '0.9s' }}
      />
    </svg>
  );
}

export function LiveBidStageCard({
  slot,
  settings,
  secondsLeft,
  timerRunning,
  snipeActive,
  activeSnipeDelaySeconds = null,
  tieActive,
  tiktok,
  lastQualifyingGift = null,
  roomId,
  vouches,
  thankYouMessage = null,
  hasNextQueued,
  isOverlayMode = false,
  onOpenConnectTikTok,
  onOpenCommandModal,
  onOpenThemeMediaModal,
  onOpenVouches,
  onCycleDuration,
  onToggleNoMinimum,
  onCycleSnipeDelay,
  onToggleTimer,
  onExtend15,
  onResetTimer,
  onLockWinner,
  onClearTopBid,
  onAdvanceNextSlot,
  onOpenPopoutOverlay,
  onCopyOverlayUrl,
  overlayUrlCopied = false,
}: LiveBidStageCardProps) {
  const latestVouch = vouches[0] ?? null;
  const displayedThankYouMessage =
    thankYouMessage?.trim() || THANK_YOU_VOUCH_MESSAGES[0];
  const isSold = slot.status === 'sold';
  const activeThemeId =
    snipeActive && settings.snipeActionMode === 'theme' ? settings.snipeTheme : settings.baseTheme;
  const theme = OVERLAY_THEMES[activeThemeId] ?? OVERLAY_THEMES.gold;

  const customMediaUrl =
    snipeActive && settings.snipeActionMode === 'media' && settings.snipeMediaUrl
      ? settings.snipeMediaUrl
      : settings.baseMediaUrl;
  const customMediaType =
    snipeActive && settings.snipeActionMode === 'media' && settings.snipeMediaUrl
      ? settings.snipeMediaType
      : settings.baseMediaType;

  const DEFAULT_STAGE_BACKDROP = '/assets/aistudio/4d916f54a5220c9436fdd2abdd65d70e_05250467.jpg';
  const stageBackdropUrl = customMediaUrl || DEFAULT_STAGE_BACKDROP;
  const stageBackdropType = customMediaUrl ? customMediaType : 'image';
  const displayTitle = (settings.overlayTitle || 'KENSUI').trim() || 'KENSUI';

  const isSnipePhase = snipeActive && !isSold && !tieActive;
  const isUrgentCountdown = !isSold && !tieActive && (isSnipePhase || (timerRunning && secondsLeft > 0 && secondsLeft <= 10));

  const displayedSnipeDelaySeconds =
    typeof activeSnipeDelaySeconds === 'number' && activeSnipeDelaySeconds > 0
      ? activeSnipeDelaySeconds
      : settings.snipeDelaySeconds;

  const totalPhaseDuration = isSnipePhase
    ? Math.max(1, displayedSnipeDelaySeconds || 15)
    : Math.max(1, settings.defaultDurationSeconds || slot.durationSeconds || 90);
  const progressPct = Math.min(100, Math.max(0, (secondsLeft / totalPhaseDuration) * 100));

  const hasLeader = Boolean(slot.leadingBidder);
  const topBidders = getTopBidders(slot);
  const participantCount =
    Array.isArray(slot.topBidders) && slot.topBidders.length > 0
      ? slot.topBidders.length
      : hasLeader
        ? 1
        : 0;
  const winnerEntry = isSold ? (topBidders[0] ?? null) : null;
  const tiedEntries =
    tieActive && !isSold && topBidders.length >= 2 && topBidders[0].amount > 0
      ? topBidders.filter((b) => b.amount === topBidders[0].amount)
      : [];
  const showTieStage = tiedEntries.length >= 2;
  const showWinnerStage = isSold && Boolean(winnerEntry);
  const useRainbowFrame = Boolean(
    theme.isRainbow &&
      !showWinnerStage &&
      !showTieStage &&
      !(isSnipePhase && settings.snipeActionMode !== 'theme')
  );
  const currencyBadge =
    settings.currencySymbol.trim().toLowerCase() === 'coins'
      ? 'c'
      : settings.currencySymbol.trim() || 'c';
  const coinDisplayLabel = currencyBadge === 'c' ? undefined : currencyBadge;

  const arcColors = showWinnerStage
    ? { accent: '#FDE047', secondary: '#F59E0B', spark: '#FEF08A', intense: true }
    : showTieStage || isUrgentCountdown
      ? { accent: '#F87171', secondary: '#FBBF24', spark: '#FCA5A5', intense: true }
      : activeThemeId === 'violet'
        ? { accent: '#E9D5FF', secondary: '#A855F7', spark: '#D8B4FE', intense: false }
        : activeThemeId === 'emerald'
          ? { accent: '#6EE7B7', secondary: '#10B981', spark: '#A7F3D0', intense: false }
          : activeThemeId === 'rainbow'
            ? { accent: '#38BDF8', secondary: '#F472B6', spark: '#FDE047', intense: false }
            : activeThemeId === 'obsidian'
              ? { accent: '#E2E8F0', secondary: '#94A3B8', spark: '#F8FAFC', intense: false }
              : { accent: '#FDE047', secondary: '#F59E0B', spark: '#FDE68A', intense: false };

  return (
    <section
      aria-label="Live Bid Overlay"
      className={
        isOverlayMode
          ? 'relative w-full max-w-[390px] mx-auto bg-transparent'
          : `relative overflow-hidden rounded-3xl border bg-[#07070D] transition-colors duration-300 ${theme.stageBorder} w-full shadow-[0_20px_54px_-16px_rgba(0,0,0,0.95)]`
      }
    >
      <div className={`relative z-10 flex flex-col ${isOverlayMode ? 'gap-2' : 'p-3.5 sm:p-5 gap-2.5'}`}>
        {/* Top Bar: Brand + Copy Overlay + Popout + Connect TikTok (Dashboard only) */}
        {!isOverlayMode && (
          <div className="flex items-center justify-between gap-2 pb-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
              <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[#C084FC]/60 bg-[#0D0B18] text-sm font-extrabold text-[#E9D5FF] shadow-[0_0_16px_rgba(168,85,247,0.35)]">
                K
              </div>
              <div className="min-w-0 overflow-hidden">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-display text-sm sm:text-base font-extrabold tracking-tight text-white shrink-0">
                    KENSUI
                  </span>
                  <span className="hidden sm:inline font-mono-tabular text-[11px] font-medium text-[#C084FC] truncate">
                    {roomId}
                  </span>
                </div>
                {tiktok.status === 'connected' ? (
                  <div className="flex items-center gap-1 text-[11px] text-emerald-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate">@{tiktok.username}</span>
                    <span aria-hidden="true" className="hidden sm:inline">·</span>
                    <Users className="hidden sm:inline h-3 w-3 shrink-0" />
                    <span className="hidden sm:inline font-mono-tabular">{tiktok.viewerCount.toLocaleString()}</span>
                  </div>
                ) : tiktok.status === 'resolving' ? (
                  <div className="flex items-center gap-1 text-[11px] text-sky-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                    <span className="truncate">Resolving LIVE room...</span>
                  </div>
                ) : tiktok.status === 'connecting' ? (
                  <div className="flex items-center gap-1 text-[11px] text-amber-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="truncate">Connecting...</span>
                  </div>
                ) : tiktok.status === 'reconnecting' ? (
                  <div className="flex items-center gap-1 text-[11px] text-amber-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="truncate">Reconnecting...</span>
                  </div>
                ) : tiktok.status === 'offline' ? (
                  <div className="flex items-center gap-1 text-[11px] text-orange-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-orange-400 shrink-0" />
                    <span className="truncate">Creator offline</span>
                  </div>
                ) : tiktok.status === 'error' ? (
                  <div className="flex items-center gap-1 text-[11px] text-red-300 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-400 shrink-0" />
                    <span className="truncate">Connection failed</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onCopyOverlayUrl && (
                <button
                  type="button"
                  onClick={onCopyOverlayUrl}
                  data-testid="copy-overlay-url-btn"
                  title="Copy transparent OBS / TikTok Live Studio Overlay URL"
                  className={`inline-flex h-8 sm:h-9 items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    overlayUrlCopied
                      ? 'border-emerald-400/60 bg-emerald-950/50 text-emerald-200'
                      : 'border-[#A855F7]/35 bg-[#121024]/90 text-[#E9D5FF] hover:border-[#C084FC] hover:text-white'
                  }`}
                >
                  {overlayUrlCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="hidden sm:inline">{overlayUrlCopied ? 'Copied!' : 'Overlay URL'}</span>
                </button>
              )}

              {onOpenPopoutOverlay && (
                <button
                  type="button"
                  onClick={onOpenPopoutOverlay}
                  title="Preview Transparent Overlay Mode"
                  className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[#A855F7]/35 bg-[#121024]/90 text-[#E9D5FF] hover:border-[#C084FC] hover:text-white transition-colors cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenConnectTikTok}
                data-testid="connect-tiktok-btn"
                className={`inline-flex items-center gap-1 rounded-full px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer min-h-[32px] sm:min-h-[36px] ${
                  tiktok.status === 'connected'
                    ? 'border border-emerald-400/60 bg-emerald-600/30 text-emerald-100 hover:bg-emerald-600/45'
                    : tiktok.status === 'offline' || tiktok.status === 'error'
                      ? 'border border-orange-400/60 bg-orange-950/50 text-orange-100 hover:bg-orange-900/60'
                      : 'bg-gradient-to-r from-[#A855F7] to-[#9333EA] text-white shadow-[0_0_20px_rgba(168,85,247,0.55)] hover:brightness-110'
                }`}
              >
                <span>
                  {tiktok.status === 'connected'
                    ? `Live · @${tiktok.username}`
                    : tiktok.status === 'resolving'
                      ? 'Resolving...'
                      : tiktok.status === 'connecting'
                        ? 'Connecting...'
                        : tiktok.status === 'reconnecting'
                          ? 'Reconnecting...'
                          : tiktok.status === 'offline'
                            ? 'Offline · Retry'
                            : tiktok.status === 'error'
                              ? 'Retry TikTok'
                              : 'Connect TikTok'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Quick Action Strip (Command / Setup / Theme & Media) — Dashboard only */}
        {!isOverlayMode && (
          <div className="grid grid-cols-[0.9fr_1fr_1.22fr] sm:grid-cols-3 gap-1.5 sm:gap-2 pb-0.5">
            <button
              type="button"
              onClick={onOpenCommandModal}
              className="min-w-0 inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-[#A855F7]/30 bg-[#141322]/90 px-1.5 sm:px-2 py-2 text-[10.5px] sm:text-xs font-semibold text-[#E9D5FF] hover:border-[#C084FC]/60 hover:bg-[#1C1930] transition-colors whitespace-nowrap min-h-[38px] cursor-pointer"
            >
              <Sliders className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
              <span className="truncate">Command</span>
            </button>

            <button
              type="button"
              onClick={onCycleDuration}
              className="min-w-0 inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-[#A855F7]/30 bg-[#141322]/90 px-1.5 sm:px-2 py-2 text-[10.5px] sm:text-xs font-semibold text-[#E9D5FF] hover:border-[#C084FC]/60 hover:bg-[#1C1930] transition-colors whitespace-nowrap min-h-[38px] cursor-pointer"
            >
              <Clock className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
              <span className="font-mono-tabular truncate">
                {settings.defaultDurationSeconds || slot.durationSeconds}s setup
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenThemeMediaModal}
              data-testid="theme-media-btn"
              className="min-w-0 inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-[#A855F7]/30 bg-[#141322]/90 px-1.5 sm:px-2 py-2 text-[10.5px] sm:text-xs font-semibold text-[#E9D5FF] hover:border-[#C084FC]/60 hover:bg-[#1C1930] transition-colors whitespace-nowrap min-h-[38px] cursor-pointer"
            >
              {customMediaType === 'video' ? (
                <Video className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
              ) : customMediaUrl ? (
                <ImageIcon className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
              ) : (
                <Palette className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
              )}
              <span className="truncate">Theme & Media</span>
            </button>
          </div>
        )}

        {/* Elevated Top HUD Stack: THANK YOU BANNER / VOUCHES / NO MINIMUM / SNIPE DELAY */}
        <div className="flex flex-col gap-1.5">
          {/* Random Thank You Message Banner */}
          <div
            data-testid="thank-you-vouch-banner"
            className="relative flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-emerald-400/35 bg-gradient-to-r from-[#071311]/95 via-[#0B1C18]/95 to-[#071311]/95 px-3 py-1.5 text-center shadow-[0_6px_18px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(110,231,183,0.18)] backdrop-blur-md"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            <span
              key={displayedThankYouMessage}
              data-testid="thank-you-vouch-text"
              className="kentok-thankyou-fade font-display text-[11px] sm:text-xs font-extrabold tracking-[0.08em] sm:tracking-[0.12em] uppercase text-emerald-200 leading-snug break-words"
            >
              {displayedThankYouMessage}
            </span>
          </div>

          {/* Top 1 Floating Obsidian Bar: ⚡ VOUCHES */}
          <button
            type="button"
            data-testid="top-vouches-bar"
            onClick={onOpenVouches}
            className="group relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-xl border border-amber-300/30 bg-gradient-to-r from-[#090911]/95 via-[#141122]/95 to-[#090911]/95 px-3.5 py-2 shadow-[0_10px_24px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-md transition-all hover:border-amber-300/55 cursor-pointer min-h-[40px]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-300/25 to-amber-500/10 border border-amber-300/45 shadow-[0_0_14px_rgba(250,204,21,0.35)]">
                <Zap className="h-3.5 w-3.5 fill-amber-300 text-amber-200" />
              </span>
              <span className="font-display text-xs sm:text-sm font-extrabold tracking-wider text-white uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                VOUCHES
              </span>
              {!isOverlayMode && latestVouch && (
                <span className="hidden sm:inline-block max-w-[140px] truncate text-[11px] font-medium text-emerald-300/90">
                  · {getCountryFlag(latestVouch.countryCode)} {latestVouch.handle}
                </span>
              )}
            </div>
            <span
              data-testid="vouches-count-badge"
              className="font-mono-tabular rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-0.5 text-xs font-black tracking-wide text-amber-200 shadow-[0_0_12px_rgba(250,204,21,0.22)]"
            >
              {vouches.length}
            </span>
          </button>

          {/* Top 2 & Top 3 Compact Two-Tone Glass Bars */}
          <div className="grid grid-cols-2 gap-1.5">
            {isOverlayMode ? (
              <div
                data-testid="toggle-no-minimum-btn"
                className="flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-gradient-to-b from-[#121220]/95 to-[#08080F]/95 px-2.5 py-2 text-center shadow-[0_8px_20px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md min-h-[40px]"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 border border-emerald-400/30">
                  <Check
                    className={`h-3 w-3 ${
                      settings.noMinimum ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  />
                </span>
                <span
                  className={`font-display text-[11px] sm:text-xs font-extrabold tracking-wide uppercase truncate ${
                    settings.noMinimum ? 'text-white' : 'text-amber-200'
                  }`}
                >
                  {settings.noMinimum
                    ? 'NO MINIMUM'
                    : `MIN ${formatCurrency(slot.startingBid, settings.currencySymbol)}`}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onToggleNoMinimum}
                data-testid="toggle-no-minimum-btn"
                className="flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-gradient-to-b from-[#121220]/95 to-[#08080F]/95 px-2.5 py-2 text-center shadow-[0_8px_20px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md hover:border-white/35 transition-all min-h-[40px] cursor-pointer"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 border border-emerald-400/30">
                  <Check
                    className={`h-3 w-3 ${
                      settings.noMinimum ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  />
                </span>
                <span
                  className={`font-display text-[11px] sm:text-xs font-extrabold tracking-wide uppercase truncate ${
                    settings.noMinimum ? 'text-white' : 'text-amber-200'
                  }`}
                >
                  {settings.noMinimum
                    ? 'NO MINIMUM'
                    : `MIN ${formatCurrency(slot.startingBid, settings.currencySymbol)}`}
                </span>
              </button>
            )}

            {isOverlayMode ? (
              <div
                data-testid="snipe-delay-btn"
                className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-center shadow-[0_8px_20px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition-all min-h-[40px] ${
                  isSnipePhase
                    ? 'border-red-400/80 bg-[#1B070C]/95 shadow-[0_0_20px_rgba(239,68,68,0.4)]'
                    : 'border-white/15 bg-gradient-to-b from-[#121220]/95 to-[#08080F]/95'
                }`}
              >
                <Shield className="h-3.5 w-3.5 fill-sky-400 text-sky-300 shrink-0" />
                <span className="font-display text-[11px] sm:text-xs font-extrabold tracking-wide text-white uppercase truncate">
                  SNIPE DELAY
                </span>
                <span
                  className={`font-mono-tabular rounded-md border px-1.5 py-0.5 text-[10px] font-black shrink-0 ${
                    isSnipePhase
                      ? 'border-red-400/70 bg-red-600 text-white'
                      : 'border-sky-300/30 bg-sky-400/15 text-sky-200'
                  }`}
                >
                  {displayedSnipeDelaySeconds > 0 ? `${displayedSnipeDelaySeconds}s` : 'OFF'}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCycleSnipeDelay}
                data-testid="snipe-delay-btn"
                className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-center shadow-[0_8px_20px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition-all min-h-[40px] cursor-pointer ${
                  isSnipePhase
                    ? 'border-red-400/80 bg-[#1B070C]/95 shadow-[0_0_20px_rgba(239,68,68,0.4)]'
                    : 'border-white/15 bg-gradient-to-b from-[#121220]/95 to-[#08080F]/95 hover:border-white/35'
                }`}
              >
                <Shield className="h-3.5 w-3.5 fill-sky-400 text-sky-300 shrink-0" />
                <span className="font-display text-[11px] sm:text-xs font-extrabold tracking-wide text-white uppercase truncate">
                  SNIPE DELAY
                </span>
                <span
                  className={`font-mono-tabular rounded-md border px-1.5 py-0.5 text-[10px] font-black shrink-0 ${
                    isSnipePhase
                      ? 'border-red-400/70 bg-red-600 text-white'
                      : 'border-sky-300/30 bg-sky-400/15 text-sky-200'
                  }`}
                >
                  {displayedSnipeDelaySeconds > 0 ? `${displayedSnipeDelaySeconds}s` : 'OFF'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Central Broadcast Auction Stage Card */}
        <div
          className={
            useRainbowFrame
              ? 'kentok-rainbow-frame rounded-2xl p-[2px] shadow-[0_0_30px_rgba(168,85,247,0.35),0_0_22px_rgba(56,189,248,0.22)] transition-all duration-300'
              : 'rounded-2xl transition-all duration-300'
          }
        >
          <div
            data-testid="live-bid-box"
            className={`relative min-h-[385px] flex flex-col overflow-hidden px-3 py-3.5 sm:px-4 sm:py-4 transition-all duration-300 shadow-[0_20px_48px_rgba(0,0,0,0.86)] ${
              useRainbowFrame
                ? 'rounded-[14px]'
                : showWinnerStage
                  ? 'rounded-2xl border border-amber-400/90 shadow-[0_0_40px_rgba(250,204,21,0.34)]'
                  : showTieStage
                    ? 'rounded-2xl border border-red-500/90 shadow-[0_0_38px_rgba(239,68,68,0.36)]'
                    : isUrgentCountdown
                      ? 'rounded-2xl border border-red-500/85 shadow-[0_0_34px_rgba(239,68,68,0.32)]'
                      : `rounded-2xl border ${theme.liveBoxBorder}`
            }`}
          >
            {/* Backdrop Image / Video Layer (Preserved cleanly) */}
            <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#06070B]">
              {stageBackdropType === 'video' ? (
                <video
                  key={stageBackdropUrl}
                  src={stageBackdropUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <img
                  src={stageBackdropUrl}
                  alt="Auction stage backdrop"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-[50%_20%]"
                />
              )}
              {/* Ambient Atmospheric Scrim + Edge Vignette */}
              <div
                className={`absolute inset-0 transition-opacity duration-300 ${
                  showWinnerStage
                    ? 'bg-gradient-to-b from-[#1A1205]/84 via-[#09080E]/64 to-[#050509]/92'
                    : showTieStage
                      ? 'bg-gradient-to-b from-[#2A090F]/82 via-[#12070B]/66 to-[#070509]/90'
                      : isUrgentCountdown && settings.snipeActionMode !== 'theme'
                        ? 'bg-gradient-to-b from-black/74 via-[#1D070E]/48 to-black/86'
                        : useRainbowFrame
                          ? 'bg-gradient-to-b from-[#130A24]/74 via-black/38 to-[#070D19]/86'
                          : 'bg-gradient-to-b from-black/70 via-black/36 to-black/84'
                }`}
              />
              <div className="absolute inset-0 shadow-[inset_0_0_48px_rgba(0,0,0,0.75)]" />
            </div>

            {/* Animated Electric Lightning Arcs */}
            <StageElectricArcs
              accentHex={arcColors.accent}
              secondaryHex={arcColors.secondary}
              intense={arcColors.intense}
            />

            <div className="relative z-10 flex flex-1 flex-col justify-between gap-2.5 min-h-0">
              {/* Sleek Broadcast Crest Header: ★ KENSUI ★ */}
              <div className="flex items-center justify-center gap-2.5 pt-0.5">
                <div className="h-[1px] flex-1 bg-gradient-to-r from-transparent via-amber-300/35 to-white/55" />
                <div className="relative flex items-center justify-center gap-2 overflow-hidden rounded-full border border-white/15 bg-black/45 px-3.5 py-1 backdrop-blur-sm shadow-[0_0_20px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.2)] shrink-0">
                  <Star
                    className={`h-3.5 w-3.5 shrink-0 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] ${
                      useRainbowFrame ? 'fill-amber-300 text-amber-300' : theme.starColorClass
                    }`}
                  />
                  <span
                    data-testid="overlay-display-title"
                    className={`font-display text-sm sm:text-base font-black tracking-[0.22em] uppercase drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] ${
                      showWinnerStage || activeThemeId === 'gold'
                        ? 'kentok-gold-shimmer-text'
                        : 'text-white'
                    }`}
                  >
                    {displayTitle}
                  </span>
                  <Star
                    className={`h-3.5 w-3.5 shrink-0 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] ${
                      useRainbowFrame ? 'fill-cyan-300 text-cyan-300' : theme.starColorClass
                    }`}
                  />
                </div>
                <div className="h-[1px] flex-1 bg-gradient-to-l from-transparent via-amber-300/35 to-white/55" />
              </div>

              {/* Dashboard Stage Controls (Start / +15s / Reset / Lock or Next) — hidden in Overlay Mode */}
              {!isOverlayMode && (
                <div
                  className="grid grid-cols-4 gap-1.5 rounded-xl border border-white/12 bg-black/45 p-1 backdrop-blur-md"
                  data-testid="stage-controls-bar"
                >
                  <button
                    type="button"
                    data-testid="overlay-start-btn"
                    onClick={isSold ? onResetTimer : onToggleTimer}
                    className="kentok-btn-primary min-w-0 inline-flex items-center justify-center gap-1 rounded-lg px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold transition-transform active:scale-[0.97] whitespace-nowrap cursor-pointer min-h-[36px]"
                  >
                    {timerRunning && !isSold ? (
                      <Pause className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Play className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{timerRunning && !isSold ? 'Pause' : 'Start'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onExtend15}
                    disabled={isSold}
                    className="min-w-0 inline-flex items-center justify-center gap-0.5 sm:gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold text-white hover:bg-white/[0.14] active:scale-[0.97] transition-all disabled:opacity-40 whitespace-nowrap cursor-pointer min-h-[36px]"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>15s</span>
                  </button>

                  <button
                    type="button"
                    data-testid="overlay-reset-btn"
                    onClick={onResetTimer}
                    className={`min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold active:scale-[0.97] transition-all whitespace-nowrap cursor-pointer min-h-[36px] ${
                      isSold
                        ? 'border-[#C084FC]/70 bg-[#7C3AED]/65 text-white hover:bg-[#7C3AED]'
                        : 'border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.14]'
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>Reset</span>
                  </button>

                  {isSold && hasNextQueued ? (
                    <button
                      type="button"
                      onClick={onAdvanceNextSlot}
                      className="min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border border-[#C084FC]/60 bg-[#7C3AED]/55 px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold text-white hover:bg-[#7C3AED] active:scale-[0.97] transition-all whitespace-nowrap cursor-pointer min-h-[36px]"
                    >
                      <span>Next</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  ) : hasLeader && !isSold ? (
                    <button
                      type="button"
                      onClick={onLockWinner}
                      className="min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600/45 px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold text-emerald-100 hover:bg-emerald-600/70 active:scale-[0.97] transition-all whitespace-nowrap cursor-pointer min-h-[36px]"
                    >
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      <span>Lock</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onClearTopBid}
                      disabled={!hasLeader || isSold}
                      title="Clear current top bid"
                      className="min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold text-slate-200 hover:bg-white/[0.14] active:scale-[0.97] transition-all disabled:opacity-35 whitespace-nowrap cursor-pointer min-h-[36px]"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              )}

              {showWinnerStage && winnerEntry ? (
                /* BIG WINNER CELEBRATION SPOTLIGHT */
                <div
                  data-testid="winner-big-screen"
                  className="kentok-winner-pop mt-1 flex flex-col items-center text-center gap-2.5"
                >
                  <div className="relative inline-flex items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-amber-300/65 bg-gradient-to-r from-amber-500/25 via-yellow-400/20 to-amber-500/25 px-3.5 py-1.5 backdrop-blur-md shadow-[0_0_28px_rgba(250,204,21,0.38)] max-w-full">
                    <Crown className="relative z-10 h-3.5 w-3.5 text-amber-300 shrink-0" />
                    <span
                      data-testid="sold-stage-badge"
                      className="relative z-10 font-display text-[11px] sm:text-xs font-black tracking-[0.14em] sm:tracking-[0.18em] text-amber-100 uppercase whitespace-nowrap"
                    >
                      WINNER! · ITEM SOLD
                    </span>
                    <Sparkles className="relative z-10 h-3.5 w-3.5 text-amber-300 shrink-0" />
                  </div>

                  {/* Large Winner Avatar with Shockwave Rings, Ornate Crown Crest & Gold Glow */}
                  <div className="relative flex flex-col items-center pt-3 pb-2">
                    <div
                      aria-hidden="true"
                      className="kentok-shockwave-ring pointer-events-none absolute inset-0 rounded-full border-2 border-amber-300/60"
                    />
                    <div
                      aria-hidden="true"
                      className="kentok-shockwave-ring-delayed pointer-events-none absolute inset-0 rounded-full border border-yellow-200/50"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-3 rounded-full bg-amber-400/30 blur-md"
                    />
                    {/* Ornate Vector Crown Filigree Ring */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 160 160"
                      className="pointer-events-none absolute -inset-4 h-[calc(100%+32px)] w-[calc(100%+32px)] drop-shadow-[0_0_12px_rgba(250,204,21,0.8)]"
                    >
                      <defs>
                        <linearGradient id="kensui-gold-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#FEF08A" />
                          <stop offset="50%" stopColor="#F59E0B" />
                          <stop offset="100%" stopColor="#FDE047" />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="80"
                        cy="82"
                        r="64"
                        fill="none"
                        stroke="url(#kensui-gold-ring)"
                        strokeWidth="2.2"
                        strokeDasharray="10 5"
                      />
                      {/* Top Crown Crest cleanly perched above ring */}
                      <path
                        d="M64 16 L69 5 L80 12 L91 5 L96 16 Z"
                        fill="url(#kensui-gold-ring)"
                        stroke="#78350F"
                        strokeWidth="1.2"
                        strokeLinejoin="round"
                      />
                    </svg>

                    <div className="relative rounded-full p-1 bg-gradient-to-tr from-amber-500 via-yellow-200 to-amber-400 shadow-[0_0_38px_rgba(250,204,21,0.65)]">
                      {winnerEntry.avatarUrl ? (
                        <img
                          src={winnerEntry.avatarUrl}
                          alt={winnerEntry.username}
                          referrerPolicy="no-referrer"
                          className="h-24 w-24 sm:h-28 sm:w-28 rounded-full object-cover bg-[#090910]"
                        />
                      ) : (
                        <div className="flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-full bg-[#161224] font-display text-4xl font-black text-amber-200">
                          {winnerEntry.username.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-amber-100/80 bg-gradient-to-r from-amber-400 to-yellow-300 px-3 py-0.5 font-mono-tabular text-xs font-black text-black shadow-lg whitespace-nowrap">
                        TOP #1
                      </div>
                    </div>
                  </div>

                  <div className="mt-0.5 min-w-0 w-full">
                    <div
                      data-testid="top-bidder-name"
                      className="kentok-gold-shimmer-text font-display text-2xl sm:text-3xl font-black truncate drop-shadow-[0_2px_14px_rgba(250,204,21,0.45)]"
                    >
                      @{winnerEntry.username}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-2">
                      <span
                        data-testid="top-bidder-amount"
                        className="font-mono-tabular text-3xl sm:text-4xl font-black text-amber-200 drop-shadow-[0_0_20px_rgba(250,204,21,0.6)]"
                      >
                        {winnerEntry.amount.toLocaleString('en-US')}
                      </span>
                      <GoldCoinEmblem sizeClass="h-7 w-7" label={coinDisplayLabel} />
                    </div>
                  </div>

                  {/* VOUCH AVAILABLE / CLAIM COMMENT SPOTLIGHT CARD */}
                  <div
                    data-testid="winner-comment-spotlight"
                    className={`relative w-full overflow-hidden rounded-2xl border-2 px-3.5 py-3 backdrop-blur-md transition-all ${
                      slot.winnerComment
                        ? 'border-emerald-400/85 bg-emerald-950/65 shadow-[0_0_32px_rgba(16,185,129,0.35)]'
                        : 'border-emerald-400/65 bg-black/75 shadow-[0_0_30px_rgba(16,185,129,0.25)]'
                    }`}
                  >
                    {slot.winnerComment ? (
                      <div className="relative z-10 flex flex-col items-center justify-center gap-1 text-center">
                        <div className="inline-flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.12em] text-emerald-300 whitespace-nowrap">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Winner Comment Confirmed</span>
                        </div>
                        <p className="font-display text-base sm:text-lg font-extrabold text-white break-words max-w-full">
                          &ldquo;{slot.winnerComment}&rdquo;
                        </p>
                        <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-[10px] font-bold tracking-wider text-emerald-200/80 uppercase whitespace-nowrap">
                          <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-300" />
                          <span>Secured by KENSUI</span>
                        </div>
                      </div>
                    ) : (
                      <div className="relative z-10 flex flex-col items-center justify-center gap-1.5 py-0.5 text-center">
                        <div className="inline-flex items-center justify-center gap-2 text-emerald-300 whitespace-nowrap">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          <span className="font-display text-xs sm:text-sm font-black tracking-[0.14em] uppercase">
                            VOUCH AVAILABLE
                          </span>
                        </div>
                        <div className="inline-flex items-center justify-center gap-1.5 text-amber-200 animate-pulse whitespace-nowrap">
                          <MessageSquare className="h-4 w-4 shrink-0" />
                          <span className="font-display text-xs sm:text-sm font-black tracking-wide uppercase">
                            WAITING FOR COMMENT...
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-300">
                          Type <span className="font-bold text-white">vouch</span> in chat to confirm! ·{' '}
                          <span className="font-semibold text-amber-200">Secured by KENSUI</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {topBidders.length > 1 && (
                    <div className="w-full flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-200/90">
                      {topBidders.slice(1, 3).map((runner, idx) => (
                        <span key={runner.username} className="truncate">
                          #{idx + 2} @{runner.username} · {runner.amount.toLocaleString('en-US')} {currencyBadge}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : showTieStage ? (
                /* BIG TIE-BREAKER SCREEN (2 or 3 Large Tied Profiles + 15s Snipe Delay) */
                <div
                  data-testid="tie-big-screen"
                  className="mt-1 flex flex-col items-center text-center gap-3.5"
                >
                  <div>
                    <div className="font-display text-xs sm:text-sm font-black tracking-[0.2em] text-red-300 uppercase">
                      TIE BREAKER · 15S SNIPE DELAY
                    </div>
                    <div
                      key={timerRunning ? `tie-${secondsLeft}` : 'tie-paused'}
                      data-testid="countdown-display"
                      className={`font-mono-tabular mt-1 text-5xl sm:text-6xl font-extrabold tracking-tight leading-none text-white drop-shadow-[0_0_24px_rgba(239,68,68,0.55)] ${
                        timerRunning ? 'kentok-tick-pop' : ''
                      }`}
                    >
                      {formatCompactCountdown(secondsLeft)}
                    </div>
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-300/45 bg-amber-500/20 px-3 py-1 text-xs font-extrabold text-amber-200 backdrop-blur-sm">
                      <span>{tiedEntries.length} GIFTERS TIED AT</span>
                      <span className="font-mono-tabular">
                        {tiedEntries[0].amount.toLocaleString('en-US')} {currencyBadge}
                      </span>
                    </div>
                  </div>

                  {/* Large Side-by-Side Profile Cards for 2 or 3 Tied Gifters */}
                  <div
                    data-testid="tie-profiles-banner"
                    className={`w-full grid gap-2.5 ${
                      tiedEntries.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {tiedEntries.map((tied, idx) => (
                      <div
                        key={tied.username}
                        className="flex flex-col items-center gap-2 rounded-2xl border border-red-400/50 bg-black/60 backdrop-blur-md px-2.5 py-3 shadow-[0_0_20px_rgba(239,68,68,0.2)] min-w-0"
                      >
                        <div className="relative rounded-full p-0.5 bg-gradient-to-tr from-red-500 via-amber-400 to-red-500">
                          {tied.avatarUrl ? (
                            <img
                              src={tied.avatarUrl}
                              alt={tied.username}
                              referrerPolicy="no-referrer"
                              className="h-14 w-14 sm:h-16 sm:w-16 rounded-full object-cover bg-[#0A0810]"
                            />
                          ) : (
                            <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-[#240B14] font-display text-2xl font-black text-white">
                              {tied.username.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-red-600 px-2 py-0.5 font-mono-tabular text-[10px] font-black text-white">
                            TIE #{idx + 1}
                          </span>
                        </div>

                        <div className="w-full min-w-0 pt-0.5">
                          <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                            @{tied.username}
                          </div>
                          <div className="font-mono-tabular text-xs font-bold text-amber-300">
                            {tied.amount.toLocaleString('en-US')} {currencyBadge}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <p className="text-[11px] font-semibold text-red-100/90">
                    Send a higher gift or bid within 15s to break the tie and claim SOLD
                  </p>
                </div>
              ) : (
                /* REDESIGNED BROADCAST HUD LIVE BID / SNIPE DELAY STAGE */
                <>
                  {/* Redesigned Countdown Hero Plate with Tick Pop, Snipe Crimson Glow & Laser Progress Bar */}
                  <div
                    className={`relative overflow-hidden rounded-2xl border backdrop-blur-md transition-all ${
                      isUrgentCountdown
                        ? 'kentok-urgent-pulse kentok-snipe-glow border-red-400/90 bg-gradient-to-r from-[#26070E]/92 via-[#18050A]/92 to-[#26070E]/92'
                        : `${theme.phaseBarClass} shadow-[0_10px_28px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.18)]`
                    }`}
                  >
                    {useRainbowFrame && (
                      <div className="kentok-rainbow-frame pointer-events-none absolute inset-x-0 top-0 h-[2px]" />
                    )}

                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3">
                      <div className="flex flex-col gap-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          {timerRunning && (
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 animate-pulse ${
                                isUrgentCountdown
                                  ? 'bg-red-400 shadow-[0_0_10px_rgba(248,113,113,0.9)]'
                                  : 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]'
                              }`}
                            />
                          )}
                          <span
                            data-testid="stage-phase-title"
                            className={`font-display text-base sm:text-xl font-black tracking-wide uppercase whitespace-nowrap drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] ${
                              isUrgentCountdown && settings.snipeActionMode !== 'theme'
                                ? 'text-red-300'
                                : theme.liveTitleColor
                            }`}
                          >
                            {isSnipePhase ? 'SNIPE DELAY' : 'LIVE BID'}
                          </span>
                        </div>
                        {!isOverlayMode && (
                          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                            <span
                              className={`rounded-md px-1.5 py-0.5 ${
                                timerRunning
                                  ? isUrgentCountdown
                                    ? 'bg-red-500/25 text-red-200 border border-red-400/45'
                                    : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                                  : 'bg-white/10 text-slate-300 border border-white/15'
                              }`}
                            >
                              {timerRunning
                                ? isUrgentCountdown
                                  ? 'Final Countdown'
                                  : 'Counting'
                                : 'Paused'}
                            </span>
                          </div>
                        )}
                      </div>

                      <div
                        key={timerRunning ? `tick-${secondsLeft}` : 'tick-paused'}
                        data-testid="countdown-display"
                        className={`font-mono-tabular text-3xl sm:text-4xl font-black tracking-tight leading-none shrink-0 ${
                          timerRunning ? 'kentok-tick-pop' : ''
                        } ${
                          isUrgentCountdown
                            ? 'text-red-400 drop-shadow-[0_0_18px_rgba(239,68,68,0.9)]'
                            : `${theme.countdownColor} drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]`
                        }`}
                      >
                        {formatCompactCountdown(secondsLeft)}
                      </div>
                    </div>

                    {/* Live Progress Bar & Counting Sheen */}
                    <div
                      data-testid="countdown-progress-track"
                      className="relative h-1.5 w-full bg-black/55 overflow-hidden"
                    >
                      <div
                        className={`relative h-full transition-[width] duration-700 ease-linear overflow-hidden ${
                          isUrgentCountdown
                            ? 'bg-gradient-to-r from-red-600 via-rose-400 to-amber-300'
                            : useRainbowFrame
                              ? 'kentok-rainbow-frame'
                              : 'bg-gradient-to-r from-[#7C3AED] via-[#C084FC] to-amber-300'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      >
                        {timerRunning && secondsLeft > 0 && (
                          <div className="kentok-progress-sheen pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Elevated Tiered Top 1 / Top 2 / Top 3 Leaderboard Cards */}
                  <div className="flex flex-col gap-2" data-testid="top-bidders-list">
                    {[0, 1, 2].map((index) => {
                      const rank = index + 1;
                      const entry = topBidders[index] ?? null;

                      const avatarRingClass = useRainbowFrame
                        ? rank === 1
                          ? 'ring-2 ring-amber-300 shadow-[0_0_16px_rgba(250,204,21,0.58)]'
                          : rank === 2
                            ? 'ring-2 ring-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.48)]'
                            : 'ring-2 ring-pink-400 shadow-[0_0_14px_rgba(244,114,182,0.48)]'
                        : rank === 1
                          ? 'ring-2 ring-amber-300 shadow-[0_0_16px_rgba(250,204,21,0.55)]'
                          : rank === 2
                            ? 'ring-2 ring-cyan-200/85 shadow-[0_0_12px_rgba(103,232,249,0.3)]'
                            : 'ring-2 ring-rose-300/80 shadow-[0_0_12px_rgba(251,113,133,0.28)]';

                      const cardSurfaceClass = useRainbowFrame
                        ? rank === 1
                          ? 'border-amber-300/70 bg-gradient-to-r from-[#24160A]/82 via-[#1A1326]/78 to-[#0E1E28]/82 shadow-[0_8px_22px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(253,224,71,0.28)]'
                          : rank === 2
                            ? 'border-cyan-300/55 bg-gradient-to-r from-[#0B1C28]/82 via-[#11152A]/78 to-[#1B122A]/82 shadow-[0_6px_18px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(165,243,252,0.22)]'
                            : 'border-fuchsia-300/55 bg-gradient-to-r from-[#211026]/82 via-[#1A1024]/78 to-[#221810]/82 shadow-[0_6px_18px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(245,208,254,0.22)]'
                        : rank === 1
                          ? entry
                            ? `${theme.topCardLeaderGlass} shadow-[0_10px_26px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(253,224,71,0.3)]`
                            : 'border-amber-300/45 bg-gradient-to-r from-[#1A140A]/82 via-[#100F1B]/82 to-[#0C0C16]/85 shadow-[0_8px_20px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(253,224,71,0.2)]'
                          : rank === 2
                            ? 'border-cyan-300/35 bg-gradient-to-r from-[#0A1824]/82 via-[#0D111E]/82 to-[#0A0C16]/85 shadow-[0_6px_18px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(165,243,252,0.16)]'
                            : 'border-fuchsia-300/35 bg-gradient-to-r from-[#1A0F24]/82 via-[#120D1B]/82 to-[#0B0A13]/85 shadow-[0_6px_18px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(245,208,254,0.16)]';

                      return (
                        <div
                          key={`${rank}-${entry?.username ?? 'empty'}-${entry?.amount ?? 0}`}
                          data-testid={`top-bidder-card-${rank}`}
                          className={`relative flex items-center gap-2.5 sm:gap-3 overflow-hidden rounded-xl border px-3 backdrop-blur-md transition-all duration-200 ${
                            entry ? 'kentok-rank-pop' : ''
                          } ${
                            rank === 1 ? 'py-2.5' : 'py-2'
                          } ${cardSurfaceClass}`}
                        >
                          {entry?.avatarUrl ? (
                            <img
                              src={entry.avatarUrl}
                              alt={entry.username}
                              referrerPolicy="no-referrer"
                              className={`${rank === 1 ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-9 w-9 sm:h-10 sm:w-10'} shrink-0 rounded-full object-cover bg-black/55 ${avatarRingClass}`}
                            />
                          ) : entry ? (
                            <div
                              className={`flex ${rank === 1 ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-9 w-9 sm:h-10 sm:w-10'} shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#1F1A33] to-[#0D0A18] font-display text-sm sm:text-base font-black text-white ${avatarRingClass}`}
                            >
                              {entry.username.slice(0, 1).toUpperCase()}
                            </div>
                          ) : (
                            <div
                              className={`flex ${rank === 1 ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-9 w-9 sm:h-10 sm:w-10'} shrink-0 items-center justify-center rounded-full font-display text-sm sm:text-base font-black ${
                                rank === 1
                                  ? 'bg-black/55 text-amber-300 ring-2 ring-amber-300/80'
                                  : rank === 2
                                    ? 'bg-black/55 text-cyan-200 ring-2 ring-cyan-300/70'
                                    : 'bg-black/55 text-pink-200 ring-2 ring-pink-400/70'
                              }`}
                            >
                              ?
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {rank === 1 && entry && (
                                <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0 drop-shadow-[0_0_8px_rgba(250,204,21,0.65)]" />
                              )}
                              <span
                                data-testid={rank === 1 ? 'top-bidder-name' : `top-bidder-name-${rank}`}
                                className={`truncate font-display tracking-tight drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] ${
                                  rank === 1 && entry
                                    ? 'text-sm sm:text-[15px] font-black text-white'
                                    : 'text-sm font-extrabold text-white'
                                }`}
                              >
                                {entry ? entry.username : '—'}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span
                                data-testid={rank === 1 ? 'top-bidder-amount' : `top-bidder-amount-${rank}`}
                                className={`font-mono-tabular font-black drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] ${
                                  rank === 1 && entry ? 'text-sm sm:text-[15px] text-amber-200' : 'text-sm text-white'
                                }`}
                              >
                                {entry ? entry.amount.toLocaleString('en-US') : '0'}
                              </span>
                              <GoldCoinEmblem sizeClass="h-4 w-4" label={coinDisplayLabel} />
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono-tabular text-[10px] font-black shrink-0 ${
                              rank === 1
                                ? entry
                                  ? 'border-amber-300/70 bg-amber-400/25 text-amber-200 shadow-[0_0_12px_rgba(250,204,21,0.28)]'
                                  : 'border-amber-300/35 bg-black/45 text-amber-200/85'
                                : rank === 2
                                  ? 'border-cyan-300/45 bg-cyan-400/15 text-cyan-200'
                                  : 'border-rose-300/45 bg-rose-400/15 text-rose-200'
                            }`}
                          >
                            <Award className="h-3 w-3 shrink-0" />
                            <span>#{rank}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Latest Qualifying Gift Strip (visible in Dashboard & OBS Overlay) */}
              {lastQualifyingGift && (
                <div
                  data-testid="latest-qualifying-gift-bar"
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-300/35 bg-black/75 px-3 py-1.5 text-[11px] font-semibold text-amber-100 backdrop-blur-md"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Gift className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">
                      @{lastQualifyingGift.username} sent{' '}
                      {lastQualifyingGift.giftQuantity > 1 ? `${lastQualifyingGift.giftQuantity}x ` : ''}
                      {lastQualifyingGift.giftName}
                      {lastQualifyingGift.giftValue !== null
                        ? ` (${lastQualifyingGift.giftValue.toLocaleString('en-US')} ${currencyBadge})`
                        : ''}
                    </span>
                  </div>
                  {lastQualifyingGift.bonusSeconds > 0 && (
                    <span className="font-mono-tabular shrink-0 rounded bg-emerald-500/25 border border-emerald-400/40 px-1.5 py-0.2 text-[10px] font-black text-emerald-200">
                      +{lastQualifyingGift.bonusSeconds}s
                    </span>
                  )}
                </div>
              )}

              {/* Bottom Total Participants Footer Bar */}
              <div
                data-testid="total-participants-bar"
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-center backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ${
                  useRainbowFrame ? 'border-white/25 bg-black/78' : 'border-white/18 bg-black/72'
                }`}
              >
                <Users className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                <span className="text-xs font-bold tracking-wide text-white/95">
                  Total participants: <span className="font-mono-tabular font-black text-white">{participantCount}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
