import { useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, Globe2, ShieldBan, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import type { BlockedTikTokUser } from '../types/auction';
import { getCountryFlag, getCountryName, VOUCH_COUNTRY_OPTIONS } from '../utils/auctionLogic';

interface BlockedUsersModalProps {
  open: boolean;
  blockedUsers: BlockedTikTokUser[];
  autoBlockForeignBidders: boolean;
  allowedCountries: string[];
  onClose: () => void;
  onBlockUser: (username: string, reason?: string) => void;
  onUnblockUser: (username: string) => void;
  onClearBlocked: () => void;
  onToggleAutoBlock: (enabled: boolean) => void;
  onToggleAllowedCountry: (countryCode: string) => void;
}

const COUNTRY_CHIPS = [
  { code: 'ALL', name: 'Global (All)' },
  ...VOUCH_COUNTRY_OPTIONS.filter((c) => c.code !== 'GLOBAL').slice(0, 12),
];

export function BlockedUsersModal({
  open,
  blockedUsers,
  autoBlockForeignBidders,
  allowedCountries,
  onClose,
  onBlockUser,
  onUnblockUser,
  onClearBlocked,
  onToggleAutoBlock,
  onToggleAllowedCountry,
}: BlockedUsersModalProps) {
  const [manualUsername, setManualUsername] = useState('');
  const [copiedUser, setCopiedUser] = useState<string | null>(null);

  if (!open) return null;

  const handleManualBlock = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualUsername.replace(/^@/, '').trim();
    if (!cleaned) return;
    onBlockUser(cleaned, 'Manually blocked by host');
    setManualUsername('');
  };

  const handleCopyUsername = async (handle: string) => {
    try {
      await navigator.clipboard.writeText(handle);
      setCopiedUser(handle);
      setTimeout(() => setCopiedUser(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Blocked TikTok Bidders"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden"
    >
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div className="kentok-panel-active relative z-10 flex w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        {/* Sticky Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#A855F7]/25">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/20 border border-red-400/50 text-red-300">
              <ShieldBan className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                  Auto-Block Foreign Bidders
                </h2>
                <span
                  data-testid="blocked-users-count"
                  className="font-mono-tabular rounded-lg bg-red-500/20 border border-red-400/45 px-2 py-0.5 text-xs font-extrabold text-red-200"
                >
                  {blockedUsers.length}
                </span>
              </div>
              <p className="text-xs text-[#C084FC] leading-relaxed">
                Foreign TikTok bidders are automatically blocked from bidding, gifting, or winning
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close blocked users modal"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 kentok-scrollbar flex flex-col gap-4">
          {/* Auto-block toggle & allowed countries */}
          <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] p-3.5 flex flex-col gap-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  Auto-Block Taga Ibang Bansa (Foreign Bidders)
                </div>
                <div className="text-[11px] text-[#C4B5FD]/75">
                  Detects foreign country flags, scripts, TikTok region/language, or location claims
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoBlockForeignBidders}
                onChange={(e) => onToggleAutoBlock(e.target.checked)}
                className="h-4 w-4 accent-[#9333EA] shrink-0"
              />
            </label>

            <div className="pt-2 border-t border-[#A855F7]/20">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E9D5FF] mb-2">
                <Globe2 className="h-3.5 w-3.5 text-[#C084FC]" />
                <span>Allowed Countries (anyone outside these gets auto-blocked)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COUNTRY_CHIPS.map((c) => {
                  const active = allowedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => onToggleAllowedCountry(c.code)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                          : 'border-[#A855F7]/25 bg-[#0D0B18] text-[#C4B5FD]/75 hover:text-white'
                      }`}
                    >
                      <span>{getCountryFlag(c.code)}</span>
                      <span>{c.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Manual Block Form */}
          <form onSubmit={handleManualBlock} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={manualUsername}
              onChange={(e) => setManualUsername(e.target.value)}
              placeholder="Block @tiktok_username manually..."
              className="min-w-0 flex-1 rounded-xl border border-[#A855F7]/35 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-400/50 bg-red-600/30 px-4 py-2 text-xs font-bold text-red-100 hover:bg-red-600/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Block User</span>
            </button>
          </form>

          <p className="text-[11px] text-[#C4B5FD]/75 rounded-lg border border-[#A855F7]/20 bg-[#080811] px-3 py-2">
            Note: KENTOK blocks their TikTok handle from bidding, gifting, or winning inside your live auction automatically. To also block them in the TikTok app, tap <strong className="text-white">TikTok</strong> next to their name.
          </p>

          {/* Blocked Users List */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E9D5FF]">
                Blocked TikTok Accounts ({blockedUsers.length})
              </span>
              {blockedUsers.length > 0 && (
                <button
                  type="button"
                  onClick={onClearBlocked}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-300 hover:text-red-200 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear All</span>
                </button>
              )}
            </div>

            {blockedUsers.length === 0 ? (
              <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-8 px-4 text-center text-xs text-[#C4B5FD]/75">
                No blocked TikTok bidders yet. Foreign bidders will appear here automatically when detected.
              </div>
            ) : (
              blockedUsers.map((user) => (
                <div
                  key={user.id}
                  data-testid="blocked-user-item"
                  className="rounded-xl border border-red-400/35 bg-[#160B12] px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-500/20 border border-red-400/40 text-sm">
                      {getCountryFlag(user.detectedCountry)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-white truncate">{user.handle}</span>
                        <span className="rounded-md bg-red-500/25 border border-red-400/40 px-1.5 py-0.5 text-[10px] font-bold text-red-200">
                          {user.autoBlocked ? 'AUTO' : 'MANUAL'} · {getCountryName(user.detectedCountry)}
                        </span>
                      </div>
                      <div className="text-[11px] text-red-200/80 truncate">
                        {user.reason} · <span className="font-mono-tabular">{user.blockedAt}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyUsername(user.handle)}
                      title="Copy @username"
                      className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                    >
                      {copiedUser === user.handle ? (
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <a
                      href={`https://www.tiktok.com/@${encodeURIComponent(user.username)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open TikTok Profile to block on TikTok app"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#A855F7]/35 bg-[#120F24] px-2 py-1 text-[11px] font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white"
                    >
                      <span>TikTok</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onUnblockUser(user.username)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-800/50 cursor-pointer"
                    >
                      <ShieldCheck className="h-3 w-3" />
                      <span>Unblock</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
