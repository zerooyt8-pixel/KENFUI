import { Layers, PlayCircle } from 'lucide-react';
import { useState } from 'react';
import type { AuctionSlot, SlotStatus } from '../types/auction';
import { formatCurrency } from '../utils/auctionLogic';
import { SlotArtwork } from './SlotArtwork';

interface AuctionSlotsPanelProps {
  slots: AuctionSlot[];
  activeSlotId: string;
  currencySymbol: string;
  onSelectSlot: (slotId: string) => void;
  onSetSlotLive: (slotId: string) => void;
}

export function AuctionSlotsPanel({
  slots,
  activeSlotId,
  currencySymbol,
  onSelectSlot,
  onSetSlotLive,
}: AuctionSlotsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SlotStatus>('all');

  const visibleSlots = slots.filter((slot) =>
    statusFilter === 'all' ? true : slot.status === statusFilter
  );

  return (
    <section aria-label="Auction Slots" className="kentok-panel rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7C3AED]/25 border border-[#A855F7]/45 text-[#D8B4FE]">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Auction Slots</h2>
            <p className="text-xs text-[#C084FC]">Select a lot to inspect or push onto the live stage</p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-[#07070D] p-1 border border-[#A855F7]/25">
          {(['all', 'live', 'queued', 'sold'] as const).map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#7C3AED] text-white shadow-[0_0_14px_rgba(147,51,234,0.45)]'
                    : 'text-[#C4B5FD]/80 hover:text-white'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {visibleSlots.length === 0 ? (
        <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-8 text-center text-xs text-[#C4B5FD]/75">
          No auction slots in this status.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {visibleSlots.map((slot) => {
            const isSelected = slot.id === activeSlotId;
            return (
              <div
                key={slot.id}
                className={`flex flex-col justify-between gap-3 rounded-xl p-3.5 border transition-all ${
                  isSelected
                    ? 'bg-gradient-to-br from-[#191233] via-[#0F0C1D] to-[#140E29] border-[#C084FC]/70 shadow-[0_0_22px_rgba(168,85,247,0.28)]'
                    : 'bg-[#0A0A13] border-[#A855F7]/25 hover:border-[#A855F7]/55'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-[#A855F7]/35 bg-[#050509]">
                    <SlotArtwork
                      imageUrl={slot.imageUrl}
                      title={slot.title}
                      slotNumber={slot.slotNumber}
                      className="h-full w-full"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono-tabular font-semibold text-[#C084FC]">
                        {slot.slotNumber}
                      </span>
                      <span
                        className={`font-semibold ${
                          slot.status === 'live'
                            ? 'text-[#E9D5FF]'
                            : slot.status === 'sold'
                              ? 'text-[#A7F3D0]'
                              : 'text-[#C4B5FD]/75'
                        }`}
                      >
                        {slot.status === 'live' ? 'Live' : slot.status === 'sold' ? 'Sold' : 'Queued'}
                      </span>
                    </div>

                    <h3 className="mt-1 text-sm font-semibold text-white truncate">{slot.title}</h3>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[#C4B5FD]/75">
                      <span className="truncate">{slot.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular shrink-0">{slot.bidCount} bids</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#A855F7]/20">
                  <div>
                    <div className="text-[11px] text-[#C4B5FD]/75">
                      {slot.leadingBidder ? `@${slot.leadingBidder}` : 'Starting Bid'}
                    </div>
                    <div className="font-mono-tabular text-sm font-bold text-[#E9D5FF]">
                      {formatCurrency(slot.currentBid, currencySymbol)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectSlot(slot.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-[#7C3AED] text-white'
                          : 'border border-[#A855F7]/35 bg-[#120F24] text-[#E9D5FF] hover:border-[#C084FC]'
                      }`}
                    >
                      {isSelected ? 'Viewing' : 'Inspect'}
                    </button>

                    {slot.status === 'queued' && (
                      <button
                        type="button"
                        onClick={() => onSetSlotLive(slot.id)}
                        aria-label={`Go live with ${slot.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#C084FC]/50 bg-[#221445] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#9333EA] transition-all whitespace-nowrap cursor-pointer"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>Go Live</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
