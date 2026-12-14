import {
  Gavel,
  LayoutDashboard,
  Layers,
  MessageSquareText,
  SlidersHorizontal,
  Trophy,
  X,
} from 'lucide-react';
import type { NavSection } from '../types/auction';
import { formatCurrency } from '../utils/auctionLogic';

interface SidebarNavProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  totalSlots: number;
  soldCount: number;
  totalComments: number;
  winnersCount: number;
  grossVolume: number;
  currencySymbol: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function SidebarNav({
  activeNav,
  onSelectNav,
  totalSlots,
  soldCount,
  totalComments,
  winnersCount,
  grossVolume,
  currencySymbol,
  mobileOpen,
  onCloseMobile,
}: SidebarNavProps) {
  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    { id: 'overview', label: 'Live Stage', icon: LayoutDashboard },
    { id: 'slots', label: 'Auction Slots', icon: Layers, count: totalSlots },
    { id: 'comments', label: 'Live Comments', icon: MessageSquareText, count: totalComments },
    { id: 'winners', label: 'Winners', icon: Trophy, count: winnersCount },
    { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
  ];

  const content = (
    <div className="flex h-full flex-col justify-between bg-[#07070D] px-4 py-5 border-r border-[#A855F7]/25">
      <div>
        <div className="flex items-center justify-between px-2 pb-6 border-b border-[#A855F7]/20">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#7C3AED] via-[#9333EA] to-[#C084FC] shadow-[0_0_18px_rgba(168,85,247,0.6)] border border-[#E9D5FF]/40">
              <Gavel className="h-4.5 w-4.5 text-white" />
            </div>
            <span className="font-display text-xl font-extrabold tracking-[0.14em] text-white kentok-neon-text whitespace-nowrap">
              KENSUI
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary" className="mt-6 flex flex-col gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNav(item.id);
                  onCloseMobile();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                  isActive
                    ? 'bg-gradient-to-r from-[#7C3AED]/30 via-[#9333EA]/25 to-[#A855F7]/10 text-white border border-[#C084FC]/55 shadow-[0_0_18px_rgba(147,51,234,0.3)]'
                    : 'text-[#C4B5FD]/80 border border-transparent hover:bg-[#131124] hover:text-white hover:border-[#A855F7]/25'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#E9D5FF]' : 'text-[#A855F7]/80 group-hover:text-[#D8B4FE]'
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`font-mono-tabular text-xs font-semibold ${
                      isActive ? 'text-[#E9D5FF]' : 'text-[#A855F7]/75 group-hover:text-[#D8B4FE]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="rounded-xl bg-[#0E0D1A] p-4 border border-[#A855F7]/30 shadow-[0_0_20px_rgba(124,58,237,0.14)]">
        <div className="text-xs font-medium text-[#C084FC]">Session Summary</div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-xs text-[#D8B4FE]/75">Lots Locked</span>
          <span className="font-mono-tabular text-sm font-bold text-white">
            {soldCount} / {totalSlots}
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline justify-between">
          <span className="text-xs text-[#D8B4FE]/75">Gross Total</span>
          <span className="font-mono-tabular text-sm font-bold text-[#E9D5FF]">
            {formatCurrency(grossVolume, currencySymbol)}
          </span>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1B1630]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#E9D5FF] shadow-[0_0_10px_rgba(168,85,247,0.8)] transition-all duration-300"
            style={{ width: `${totalSlots > 0 ? Math.round((soldCount / totalSlots) * 100) : 0}%` }}
          />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-60 shrink-0 lg:block lg:sticky lg:top-0 lg:h-screen">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw]">{content}</aside>
        </div>
      )}
    </>
  );
}
