import { Menu, Plus, ShieldCheck } from 'lucide-react';
import type { NavSection } from '../types/auction';

interface TopHeaderProps {
  activeNav: NavSection;
  activeSlotLabel: string;
  vouchCount: number;
  onOpenMobileMenu: () => void;
  onOpenNewSlot: () => void;
  onOpenVouches: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Live Stage',
  slots: 'Auction Slots',
  comments: 'Live Comments',
  winners: 'Winners',
  settings: 'Settings',
};

export function TopHeader({
  activeNav,
  activeSlotLabel,
  vouchCount,
  onOpenMobileMenu,
  onOpenNewSlot,
  onOpenVouches,
}: TopHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 sm:gap-6 border-b border-[#A855F7]/25 bg-[#08080F]/95 px-2.5 sm:px-6 backdrop-blur-md">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0 sm:flex-1 overflow-hidden">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="shrink-0 rounded-lg border border-[#A855F7]/30 bg-[#121024] p-2 text-[#E9D5FF] hover:border-[#C084FC]/60 hover:text-white lg:hidden cursor-pointer"
        >
          <Menu className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
        </button>
        <div className="flex items-center gap-1.5 sm:gap-2 text-sm min-w-0 overflow-hidden">
          <span className="font-display text-sm sm:text-base font-extrabold tracking-wider text-white whitespace-nowrap shrink-0">
            KENSUI
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#A855F7]/60">
            /
          </span>
          <h1 className="hidden sm:block font-display text-base font-semibold text-[#E9D5FF] truncate">
            {SECTION_TITLES[activeNav]}
          </h1>
          <span aria-hidden="true" className="hidden md:inline text-[#A855F7]/60">
            ·
          </span>
          <span className="font-mono-tabular hidden md:inline text-xs text-[#C084FC] whitespace-nowrap shrink-0">
            {activeSlotLabel}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <button
          type="button"
          data-testid="header-vouches-btn"
          onClick={onOpenVouches}
          className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-950/40 px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-emerald-200 hover:bg-emerald-900/55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-300 shrink-0" />
          <span>Vouches</span>
          <span className="font-mono-tabular rounded-md bg-emerald-400 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-black text-black">
            {vouchCount}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenNewSlot}
          className="kentok-btn-primary inline-flex items-center gap-1 sm:gap-2 rounded-xl px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
          <span>New Slot</span>
        </button>
      </div>
    </header>
  );
}
