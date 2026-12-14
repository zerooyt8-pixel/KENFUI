import { ArrowUpRight, Gavel, Sparkles } from 'lucide-react';
import type { AuctionSlot } from '../types/auction';
import { formatCurrency } from '../utils/auctionLogic';
import { SlotArtwork } from './SlotArtwork';

interface ActiveSlotHeroProps {
  slot: AuctionSlot;
  currencySymbol: string;
  onQuickIncrementBid: () => void;
}

export function ActiveSlotHero({
  slot,
  currencySymbol,
  onQuickIncrementBid,
}: ActiveSlotHeroProps) {
  const nextMinBid = slot.leadingBidder ? slot.currentBid + slot.minIncrement : slot.currentBid;
  const isSold = slot.status === 'sold';

  return (
    <section
      aria-label="Active Auction Lot"
      className="kentok-panel-active rounded-2xl p-5 flex flex-col gap-5"
    >
      <div className="flex flex-col sm:flex-row gap-5 items-stretch">
        <div className="relative w-full sm:w-56 md:w-64 shrink-0 overflow-hidden rounded-xl border border-[#A855F7]/40 bg-[#05050A] shadow-[0_0_24px_rgba(124,58,237,0.22)] aspect-[4/3]">
          <SlotArtwork
            imageUrl={slot.imageUrl}
            title={slot.title}
            slotNumber={slot.slotNumber}
            className="h-full w-full"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05050A]/80 via-transparent to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-semibold">
            <span className="font-mono-tabular text-[#E9D5FF]">{slot.slotNumber}</span>
            <span className="text-[#C084FC]">
              {slot.status === 'live' ? 'Live On Stage' : slot.status === 'sold' ? 'Sold' : 'Queued'}
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-4 min-w-0">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C084FC]">
              <span>{slot.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">Start {formatCurrency(slot.startingBid, currencySymbol)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">+{formatCurrency(slot.minIncrement, currencySymbol)} step</span>
            </div>

            <h2 className="font-display mt-2 text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
              {slot.title}
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-xl bg-[#07070E] p-3.5 border border-[#A855F7]/30">
            <div>
              <div className="text-[11px] font-medium text-[#C4B5FD]/80">
                {isSold ? 'Final Bid' : 'Current Bid'}
              </div>
              <div
                data-testid="active-current-bid"
                className="font-mono-tabular mt-1 text-xl sm:text-2xl font-bold text-[#E9D5FF] kentok-neon-text"
              >
                {formatCurrency(slot.currentBid, currencySymbol)}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-[#C4B5FD]/80">Valid Bids</div>
              <div
                data-testid="active-bid-count"
                className="font-mono-tabular mt-1 text-xl sm:text-2xl font-bold text-white"
              >
                {slot.bidCount}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#C4B5FD]/80">Leader</div>
              <div
                data-testid="active-leader"
                className="mt-1.5 text-sm sm:text-base font-semibold text-white truncate"
              >
                {slot.leadingBidder ? `@${slot.leadingBidder}` : 'No bids yet'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#D8B4FE]">
              <Gavel className="h-4 w-4 text-[#A855F7] shrink-0" />
              <span>
                {isSold
                  ? 'Lot locked to winning bidder'
                  : `Next valid bid: ${formatCurrency(nextMinBid, currencySymbol)}`}
              </span>
            </div>

            <button
              type="button"
              onClick={onQuickIncrementBid}
              disabled={isSold}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C084FC]/50 bg-[#1B1236] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] hover:border-[#E9D5FF]/60 hover:shadow-[0_0_16px_rgba(168,85,247,0.5)] transition-all disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D8B4FE]" />
              <span>Quick Bid {formatCurrency(nextMinBid, currencySymbol)}</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#D8B4FE]" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
