import { ArrowRight, CheckCircle2, Crown, Download, Lock } from 'lucide-react';
import type { AuctionSlot, WinnerRecord } from '../types/auction';
import { formatCurrency } from '../utils/auctionLogic';

interface WinnerPanelProps {
  activeSlot: AuctionSlot;
  activeSlotWinner: WinnerRecord | null;
  recentWinners: WinnerRecord[];
  hasNextQueued: boolean;
  currencySymbol: string;
  onLockWinner: () => void;
  onToggleClaimStatus: (winnerId: string) => void;
  onAdvanceNextSlot: () => void;
  onExportCsv: () => void;
}

export function WinnerPanel({
  activeSlot,
  activeSlotWinner,
  recentWinners,
  hasNextQueued,
  currencySymbol,
  onLockWinner,
  onToggleClaimStatus,
  onAdvanceNextSlot,
  onExportCsv,
}: WinnerPanelProps) {
  const isSold = activeSlot.status === 'sold';
  const hasLeader = activeSlot.leadingBidder !== null;

  return (
    <section
      aria-label="Winner Panel"
      className="kentok-panel-active rounded-2xl p-5 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7C3AED]/30 border border-[#C084FC]/55 text-[#E9D5FF] shadow-[0_0_14px_rgba(168,85,247,0.4)]">
            <Crown className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Winner Panel</h2>
            <p className="text-xs text-[#C084FC]">
              {isSold ? 'Confirmed Round Winner' : 'Current Leading Contender'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          disabled={recentWinners.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#A855F7]/35 bg-[#120F24] px-2.5 py-1.5 text-xs font-medium text-[#E9D5FF] hover:border-[#C084FC]/60 hover:bg-[#1C1638] transition-all disabled:opacity-40 whitespace-nowrap cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </button>
      </div>

      <div
        data-testid="winner-spotlight"
        className="rounded-xl bg-gradient-to-br from-[#16102E] via-[#0B0A16] to-[#120D26] p-4 border border-[#C084FC]/45 shadow-[0_0_24px_rgba(147,51,234,0.22)]"
      >
        {isSold && activeSlotWinner ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#D8B4FE]">
                  Winner Locked · {activeSlotWinner.claimCode}
                </div>
                <div className="font-display mt-1 text-xl font-bold text-white truncate">
                  {activeSlotWinner.handle}
                </div>
              </div>
              <div className="font-mono-tabular text-xl font-bold text-[#E9D5FF] kentok-neon-text shrink-0">
                {formatCurrency(activeSlotWinner.winningBid, currencySymbol)}
              </div>
            </div>

            <div className="text-xs text-[#C4B5FD]/85 truncate">
              Winning comment: &ldquo;{activeSlotWinner.winningComment}&rdquo;
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onToggleClaimStatus(activeSlotWinner.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#C084FC]/55 bg-[#201642] px-3 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-all whitespace-nowrap cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#E9D5FF]" />
                <span>
                  {activeSlotWinner.claimStatus === 'Claimed' ? 'Claimed' : 'Mark Claimed'}
                </span>
              </button>

              {hasNextQueued && (
                <button
                  type="button"
                  onClick={onAdvanceNextSlot}
                  className="kentok-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer"
                >
                  <span>Next Slot</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : hasLeader ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#C084FC]">Highest Verified Bidder</div>
                <div className="font-display mt-1 text-xl font-bold text-white truncate">
                  @{activeSlot.leadingBidder}
                </div>
              </div>
              <div className="font-mono-tabular text-xl font-bold text-[#E9D5FF] kentok-neon-text shrink-0">
                {formatCurrency(activeSlot.currentBid, currencySymbol)}
              </div>
            </div>

            <div className="text-xs text-[#C4B5FD]/85 truncate">
              Comment: &ldquo;{activeSlot.leadingComment}&rdquo;
            </div>

            <button
              type="button"
              onClick={onLockWinner}
              className="kentok-btn-primary mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock Winner</span>
            </button>
          </div>
        ) : (
          <div className="py-3 text-center">
            <div className="text-sm font-semibold text-white">Awaiting Opening Bid</div>
            <p className="mt-1 text-xs text-[#C4B5FD]/75">
              First comment matching {formatCurrency(activeSlot.startingBid, currencySymbol)} or higher takes the lead.
            </p>
          </div>
        )}
      </div>

      <div className="border-t border-[#A855F7]/20 pt-3">
        <div className="flex items-center justify-between text-xs font-medium text-[#C084FC] mb-2.5">
          <span>Recent Winners</span>
          <span className="font-mono-tabular">{recentWinners.length} locked</span>
        </div>

        {recentWinners.length === 0 ? (
          <p className="text-xs text-[#C4B5FD]/70 py-2">No winners locked yet in this drop.</p>
        ) : (
          <div className="flex flex-col gap-2 max-h-48 overflow-y-auto kentok-scrollbar pr-1">
            {recentWinners.slice(0, 4).map((winner) => (
              <div
                key={winner.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0B14] px-3 py-2.5 border border-[#A855F7]/25 hover:border-[#C084FC]/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white truncate">
                      {winner.handle}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#C084FC]">
                      {winner.slotNumber}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#C4B5FD]/70 truncate">{winner.slotTitle}</div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono-tabular text-xs font-bold text-[#E9D5FF]">
                    {formatCurrency(winner.winningBid, currencySymbol)}
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      winner.claimStatus === 'Claimed' ? 'text-[#A7F3D0]' : 'text-[#C084FC]'
                    }`}
                  >
                    {winner.claimStatus}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
