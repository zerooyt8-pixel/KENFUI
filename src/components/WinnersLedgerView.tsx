import { useState } from 'react';
import { CheckCircle2, Download, Search, Trophy } from 'lucide-react';
import type { WinnerRecord } from '../types/auction';
import { formatCurrency } from '../utils/auctionLogic';

interface WinnersLedgerViewProps {
  winners: WinnerRecord[];
  currencySymbol: string;
  onToggleClaimStatus: (winnerId: string) => void;
  onExportCsv: () => void;
}

export function WinnersLedgerView({
  winners,
  currencySymbol,
  onToggleClaimStatus,
  onExportCsv,
}: WinnersLedgerViewProps) {
  const [query, setQuery] = useState('');

  const filtered = winners.filter((w) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      w.handle.toLowerCase().includes(q) ||
      w.slotTitle.toLowerCase().includes(q) ||
      w.claimCode.toLowerCase().includes(q)
    );
  });

  return (
    <section aria-label="Winners Ledger" className="kentok-panel rounded-2xl p-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C3AED]/30 border border-[#C084FC]/55 text-[#E9D5FF] shadow-[0_0_16px_rgba(168,85,247,0.35)]">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Winners Ledger</h2>
            <p className="text-xs text-[#C084FC]">
              Verified round winners, claim codes, and settlement status
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A855F7]" />
            <input
              type="search"
              aria-label="Search winners"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search handle or code..."
              className="rounded-xl border border-[#A855F7]/35 bg-[#07070E] pl-9 pr-3.5 py-2 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={winners.length === 0}
            className="kentok-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-12 text-center text-sm text-[#C4B5FD]/75">
          No winner records match your search.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#A855F7]/25 text-xs font-semibold text-[#C084FC]">
                <th className="py-3 pr-4">Claim Code</th>
                <th className="py-3 pr-4">Slot</th>
                <th className="py-3 pr-4">Item</th>
                <th className="py-3 pr-4">Winner</th>
                <th className="py-3 pr-4 text-right">Winning Bid</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#A855F7]/15 text-sm">
              {filtered.map((w) => (
                <tr key={w.id} className="hover:bg-[#131026]/70 transition-colors">
                  <td className="font-mono-tabular py-3.5 pr-4 text-xs font-semibold text-[#E9D5FF] whitespace-nowrap">
                    {w.claimCode}
                  </td>
                  <td className="font-mono-tabular py-3.5 pr-4 text-xs text-[#C084FC] whitespace-nowrap">
                    {w.slotNumber}
                  </td>
                  <td className="py-3.5 pr-4 font-medium text-white max-w-[240px] truncate">
                    {w.slotTitle}
                  </td>
                  <td className="py-3.5 pr-4 text-[#E9D5FF] whitespace-nowrap">{w.handle}</td>
                  <td className="font-mono-tabular py-3.5 pr-4 text-right font-bold text-white whitespace-nowrap">
                    {formatCurrency(w.winningBid, currencySymbol)}
                  </td>
                  <td className="py-3.5 pr-4 whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold ${
                        w.claimStatus === 'Claimed' ? 'text-[#A7F3D0]' : 'text-[#D8B4FE]'
                      }`}
                    >
                      {w.claimStatus}
                    </span>
                  </td>
                  <td className="py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleClaimStatus(w.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#A855F7]/40 bg-[#151129] px-3 py-1.5 text-xs font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white transition-all cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{w.claimStatus === 'Claimed' ? 'Mark Pending' : 'Confirm Claim'}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
