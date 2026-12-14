import { useState, type FormEvent } from 'react';
import {
  Check,
  Clock,
  Copy,
  Infinity as InfinityIcon,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { AccessKeyDuration, AccessKeyRecord } from '../types/auction';

interface OwnerKeyManagerProps {
  roomId: string;
  keys: AccessKeyRecord[];
  loading: boolean;
  error: string | null;
  envOwnerConfigured?: boolean;
  onGenerateKey: (
    duration: AccessKeyDuration,
    label: string,
    customCode: string,
    maxDevices: number | null,
    trialLimit: number | null
  ) => Promise<void>;
  onToggleRevoke: (id: string, revoked: boolean) => Promise<void>;
  onResetDevices: (id: string) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onCopyObsUrl: (keyId: string) => Promise<boolean>;
  onChangeOwnerPassword?: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const DURATION_OPTIONS: { id: AccessKeyDuration; label: string }[] = [
  { id: '1d', label: '1D' },
  { id: '3d', label: '3D' },
  { id: '7d', label: '7D' },
  { id: '15d', label: '15D' },
  { id: '30d', label: '30D' },
  { id: 'lifetime', label: 'Lifetime' },
];

const DEVICE_LIMIT_OPTIONS: { label: string; value: number | null }[] = [
  { label: '1 Device', value: 1 },
  { label: '2 Devices', value: 2 },
  { label: '3 Devices', value: 3 },
  { label: '5 Devices', value: 5 },
  { label: 'Unlimited', value: null },
];

const TRIAL_LIMIT_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Unlimited', value: null },
  { label: '1 Round', value: 1 },
  { label: '3 Rounds', value: 3 },
  { label: '5 Rounds', value: 5 },
  { label: '10 Rounds', value: 10 },
];

const GLOBAL_KEY_REGEX =
  /^KEN-(?:1D|3D|7D|15D|30D|LIFE)-[0-9A-Z]+(?:-D\d{1,2})?-[0-9A-F]{4}-[0-9A-F]{10}$/i;

function formatRemaining(
  expiresAt: number | null,
  revoked: boolean
): { text: string; tone: 'active' | 'expired' | 'revoked' } {
  if (revoked) return { text: 'Revoked', tone: 'revoked' };
  if (expiresAt === null) return { text: 'Lifetime', tone: 'active' };
  const diff = expiresAt - Date.now();
  if (diff <= 0) return { text: 'Expired', tone: 'expired' };
  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return { text: `${days}d ${hours}h left`, tone: 'active' };
  if (hours > 0) return { text: `${hours}h ${mins}m left`, tone: 'active' };
  return { text: `${Math.max(1, mins)}m left`, tone: 'active' };
}

export function OwnerKeyManager({
  roomId,
  keys,
  loading,
  error,
  envOwnerConfigured = false,
  onGenerateKey,
  onToggleRevoke,
  onResetDevices,
  onDeleteKey,
  onCopyObsUrl,
  onChangeOwnerPassword,
}: OwnerKeyManagerProps) {
  const [labelInput, setLabelInput] = useState('');
  const [customCodeInput, setCustomCodeInput] = useState('');
  const [maxDevices, setMaxDevices] = useState<number | null>(1);
  const [trialLimit, setTrialLimit] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyDuration, setBusyDuration] = useState<AccessKeyDuration | null>(null);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordFeedback, setPasswordFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const copyText = async (tag: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(tag);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyObs = async (keyId: string) => {
    const ok = await onCopyObsUrl(keyId);
    if (ok) {
      setCopiedId(`obs:${keyId}`);
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleGenerate = async (duration: AccessKeyDuration) => {
    setBusyDuration(duration);
    try {
      await onGenerateKey(duration, labelInput.trim(), customCodeInput.trim(), maxDevices, trialLimit);
      setLabelInput('');
      setCustomCodeInput('');
    } finally {
      setBusyDuration(null);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onChangeOwnerPassword) return;
    setSavingPassword(true);
    setPasswordFeedback(null);
    try {
      const res = await onChangeOwnerPassword(currentPassword, newPassword);
      if (res.ok) {
        setCurrentPassword('');
        setNewPassword('');
        setPasswordFeedback({ ok: true, text: 'Owner password updated securely.' });
      } else {
        setPasswordFeedback({ ok: false, text: res.error ?? 'Failed to update password.' });
      }
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <section
      aria-label="Owner Key System"
      data-testid="owner-key-manager"
      className="kentok-panel rounded-2xl p-5 flex flex-col gap-4"
    >
      {/* Header + Always-ON Key Lock Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200">
            <KeyRound className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white truncate">
              Global Access Keys & Device Limits
            </h2>
            <p className="text-xs text-amber-200/85 truncate">
              {envOwnerConfigured
                ? 'Owner Password protected via server Secrets'
                : 'Owner Password hashed & protected on server'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!envOwnerConfigured && onChangeOwnerPassword && (
            <button
              type="button"
              onClick={() => {
                setShowPasswordForm((prev) => !prev);
                setPasswordFeedback(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-950/35 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-900/50 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Change Password</span>
            </button>
          )}
          <span
            data-testid="key-lock-status-badge"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/60 bg-emerald-950/45 px-3 py-2 text-xs font-bold text-emerald-200 whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Key Lock: ALWAYS ON</span>
          </span>
        </div>
      </div>

      {/* Mode Explanation */}
      <div className="rounded-xl border border-amber-400/40 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-100/95">
        Global Key Protection is ALWAYS ON — all clients must enter an active 1D / 3D / 7D / 15D / 30D / Lifetime key or verified Owner Password. Trial &amp; Lifetime keys cannot access owner controls or rotate passwords.
      </div>

      {showPasswordForm && !envOwnerConfigured && onChangeOwnerPassword && (
        <form
          onSubmit={handlePasswordSubmit}
          className="rounded-xl border border-amber-400/35 bg-[#0C0A16] p-3.5 flex flex-col gap-2.5"
        >
          <div className="text-xs font-bold text-amber-200">Rotate Owner Master Password</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current owner password"
              className="min-w-0 w-full rounded-xl border border-amber-400/30 bg-[#05050A] px-3 py-2 text-xs text-white placeholder-amber-200/40 focus:border-amber-300 focus:outline-none"
              required
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              minLength={8}
              className="min-w-0 w-full rounded-xl border border-amber-400/30 bg-[#05050A] px-3 py-2 text-xs text-white placeholder-amber-200/40 focus:border-amber-300 focus:outline-none"
              required
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-[11px] font-semibold ${
                passwordFeedback?.ok ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {passwordFeedback?.text ?? ''}
            </span>
            <button
              type="submit"
              disabled={savingPassword}
              className="kentok-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingPassword ? 'Updating...' : 'Save New Password'}
            </button>
          </div>
        </form>
      )}

      {/* Generate Key Controls */}
      <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] p-3.5 flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Client / Note (optional, e.g. Ken Buyer)"
            className="min-w-0 w-full rounded-xl border border-[#A855F7]/30 bg-[#05050A] px-3 py-2 text-xs text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
          />
          <input
            type="text"
            value={customCodeInput}
            onChange={(e) => setCustomCodeInput(e.target.value)}
            placeholder="Custom code (optional) or blank for Global Key"
            className="font-mono-tabular min-w-0 w-full rounded-xl border border-[#A855F7]/30 bg-[#05050A] px-3 py-2 text-xs text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
          />
        </div>

        {/* Device Limit Selector */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="device-limit-selector">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D8B4FE] mr-1">
            <Smartphone className="h-3.5 w-3.5 text-[#C084FC]" />
            <span>Device Limit:</span>
          </span>
          {DEVICE_LIMIT_OPTIONS.map((opt) => {
            const active = maxDevices === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                data-testid={`device-limit-${opt.value ?? 'unlimited'}`}
                onClick={() => setMaxDevices(opt.value)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-[#C084FC] bg-[#7C3AED]/45 text-white'
                    : 'border-[#A855F7]/25 bg-[#0E0B1A] text-[#C4B5FD]/80 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Trial Round Cap Selector */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="trial-limit-selector">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D8B4FE] mr-1">
            <Clock className="h-3.5 w-3.5 text-[#C084FC]" />
            <span>Trial Cap:</span>
          </span>
          {TRIAL_LIMIT_OPTIONS.map((opt) => {
            const active = trialLimit === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                data-testid={`trial-limit-${opt.value ?? 'unlimited'}`}
                onClick={() => setTrialLimit(opt.value)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-[#C084FC] bg-[#7C3AED]/45 text-white'
                    : 'border-[#A855F7]/25 bg-[#0E0B1A] text-[#C4B5FD]/80 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {DURATION_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`generate-key-${opt.id}`}
              disabled={busyDuration !== null || loading}
              onClick={() => void handleGenerate(opt.id)}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold transition-all whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                opt.id === 'lifetime'
                  ? 'border-amber-400/55 bg-amber-950/45 text-amber-100 hover:bg-amber-800/50'
                  : 'border-[#A855F7]/45 bg-[#171130] text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white'
              }`}
            >
              {opt.id === 'lifetime' ? (
                <InfinityIcon className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{busyDuration === opt.id ? 'Creating...' : opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/45 bg-red-950/35 px-3 py-2 text-xs text-red-200 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Keys List */}
      <div
        className="flex flex-col gap-2 max-h-[260px] overflow-y-auto kentok-scrollbar pr-1"
        data-testid="generated-keys-list"
      >
        {keys.length === 0 ? (
          <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-6 px-4 text-center text-xs text-[#C4B5FD]/75">
            No generated keys yet. Tap 1D, 3D, 7D, 15D, 30D, or Lifetime above to create one.
          </div>
        ) : (
          keys.map((item) => {
            const status = formatRemaining(item.expiresAt, item.revoked);
            const roomUrl = `${origin}/?room=${encodeURIComponent(roomId)}`;
            const isDimmed = status.tone !== 'active';
            const boundCount = item.boundDevices?.length ?? 0;
            const maxLimit = item.maxDevices === undefined ? 1 : item.maxDevices;
            const atDeviceCap = maxLimit !== null && boundCount >= maxLimit;

            return (
              <div
                key={item.id}
                className={`rounded-xl border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isDimmed
                    ? 'border-white/10 bg-[#07070D] opacity-70'
                    : 'border-[#A855F7]/30 bg-[#110E20]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular text-xs font-extrabold text-white break-all">
                      {item.code}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-extrabold uppercase ${
                        item.duration === 'lifetime'
                          ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                          : 'bg-[#7C3AED]/30 text-[#E9D5FF] border border-[#A855F7]/40'
                      }`}
                    >
                      {item.duration}
                    </span>
                    {GLOBAL_KEY_REGEX.test(item.code) && (
                      <span className="rounded-md bg-emerald-500/20 border border-emerald-400/40 px-1.5 py-0.5 font-mono-tabular text-[10px] font-extrabold uppercase text-emerald-200">
                        Global
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold ${
                        atDeviceCap
                          ? 'border-amber-400/50 bg-amber-950/45 text-amber-200'
                          : 'border-white/15 bg-white/5 text-slate-200'
                      }`}
                    >
                      <Smartphone className="h-2.5 w-2.5 shrink-0" />
                      <span>
                        {maxLimit === null ? `${boundCount}/∞ dev` : `${boundCount}/${maxLimit} dev`}
                      </span>
                    </span>
                    {typeof item.trialLimit === 'number' && item.trialLimit > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold ${
                          (item.trialUsed ?? 0) >= item.trialLimit
                            ? 'border-red-400/50 bg-red-950/45 text-red-200'
                            : 'border-purple-400/40 bg-purple-950/40 text-purple-200'
                        }`}
                      >
                        <span>
                          {item.trialUsed ?? 0}/{item.trialLimit} rounds
                        </span>
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        status.tone === 'active'
                          ? 'text-emerald-300'
                          : status.tone === 'revoked'
                            ? 'text-red-300'
                            : 'text-slate-400'
                      }`}
                    >
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>{status.text}</span>
                    </span>
                  </div>
                  {item.label && (
                    <div className="mt-0.5 text-[11px] text-[#C4B5FD]/75 truncate">{item.label}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyText(`code:${item.id}`, item.code)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-semibold text-white hover:bg-white/10 cursor-pointer"
                  >
                    {copiedId === `code:${item.id}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedId === `code:${item.id}` ? 'Copied' : 'Key'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void copyText(`link:${item.id}`, roomUrl)}
                    title="Copy clean room URL (client enters key on login screen)"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#A855F7]/35 bg-[#1B1433] px-2 py-1 text-[11px] font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white cursor-pointer"
                  >
                    {copiedId === `link:${item.id}` ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                    <span>{copiedId === `link:${item.id}` ? 'Copied' : 'Site'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyObs(item.id)}
                    title="Copy read-only OBS Browser Source overlay URL"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-950/35 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-800/50 cursor-pointer"
                  >
                    {copiedId === `obs:${item.id}` ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                    <span>{copiedId === `obs:${item.id}` ? 'Copied' : 'OBS'}</span>
                  </button>

                  {boundCount > 0 && (
                    <button
                      type="button"
                      data-testid={`reset-devices-${item.id}`}
                      onClick={() => void onResetDevices(item.id)}
                      title="Clear bound devices so another device can use this key"
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-950/35 px-2 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-900/50 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset Dev</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void onToggleRevoke(item.id, !item.revoked)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                      item.revoked
                        ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50'
                        : 'border-amber-400/35 bg-amber-950/35 text-amber-200 hover:bg-amber-900/50'
                    }`}
                  >
                    {item.revoked ? 'Restore' : 'Revoke'}
                  </button>

                  <button
                    type="button"
                    aria-label={`Delete key ${item.code}`}
                    onClick={() => void onDeleteKey(item.id)}
                    className="rounded-lg border border-red-400/30 bg-red-950/30 p-1 text-red-200 hover:bg-red-900/50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
