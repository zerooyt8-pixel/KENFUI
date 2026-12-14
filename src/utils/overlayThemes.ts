import type { OverlayThemeId } from '../types/auction';

export interface OverlayThemeSpec {
  id: OverlayThemeId;
  label: string;
  swatch: string;
  stageBorder: string;
  liveBoxBorder: string;
  liveBoxBg: string;
  liveTitleColor: string;
  countdownColor: string;
  phaseBarClass: string;
  topCardBg: string;
  topCardBorder: string;
  topCardGlass: string;
  topCardLeaderGlass: string;
  topCardText: string;
  topCardSubtext: string;
  rankBadgeBg: string;
  rankBadgeText: string;
  coinBadgeBg: string;
  coinBadgeText: string;
  starColorClass: string;
  isRainbow?: boolean;
}

export const OVERLAY_THEMES: Record<OverlayThemeId, OverlayThemeSpec> = {
  gold: {
    id: 'gold',
    label: 'Gold Crown',
    swatch: '#EAB308',
    stageBorder: 'border-amber-400/35',
    liveBoxBorder: 'border-amber-400/80 shadow-[0_0_24px_rgba(234,179,8,0.24)]',
    liveBoxBg: 'bg-black/80',
    liveTitleColor: 'text-amber-200',
    countdownColor: 'text-white',
    phaseBarClass: 'border-amber-300/40 bg-black/60 shadow-[0_0_18px_rgba(234,179,8,0.16)]',
    topCardBg: 'bg-gradient-to-r from-[#D4A72C] via-[#C69722] to-[#B8891B]',
    topCardBorder: 'border-amber-200/50',
    topCardGlass: 'border-amber-300/30 bg-amber-950/25',
    topCardLeaderGlass: 'border-amber-300/55 bg-amber-500/20',
    topCardText: 'text-[#111111]',
    topCardSubtext: 'text-[#2B2106]',
    rankBadgeBg: 'bg-amber-300/95 border border-amber-100/70',
    rankBadgeText: 'text-[#111111]',
    coinBadgeBg: 'bg-amber-300',
    coinBadgeText: 'text-[#111111]',
    starColorClass: 'fill-amber-300 text-amber-300',
  },
  violet: {
    id: 'violet',
    label: 'Electric Violet',
    swatch: '#A855F7',
    stageBorder: 'border-[#A855F7]/50',
    liveBoxBorder: 'border-[#C084FC]/85 shadow-[0_0_28px_rgba(168,85,247,0.35)]',
    liveBoxBg: 'bg-[#090613]/88',
    liveTitleColor: 'text-[#E9D5FF]',
    countdownColor: 'text-white',
    phaseBarClass: 'border-[#C084FC]/45 bg-[#120A24]/70 shadow-[0_0_20px_rgba(168,85,247,0.22)]',
    topCardBg: 'bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#6D28D9]',
    topCardBorder: 'border-[#E9D5FF]/45',
    topCardGlass: 'border-[#C084FC]/35 bg-[#1B1033]/50',
    topCardLeaderGlass: 'border-[#E9D5FF]/60 bg-[#7C3AED]/30',
    topCardText: 'text-white',
    topCardSubtext: 'text-[#E9D5FF]',
    rankBadgeBg: 'bg-[#E9D5FF]',
    rankBadgeText: 'text-[#2E1065]',
    coinBadgeBg: 'bg-[#E9D5FF]',
    coinBadgeText: 'text-[#2E1065]',
    starColorClass: 'fill-[#D8B4FE] text-[#D8B4FE]',
  },
  crimson: {
    id: 'crimson',
    label: 'Snipe Crimson',
    swatch: '#EF4444',
    stageBorder: 'border-red-500/60',
    liveBoxBorder: 'border-red-500/90 shadow-[0_0_30px_rgba(239,68,68,0.38)]',
    liveBoxBg: 'bg-[#130508]/90',
    liveTitleColor: 'text-red-300',
    countdownColor: 'text-red-50',
    phaseBarClass: 'border-red-500/55 bg-[#20060C]/75 shadow-[0_0_22px_rgba(239,68,68,0.26)]',
    topCardBg: 'bg-gradient-to-r from-[#DC2626] via-[#B91C1C] to-[#991B1B]',
    topCardBorder: 'border-red-300/45',
    topCardGlass: 'border-red-400/35 bg-[#26090F]/50',
    topCardLeaderGlass: 'border-red-300/60 bg-red-600/25',
    topCardText: 'text-white',
    topCardSubtext: 'text-red-100',
    rankBadgeBg: 'bg-red-200',
    rankBadgeText: 'text-red-950',
    coinBadgeBg: 'bg-red-200',
    coinBadgeText: 'text-red-950',
    starColorClass: 'fill-red-400 text-red-300',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Mint',
    swatch: '#10B981',
    stageBorder: 'border-emerald-400/50',
    liveBoxBorder: 'border-emerald-400/85 shadow-[0_0_26px_rgba(16,185,129,0.28)]',
    liveBoxBg: 'bg-[#04110D]/88',
    liveTitleColor: 'text-emerald-200',
    countdownColor: 'text-white',
    phaseBarClass: 'border-emerald-400/45 bg-[#051B14]/70 shadow-[0_0_20px_rgba(16,185,129,0.22)]',
    topCardBg: 'bg-gradient-to-r from-[#059669] via-[#10B981] to-[#047857]',
    topCardBorder: 'border-emerald-200/45',
    topCardGlass: 'border-emerald-400/35 bg-[#062218]/50',
    topCardLeaderGlass: 'border-emerald-300/60 bg-emerald-500/25',
    topCardText: 'text-white',
    topCardSubtext: 'text-emerald-100',
    rankBadgeBg: 'bg-emerald-200',
    rankBadgeText: 'text-emerald-950',
    coinBadgeBg: 'bg-emerald-200',
    coinBadgeText: 'text-emerald-950',
    starColorClass: 'fill-emerald-300 text-emerald-300',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Clean',
    swatch: '#94A3B8',
    stageBorder: 'border-slate-500/45',
    liveBoxBorder: 'border-white/30 shadow-[0_0_24px_rgba(148,163,184,0.18)]',
    liveBoxBg: 'bg-[#090A0F]/88',
    liveTitleColor: 'text-white',
    countdownColor: 'text-white',
    phaseBarClass: 'border-white/25 bg-black/55',
    topCardBg: 'bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200',
    topCardBorder: 'border-white/60',
    topCardGlass: 'border-white/25 bg-white/[0.12]',
    topCardLeaderGlass: 'border-white/35 bg-white/[0.17]',
    topCardText: 'text-slate-950',
    topCardSubtext: 'text-slate-700',
    rankBadgeBg: 'bg-slate-900',
    rankBadgeText: 'text-white',
    coinBadgeBg: 'bg-slate-900',
    coinBadgeText: 'text-white',
    starColorClass: 'fill-white text-white/95',
  },
  rainbow: {
    id: 'rainbow',
    label: 'Rainbow',
    swatch: 'linear-gradient(135deg, #FF3B30 0%, #FF9500 20%, #FFCC00 38%, #34C759 56%, #00C7BE 72%, #3B82F6 86%, #A855F7 100%)',
    stageBorder: 'border-[#C084FC]/55',
    liveBoxBorder: 'border-transparent shadow-[0_0_28px_rgba(168,85,247,0.32),0_0_20px_rgba(56,189,248,0.22)]',
    liveBoxBg: 'bg-[#07070D]/88',
    liveTitleColor: 'text-white',
    countdownColor: 'text-white',
    phaseBarClass: 'border-white/30 bg-black/65 shadow-[0_0_20px_rgba(236,72,153,0.22)]',
    topCardBg: 'bg-gradient-to-r from-rose-500 via-amber-400 to-cyan-400',
    topCardBorder: 'border-white/45',
    topCardGlass: 'border-white/28 bg-white/[0.14]',
    topCardLeaderGlass: 'border-white/45 bg-white/[0.20]',
    topCardText: 'text-white',
    topCardSubtext: 'text-white/90',
    rankBadgeBg: 'bg-white',
    rankBadgeText: 'text-black',
    coinBadgeBg: 'bg-amber-300',
    coinBadgeText: 'text-black',
    starColorClass: 'fill-amber-300 text-pink-300',
    isRainbow: true,
  },
};
