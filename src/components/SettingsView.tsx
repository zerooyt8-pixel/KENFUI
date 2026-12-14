import { useEffect, useState, type FormEvent } from 'react';
import { Gift, Palette, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { DEFAULT_GIFT_EXTENSION_TIERS } from '../data/seedData';
import type {
  GiftExtendMode,
  GiftExtensionTier,
  GiftFilterMode,
  StreamSettings,
} from '../types/auction';
import { getCountryFlag, VOUCH_COUNTRY_OPTIONS } from '../utils/auctionLogic';

const ALLOWED_COUNTRY_CHIPS = [
  { code: 'ALL', name: 'Global (All)' },
  ...VOUCH_COUNTRY_OPTIONS.filter((c) => c.code !== 'GLOBAL').slice(0, 12),
];

function formatGiftOverridesText(overrides?: Record<string, number>): string {
  if (!overrides) return '';
  return Object.entries(overrides)
    .filter(([, val]) => Number.isFinite(val) && val > 0)
    .map(([name, val]) => `${name}=${val}`)
    .join(', ');
}

function parseGiftOverridesText(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const part of text.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim().slice(0, 48);
    const val = Number.parseInt(part.slice(eqIdx + 1).trim(), 10);
    if (key && Number.isFinite(val) && val > 0) {
      result[key] = Math.min(1_000_000, val);
    }
  }
  return result;
}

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

interface SettingsViewProps {
  settings: StreamSettings;
  onSaveSettings: (next: Partial<StreamSettings>) => void;
  onResetRoom: () => void;
  onOpenThemeMedia: () => void;
}

export function SettingsView({
  settings,
  onSaveSettings,
  onResetRoom,
  onOpenThemeMedia,
}: SettingsViewProps) {
  const [overlayTitle, setOverlayTitle] = useState(settings.overlayTitle ?? 'KENSUI');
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
  const [keywordsText, setKeywordsText] = useState(settings.bidKeywords.join(', '));
  const [giftsQualifyForBids, setGiftsQualifyForBids] = useState(settings.giftsQualifyForBids ?? true);
  const [minGiftValue, setMinGiftValue] = useState(String(settings.minGiftValue ?? 1));
  const [giftFilterMode, setGiftFilterMode] = useState<GiftFilterMode>(settings.giftFilterMode ?? 'all');
  const [qualifyingGiftsText, setQualifyingGiftsText] = useState(
    (settings.qualifyingGifts ?? []).join(', ')
  );
  const [giftValueOverridesText, setGiftValueOverridesText] = useState(
    formatGiftOverridesText(settings.giftValueOverrides)
  );
  const [giftExtendMode, setGiftExtendMode] = useState<GiftExtendMode>(
    settings.giftExtendMode ?? 'always_when_running'
  );
  const [extensionTiers, setExtensionTiers] = useState<GiftExtensionTier[]>(() =>
    normalizeEditableTiers(settings.giftExtensionTiers)
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setOverlayTitle(settings.overlayTitle ?? 'KENSUI');
    setCurrencySymbol(settings.currencySymbol);
    setDefaultDurationSeconds(String(settings.defaultDurationSeconds));
    setSnipeDelaySeconds(String(settings.snipeDelaySeconds));
    setNoMinimum(settings.noMinimum);
    setAllowNumericOnlyBids(settings.allowNumericOnlyBids);
    setAutoLockOnZero(settings.autoLockOnZero);
    setAutoBlockForeignBidders(settings.autoBlockForeignBidders ?? true);
    setAllowedCountries(settings.allowedCountries?.length ? settings.allowedCountries : ['PH']);
    setKeywordsText(settings.bidKeywords.join(', '));
    setGiftsQualifyForBids(settings.giftsQualifyForBids ?? true);
    setMinGiftValue(String(settings.minGiftValue ?? 1));
    setGiftFilterMode(settings.giftFilterMode ?? 'all');
    setQualifyingGiftsText((settings.qualifyingGifts ?? []).join(', '));
    setGiftValueOverridesText(formatGiftOverridesText(settings.giftValueOverrides));
    setGiftExtendMode(settings.giftExtendMode ?? 'always_when_running');
    setExtensionTiers(normalizeEditableTiers(settings.giftExtensionTiers));
  }, [settings]);

  const toggleCountry = (code: string) => {
    setAllowedCountries((prev) => {
      if (code === 'ALL') {
        return ['ALL'];
      }
      const withoutAll = prev.filter((c) => c !== 'ALL');
      if (withoutAll.includes(code)) {
        const next = withoutAll.filter((c) => c !== code);
        return next.length > 0 ? next : ['ALL'];
      }
      return [...withoutAll, code];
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
    const parsedDur = Number.parseInt(defaultDurationSeconds, 10);
    const parsedSnipe = Number.parseInt(snipeDelaySeconds, 10);
    const parsedMinGift = Number.parseInt(minGiftValue, 10);
    const bidKeywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const qualifyingGifts = qualifyingGiftsText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    const cleanTiers = extensionTiers
      .filter((t) => t.minValue > 0 && t.addSeconds >= 0)
      .map((t) => ({
        minValue: Math.min(1_000_000, Math.round(t.minValue)),
        addSeconds: Math.min(600, Math.round(t.addSeconds)),
      }));

    onSaveSettings({
      overlayTitle: overlayTitle.trim() || 'KENSUI',
      currencySymbol: currencySymbol.trim() || 'c',
      defaultDurationSeconds: Number.isFinite(parsedDur) && parsedDur >= 10 ? parsedDur : 90,
      snipeDelaySeconds: Number.isFinite(parsedSnipe) && parsedSnipe >= 0 ? parsedSnipe : 15,
      noMinimum,
      allowNumericOnlyBids,
      autoLockOnZero,
      autoBlockForeignBidders,
      blockAntiVouchComments: false,
      allowedCountries,
      bidKeywords: bidKeywords.length > 0 ? bidKeywords : ['mine', 'steal', 'bid'],
      giftsQualifyForBids,
      minGiftValue: Number.isFinite(parsedMinGift) && parsedMinGift >= 1 ? parsedMinGift : 1,
      giftFilterMode,
      qualifyingGifts,
      giftValueOverrides: parseGiftOverridesText(giftValueOverridesText),
      giftExtendMode,
      giftExtensionTiers:
        cleanTiers.length > 0 ? cleanTiers : DEFAULT_GIFT_EXTENSION_TIERS.map((t) => ({ ...t })),
    });

    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <section aria-label="Auction Settings" className="kentok-panel rounded-2xl p-6 max-w-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[#A855F7]/25">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C3AED]/30 border border-[#C084FC]/55 text-[#E9D5FF]">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Auction Rules & Snipe Delay</h2>
            <p className="text-xs text-[#C084FC]">
              Configure TikTok comment parsing, snipe delay extension, and overlay media actions
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenThemeMedia}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#C084FC]/45 bg-[#1B1236] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors cursor-pointer"
        >
          <Palette className="h-3.5 w-3.5" />
          <span>Theme & Media</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-5">
        <div>
          <label htmlFor="cfg-overlay-title" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
            Overlay Display Name (e.g. KENSUI)
          </label>
          <input
            id="cfg-overlay-title"
            type="text"
            maxLength={32}
            value={overlayTitle}
            onChange={(e) => setOverlayTitle(e.target.value)}
            placeholder="KENSUI"
            className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm font-bold text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="cfg-currency" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Unit (c, $, ₱)
            </label>
            <input
              id="cfg-currency"
              type="text"
              maxLength={5}
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-duration" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Default Round (sec)
            </label>
            <input
              id="cfg-duration"
              type="number"
              min={10}
              value={defaultDurationSeconds}
              onChange={(e) => setDefaultDurationSeconds(e.target.value)}
              className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-extend" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Snipe Delay (sec)
            </label>
            <input
              id="cfg-extend"
              type="number"
              min={0}
              max={120}
              value={snipeDelaySeconds}
              onChange={(e) => setSnipeDelaySeconds(e.target.value)}
              className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="cfg-keywords" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
            Accepted Bid Keywords (comma-separated)
          </label>
          <input
            id="cfg-keywords"
            type="text"
            value={keywordsText}
            onChange={(e) => setKeywordsText(e.target.value)}
            className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-2.5">
          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-4 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={noMinimum}
              onChange={(e) => setNoMinimum(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-sm text-[#F5F3FF]">
              NO MINIMUM mode (any positive bid starts, +1 beats top bidder)
            </span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-4 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={allowNumericOnlyBids}
              onChange={(e) => setAllowNumericOnlyBids(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-sm text-[#F5F3FF]">
              Allow number-only comments as bids (e.g. &ldquo;500&rdquo;)
            </span>
          </label>

          <label className="flex items-center gap-3 rounded-xl border border-[#A855F7]/25 bg-[#090913] px-4 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoLockOnZero}
              onChange={(e) => setAutoLockOnZero(e.target.checked)}
              className="h-4 w-4 accent-[#9333EA]"
            />
            <span className="text-sm text-[#F5F3FF]">
              Automatically lock Top #1 bidder as Winner when countdown reaches 0:00
            </span>
          </label>

          <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] px-4 py-3 flex flex-col gap-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBlockForeignBidders}
                onChange={(e) => setAutoBlockForeignBidders(e.target.checked)}
                className="h-4 w-4 accent-[#9333EA]"
              />
              <span className="text-sm text-[#F5F3FF]">
                Auto-block foreign TikTok bidders (taga ibang bansa)
              </span>
            </label>

            {autoBlockForeignBidders && (
              <div className="flex flex-wrap items-center gap-1.5 pl-7">
                <span className="text-xs text-[#C084FC] mr-1">Allowed:</span>
                {ALLOWED_COUNTRY_CHIPS.map((c) => {
                  const active = allowedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountry(c.code)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold cursor-pointer ${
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

          {/* Gift Bidding & Auto-Snipe Extension Configuration */}
          <div
            data-testid="gift-rules-section"
            className="rounded-xl border border-[#A855F7]/30 bg-[#090913] p-4 flex flex-col gap-3.5"
          >
            <div className="flex items-center gap-2">
              <Gift className="h-4 w-4 text-amber-300 shrink-0" />
              <h3 className="font-display text-sm font-bold text-white">
                TikTok LIVE Gift Bidding & Auto-Snipe Delay
              </h3>
            </div>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                data-testid="cfg-gifts-qualify"
                checked={giftsQualifyForBids}
                onChange={(e) => setGiftsQualifyForBids(e.target.checked)}
                className="h-4 w-4 accent-[#9333EA]"
              />
              <span className="text-sm text-[#F5F3FF]">
                Allow qualifying TikTok LIVE gifts to place bids and extend timer
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="cfg-min-gift" className="block text-xs font-semibold text-[#E9D5FF] mb-1">
                  Min Gift Coins
                </label>
                <input
                  id="cfg-min-gift"
                  type="number"
                  min={1}
                  value={minGiftValue}
                  onChange={(e) => setMinGiftValue(e.target.value)}
                  className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cfg-gift-filter" className="block text-xs font-semibold text-[#E9D5FF] mb-1">
                  Gift Filter
                </label>
                <select
                  id="cfg-gift-filter"
                  value={giftFilterMode}
                  onChange={(e) => setGiftFilterMode(e.target.value as GiftFilterMode)}
                  className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                >
                  <option value="all">All gifts with verified value</option>
                  <option value="allowlist">Allowlist specific gifts only</option>
                </select>
              </div>

              <div>
                <label htmlFor="cfg-gift-extend-mode" className="block text-xs font-semibold text-[#E9D5FF] mb-1">
                  Extension Timing
                </label>
                <select
                  id="cfg-gift-extend-mode"
                  value={giftExtendMode}
                  onChange={(e) => setGiftExtendMode(e.target.value as GiftExtendMode)}
                  className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                >
                  <option value="always_when_running">Whenever timer running</option>
                  <option value="snipe_only">Snipe Delay phase only</option>
                </select>
              </div>
            </div>

            {giftFilterMode === 'allowlist' && (
              <div>
                <label htmlFor="cfg-qualifying-gifts" className="block text-xs font-semibold text-[#E9D5FF] mb-1">
                  Qualifying Gift Names (comma-separated)
                </label>
                <input
                  id="cfg-qualifying-gifts"
                  type="text"
                  value={qualifyingGiftsText}
                  onChange={(e) => setQualifyingGiftsText(e.target.value)}
                  placeholder="Rose, Rosa, Sunglasses, Galaxy"
                  className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="cfg-gift-overrides" className="block text-xs font-semibold text-[#E9D5FF] mb-1">
                Optional Gift Value Mapping (e.g. Rose=1, Galaxy=1000)
              </label>
              <input
                id="cfg-gift-overrides"
                type="text"
                value={giftValueOverridesText}
                onChange={(e) => setGiftValueOverridesText(e.target.value)}
                placeholder="Only needed if a gift value is not reported by TikTok"
                className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-[#A855F7]/40 focus:border-[#C084FC] focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-[#E9D5FF]">
                Coin-Based Snipe Delay Tiers (Reset / Recalculate)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {extensionTiers.map((tier, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#A855F7]/25 bg-[#07070E] p-2.5 flex flex-col gap-1.5"
                  >
                    <span className="text-[11px] font-bold text-[#C084FC]">Tier {idx + 1}</span>
                    <div className="flex items-center gap-1.5 text-xs">
                      <input
                        type="number"
                        min={1}
                        aria-label={`Tier ${idx + 1} min gift value`}
                        value={tier.minValue}
                        onChange={(e) => handleTierChange(idx, 'minValue', e.target.value)}
                        className="font-mono-tabular w-full rounded-lg border border-[#A855F7]/30 bg-[#0D0B18] px-2 py-1 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                      />
                      <span className="text-[#C4B5FD]/75 shrink-0">+</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <input
                        type="number"
                        min={0}
                        max={600}
                        aria-label={`Tier ${idx + 1} extension seconds`}
                        value={tier.addSeconds}
                        onChange={(e) => handleTierChange(idx, 'addSeconds', e.target.value)}
                        className="font-mono-tabular w-full rounded-lg border border-[#A855F7]/30 bg-[#0D0B18] px-2 py-1 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                      />
                      <span className="text-[#C4B5FD]/75 shrink-0">sec</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#A855F7]/20">
          <button
            type="button"
            onClick={onResetRoom}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#A855F7]/35 bg-[#120F24] px-4 py-2 text-xs font-semibold text-[#D8B4FE] hover:border-[#C084FC] hover:text-white transition-all cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Room State</span>
          </button>

          <div className="flex items-center gap-3">
            {savedNotice && <span className="text-xs font-semibold text-[#D8B4FE]">Saved</span>}
            <button
              type="submit"
              className="kentok-btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Settings</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
