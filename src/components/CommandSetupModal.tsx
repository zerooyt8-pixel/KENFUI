import { useEffect, useState, type FormEvent } from 'react';
import { Gift, Save, Sliders, X } from 'lucide-react';
import { DEFAULT_GIFT_EXTENSION_TIERS } from '../data/seedData';
import type {
  GiftExtendMode,
  GiftExtensionTier,
  GiftFilterMode,
  StreamSettings,
} from '../types/auction';
import { getCountryFlag, VOUCH_COUNTRY_OPTIONS } from '../utils/auctionLogic';

interface CommandSetupModalProps {
  open: boolean;
  settings: StreamSettings;
  onClose: () => void;
  onSave: (partial: Partial<StreamSettings>) => void;
}

const TIME_PRESETS = [30, 60, 90, 120];
const ALLOWED_COUNTRY_CHIPS = VOUCH_COUNTRY_OPTIONS.filter((c) => c.code !== 'GLOBAL').slice(0, 10);

function normalizeEditableTiers(tiers?: GiftExtensionTier[]): GiftExtensionTier[] {
  const defaultsAsc = [...DEFAULT_GIFT_EXTENSION_TIERS].sort((a, b) => a.minValue - b.minValue);
  const source = Array.isArray(tiers) && tiers.length > 0 ? tiers : defaultsAsc;
  const sortedAsc = [...source]
    .sort((a, b) => a.minValue - b.minValue)
    .slice(0, 4);
  while (sortedAsc.length < 4) {
    sortedAsc.push(defaultsAsc[sortedAsc.length] ?? { minValue: 100, addSeconds: 15 });
  }
  return sortedAsc;
}

export function CommandSetupModal({
  open,
  settings,
  onClose,
  onSave,
}: CommandSetupModalProps) {
  const [overlayTitle, setOverlayTitle] = useState(settings.overlayTitle ?? 'KENSUI');
  const [keywordsText, setKeywordsText] = useState(settings.bidKeywords.join(', '));
  const [currencySymbol, setCurrencySymbol] = useState(settings.currencySymbol);
  const [defaultDurationSeconds, setDefaultDurationSeconds] = useState(
    String(settings.defaultDurationSeconds)
  );
  const [snipeDelaySeconds, setSnipeDelaySeconds] = useState(String(settings.snipeDelaySeconds));
  const [noMinimum, setNoMinimum] = useState(settings.noMinimum);
  const [allowNumericOnlyBids, setAllowNumericOnlyBids] = useState(settings.allowNumericOnlyBids);
  const [autoLockOnZero, setAutoLockOnZero] = useState(settings.autoLockOnZero);
  const [autoBlockForeignBidders, setAutoBlockForeignBidders] = useState(
    settings.autoBlockForeignBidders ?? true
  );
  const [allowedCountries, setAllowedCountries] = useState<string[]>(
    settings.allowedCountries?.length ? settings.allowedCountries : ['PH']
  );
  const [giftsQualifyForBids, setGiftsQualifyForBids] = useState(settings.giftsQualifyForBids ?? true);
  const [minGiftValue, setMinGiftValue] = useState(String(settings.minGiftValue ?? 1));
  const [giftFilterMode, setGiftFilterMode] = useState<GiftFilterMode>(settings.giftFilterMode ?? 'all');
  const [qualifyingGiftsText, setQualifyingGiftsText] = useState(
    (settings.qualifyingGifts ?? []).join(', ')
  );
  const [giftExtendMode, setGiftExtendMode] = useState<GiftExtendMode>(
    settings.giftExtendMode ?? 'always_when_running'
  );
  const [extensionTiers, setExtensionTiers] = useState<GiftExtensionTier[]>(() =>
    normalizeEditableTiers(settings.giftExtensionTiers)
  );

  useEffect(() => {
    if (open) {
      setOverlayTitle(settings.overlayTitle ?? 'KENSUI');
      setKeywordsText(settings.bidKeywords.join(', '));
      setCurrencySymbol(settings.currencySymbol);
      setDefaultDurationSeconds(String(settings.defaultDurationSeconds));
      setSnipeDelaySeconds(String(settings.snipeDelaySeconds));
      setNoMinimum(settings.noMinimum);
      setAllowNumericOnlyBids(settings.allowNumericOnlyBids);
      setAutoLockOnZero(settings.autoLockOnZero);
      setAutoBlockForeignBidders(settings.autoBlockForeignBidders ?? true);
      setAllowedCountries(settings.allowedCountries?.length ? settings.allowedCountries : ['PH']);
      setGiftsQualifyForBids(settings.giftsQualifyForBids ?? true);
      setMinGiftValue(String(settings.minGiftValue ?? 1));
      setGiftFilterMode(settings.giftFilterMode ?? 'all');
      setQualifyingGiftsText((settings.qualifyingGifts ?? []).join(', '));
      setGiftExtendMode(settings.giftExtendMode ?? 'always_when_running');
      setExtensionTiers(normalizeEditableTiers(settings.giftExtensionTiers));
    }
  }, [open, settings]);

  if (!open) return null;

  const toggleCountry = (code: string) => {
    setAllowedCountries((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((c) => c !== code) : prev;
      }
      return [...prev, code];
    });
  };

  const handleTierChange = (idx: number, field: 'minValue' | 'addSeconds', raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    setExtensionTiers((prev) =>
      prev.map((tier, i) =>
        i === idx
          ? {
              ...tier,
              [field]: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
            }
          : tier
      )
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const keywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const qualifyingGifts = qualifyingGiftsText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    const parsedDuration = Number.parseInt(defaultDurationSeconds, 10);
    const parsedSnipe = Number.parseInt(snipeDelaySeconds, 10);
    const parsedMinGift = Number.parseInt(minGiftValue, 10);
    const cleanTiers = extensionTiers
      .filter((t) => t.minValue > 0 && t.addSeconds >= 0)
      .map((t) => ({
        minValue: Math.min(1_000_000, Math.round(t.minValue)),
        addSeconds: Math.min(600, Math.round(t.addSeconds)),
      }));

    onSave({
      overlayTitle: overlayTitle.trim() || 'KENSUI',
      currencySymbol: currencySymbol.trim() || 'c',
      defaultDurationSeconds:
        Number.isFinite(parsedDuration) && parsedDuration >= 10 ? parsedDuration : 30,
      snipeDelaySeconds: Number.isFinite(parsedSnipe) && parsedSnipe >= 0 ? parsedSnipe : 15,
      noMinimum,
      allowNumericOnlyBids,
      autoLockOnZero,
      autoBlockForeignBidders,
      blockAntiVouchComments: false,
      allowedCountries,
      bidKeywords: keywords.length > 0 ? keywords : ['mine', 'steal', 'bid'],
      giftsQualifyForBids,
      minGiftValue: Number.isFinite(parsedMinGift) && parsedMinGift >= 1 ? parsedMinGift : 1,
      giftFilterMode,
      qualifyingGifts,
      giftExtendMode,
      giftExtensionTiers:
        cleanTiers.length > 0 ? cleanTiers : DEFAULT_GIFT_EXTENSION_TIERS.map((t) => ({ ...t })),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bid Command and Snipe Rules"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden"
    >
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div className="kentok-panel-active relative z-10 flex w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#A855F7]/25">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C3AED]/30 border border-[#C084FC]/50 text-[#E9D5FF]">
              <Sliders className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white">Command & Rules</h2>
              <p className="text-xs text-[#C084FC] truncate">Lock round time, snipe delay & bid rules</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command setup"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 flex flex-col gap-4 kentok-scrollbar">
          {/* Overlay Display Name */}
          <div>
            <label htmlFor="cmd-overlay-title" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Overlay Display Name (e.g. KENSUI)
            </label>
            <input
              id="cmd-overlay-title"
              type="text"
              maxLength={32}
              value={overlayTitle}
              onChange={(e) => setOverlayTitle(e.target.value)}
              placeholder="KENSUI"
              className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm font-bold text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          {/* Lock-In Round Duration */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="cmd-duration" className="text-xs font-semibold text-[#E9D5FF]">
                Round Time Setup (Locked In)
              </label>
              <div className="flex items-center gap-1">
                {TIME_PRESETS.map((preset) => {
                  const active = Number.parseInt(defaultDurationSeconds, 10) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDefaultDurationSeconds(String(preset))}
                      className={`rounded-lg px-2 py-0.5 font-mono-tabular text-[11px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#7C3AED] text-white'
                          : 'bg-[#131022] text-[#C4B5FD] hover:text-white'
                      }`}
                    >
                      {preset}s
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              id="cmd-duration"
              type="number"
              min={10}
              max={3600}
              value={defaultDurationSeconds}
              onChange={(e) => setDefaultDurationSeconds(e.target.value)}
              className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cmd-snipe" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
                Snipe Delay (sec)
              </label>
              <input
                id="cmd-snipe"
                type="number"
                min={0}
                max={120}
                value={snipeDelaySeconds}
                onChange={(e) => setSnipeDelaySeconds(e.target.value)}
                className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cmd-unit" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
                Unit (c, $, ₱)
              </label>
              <input
                id="cmd-unit"
                type="text"
                maxLength={5}
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cmd-keywords" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Bid Keywords (comma-separated)
            </label>
            <input
              id="cmd-keywords"
              type="text"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={noMinimum}
              onChange={(e) => setNoMinimum(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-xs text-[#F5F3FF]">
              NO MINIMUM (any positive bid starts, +1 beats leader)
            </span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={allowNumericOnlyBids}
              onChange={(e) => setAllowNumericOnlyBids(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-xs text-[#F5F3FF]">
              Accept pure number comments (e.g. &ldquo;500&rdquo; without keyword)
            </span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoLockOnZero}
              onChange={(e) => setAutoLockOnZero(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-xs text-[#F5F3FF]">
              Auto-lock Top #1 bidder as Winner at 0:00
            </span>
          </label>

          <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3.5 py-3 flex flex-col gap-2.5">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBlockForeignBidders}
                onChange={(e) => setAutoBlockForeignBidders(e.target.checked)}
                className="h-4 w-4 accent-[#9333EA]"
              />
              <span className="text-xs text-[#F5F3FF]">
                Auto-block foreign TikTok bidders (ibang bansa)
              </span>
            </label>

            {autoBlockForeignBidders && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ALLOWED_COUNTRY_CHIPS.map((c) => {
                  const active = allowedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountry(c.code)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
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
            )}
          </div>

          <div className="rounded-xl border border-[#A855F7]/30 bg-[#090913] px-3.5 py-3 flex flex-col gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Gift className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span>Gift Bids & Auto-Snipe Tiers</span>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={giftsQualifyForBids}
                onChange={(e) => setGiftsQualifyForBids(e.target.checked)}
                className="h-4 w-4 accent-[#9333EA]"
              />
              <span className="text-xs text-[#F5F3FF]">
                Qualifying TikTok gifts count as bids
              </span>
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="cmd-min-gift" className="block text-[11px] font-semibold text-[#E9D5FF] mb-1">
                  Min Gift Coins
                </label>
                <input
                  id="cmd-min-gift"
                  type="number"
                  min={1}
                  value={minGiftValue}
                  onChange={(e) => setMinGiftValue(e.target.value)}
                  className="font-mono-tabular w-full rounded-lg border border-[#A855F7]/35 bg-[#07070E] px-2.5 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cmd-gift-extend-mode" className="block text-[11px] font-semibold text-[#E9D5FF] mb-1">
                  Extend When
                </label>
                <select
                  id="cmd-gift-extend-mode"
                  value={giftExtendMode}
                  onChange={(e) => setGiftExtendMode(e.target.value as GiftExtendMode)}
                  className="w-full rounded-lg border border-[#A855F7]/35 bg-[#07070E] px-2 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                >
                  <option value="always_when_running">Timer running</option>
                  <option value="snipe_only">Snipe only</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="cmd-gift-filter" className="block text-[11px] font-semibold text-[#E9D5FF] mb-1">
                Qualifying Gift Filter
              </label>
              <select
                id="cmd-gift-filter"
                value={giftFilterMode}
                onChange={(e) => setGiftFilterMode(e.target.value as GiftFilterMode)}
                className="w-full rounded-lg border border-[#A855F7]/35 bg-[#07070E] px-2.5 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none"
              >
                <option value="all">All verified gifts</option>
                <option value="allowlist">Allowlist specific gifts</option>
              </select>
            </div>

            {giftFilterMode === 'allowlist' && (
              <input
                type="text"
                aria-label="Qualifying gift names"
                value={qualifyingGiftsText}
                onChange={(e) => setQualifyingGiftsText(e.target.value)}
                placeholder="Rose, Rosa, Sunglasses, Galaxy"
                className="w-full rounded-lg border border-[#A855F7]/35 bg-[#07070E] px-2.5 py-1.5 text-xs text-white focus:border-[#C084FC] focus:outline-none"
              />
            )}

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              {extensionTiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#A855F7]/25 bg-[#07070E] p-2 flex flex-col gap-1"
                >
                  <span className="text-[10px] font-bold text-[#C084FC]">
                    Tier {idx + 1} ({tier.minValue}+)
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      aria-label={`Command tier ${idx + 1} min value`}
                      value={tier.minValue}
                      onChange={(e) => handleTierChange(idx, 'minValue', e.target.value)}
                      className="font-mono-tabular w-full rounded border border-[#A855F7]/30 bg-[#0D0B18] px-1.5 py-1 text-[11px] text-white focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={600}
                      aria-label={`Command tier ${idx + 1} seconds`}
                      value={tier.addSeconds}
                      onChange={(e) => handleTierChange(idx, 'addSeconds', e.target.value)}
                      className="font-mono-tabular w-full rounded border border-[#A855F7]/30 bg-[#0D0B18] px-1.5 py-1 text-[11px] text-white focus:outline-none"
                    />
                    <span className="text-[10px] text-[#C4B5FD]/75">s</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#A855F7]/20">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#A855F7]/30 bg-[#0E0D1B] px-4 py-2 text-xs font-semibold text-[#D8B4FE] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="kentok-btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Lock & Save</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
