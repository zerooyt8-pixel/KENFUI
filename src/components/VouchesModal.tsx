import { useState, type FormEvent } from 'react';
import { BadgeCheck, Dices, Plus, ShieldCheck, X } from 'lucide-react';
import type { VouchRecord } from '../types/auction';
import {
  formatCurrency,
  getCountryFlag,
  getCountryName,
  pickRandomVouchTemplate,
  VOUCH_COUNTRY_OPTIONS,
} from '../utils/auctionLogic';

interface VouchesModalProps {
  open: boolean;
  vouches: VouchRecord[];
  currencySymbol: string;
  canControl?: boolean;
  onClose: () => void;
  onAddVouch?: (input: { username: string; message: string; countryCode: string }) => void;
}

export function VouchesModal({
  open,
  vouches,
  currencySymbol,
  canControl = false,
  onClose,
  onAddVouch,
}: VouchesModalProps) {
  const [username, setUsername] = useState('');
  const [countryCode, setCountryCode] = useState('PH');
  const [message, setMessage] = useState('');

  if (!open) return null;

  const handleRandomize = () => {
    const picked = pickRandomVouchTemplate(undefined, countryCode);
    setMessage(picked.message);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!onAddVouch) return;
    const cleanUser = username.replace(/^@/, '').trim() || 'robux_winner';
    const cleanMessage = message.trim() || pickRandomVouchTemplate(undefined, countryCode).message;
    onAddVouch({
      username: cleanUser,
      message: cleanMessage,
      countryCode,
    });
    setUsername('');
    setMessage('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verified Vouches"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden"
    >
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div className="kentok-panel-active relative z-10 flex w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        {/* Sticky Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#A855F7]/25">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                  Robux Gifting Vouches
                </h2>
                <span className="font-mono-tabular rounded-lg bg-emerald-500/20 border border-emerald-400/45 px-2 py-0.5 text-xs font-extrabold text-emerald-200">
                  {vouches.length}
                </span>
              </div>
              <p className="text-xs text-[#C084FC] leading-relaxed">
                {vouches.length} {vouches.length === 1 ? 'winner has' : 'winners have'} vouched across all countries
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close vouches modal"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Add Vouch Form (Any Country) */}
        {canControl && onAddVouch && (
          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-b border-[#A855F7]/20 bg-[#080811] px-4 py-3 sm:px-6 flex flex-col gap-2"
          >
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@winner_handle"
                className="min-w-0 flex-1 rounded-xl border border-[#A855F7]/35 bg-[#05050A] px-3 py-1.5 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
              />
              <select
                aria-label="Vouch country"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="rounded-xl border border-[#A855F7]/35 bg-[#05050A] px-2.5 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none cursor-pointer"
              >
                {VOUCH_COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {getCountryFlag(c.code)} {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Legit boss! (or tap Random)"
                className="min-w-0 flex-1 rounded-xl border border-[#A855F7]/35 bg-[#05050A] px-3 py-1.5 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleRandomize}
                title="Generate random Robux vouch for selected country"
                className="inline-flex items-center gap-1 rounded-xl border border-[#A855F7]/35 bg-[#141126] px-2.5 py-1.5 text-xs font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white shrink-0 cursor-pointer"
              >
                <Dices className="h-3.5 w-3.5" />
                <span>Random</span>
              </button>
              <button
                type="submit"
                className="kentok-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
          </form>
        )}

        {/* Scrollable Vouches List */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 kentok-scrollbar flex flex-col gap-2.5">
          {vouches.length === 0 ? (
            <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-10 px-4 text-center text-xs text-[#C4B5FD]/75">
              No vouches yet. Winners automatically leave a Robux gifting vouch when a round is won.
            </div>
          ) : (
            vouches.map((vouch) => {
              const code = vouch.countryCode || 'PH';
              return (
                <div
                  key={vouch.id}
                  data-testid="vouch-item"
                  className="rounded-xl border border-emerald-400/30 bg-[#0C1216] px-3.5 py-3 flex items-start gap-3"
                >
                  {vouch.avatarUrl ? (
                    <img
                      src={vouch.avatarUrl}
                      alt={vouch.username}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-full object-cover border border-emerald-400/40 shrink-0"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 border border-emerald-400/40 font-display text-sm font-extrabold text-emerald-200">
                      {vouch.username.slice(0, 1).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-extrabold text-white truncate">{vouch.handle}</span>
                        <BadgeCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span
                          title={getCountryName(code)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 shrink-0"
                        >
                          <span>{getCountryFlag(code)}</span>
                          <span>{code}</span>
                        </span>
                      </div>
                      <span className="font-mono-tabular text-[11px] font-bold text-amber-300 shrink-0">
                        {formatCurrency(vouch.winningBid, currencySymbol)}
                      </span>
                    </div>

                    <p className="mt-1 text-sm font-semibold text-emerald-100 break-words">
                      &ldquo;{vouch.message}&rdquo;
                    </p>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#C4B5FD]/70">
                      <span>{vouch.slotNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{vouch.slotTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular shrink-0">{vouch.timestamp}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
