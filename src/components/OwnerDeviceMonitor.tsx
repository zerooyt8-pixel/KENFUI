import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Laptop,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  BlockedDeviceRecord,
  SecurityEventRecord,
  TrackedDeviceRecord,
} from '../types/auction';

interface OwnerDeviceMonitorProps {
  currentDeviceHash: string;
  devices: TrackedDeviceRecord[];
  blockedDevices: BlockedDeviceRecord[];
  securityEvents: SecurityEventRecord[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onBlockDevice: (deviceHash: string, reason?: string) => Promise<void>;
  onUnblockDevice: (deviceHash: string) => Promise<void>;
  onBanSuspects: () => Promise<void>;
  onClearAlerts: () => Promise<void>;
}

function formatClockTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getEventBadge(type: SecurityEventRecord['type']): {
  label: string;
  cls: string;
} {
  switch (type) {
    case 'key_leak':
      return {
        label: 'KEY LEAK',
        cls: 'border-amber-400/50 bg-amber-950/50 text-amber-200',
      };
    case 'forged_token':
      return {
        label: 'FORGED TOKEN',
        cls: 'border-red-400/55 bg-red-950/60 text-red-200',
      };
    case 'privilege_escalation':
      return {
        label: 'PRIVILEGE PROBE',
        cls: 'border-red-400/55 bg-red-950/60 text-red-200',
      };
    case 'auto_blocked':
      return {
        label: 'AUTO BLOCKED',
        cls: 'border-red-500/60 bg-red-950/70 text-red-100',
      };
    case 'manual_blocked':
      return {
        label: 'BLOCKED',
        cls: 'border-red-400/50 bg-red-950/50 text-red-200',
      };
    case 'unblocked':
      return {
        label: 'UNBLOCKED',
        cls: 'border-emerald-400/45 bg-emerald-950/40 text-emerald-200',
      };
    case 'rate_limited':
      return {
        label: 'RATE LIMITED',
        cls: 'border-amber-400/50 bg-amber-950/50 text-amber-200',
      };
    default:
      return {
        label: 'FAILED LOGIN',
        cls: 'border-amber-400/40 bg-amber-950/35 text-amber-200',
      };
  }
}

export function OwnerDeviceMonitor({
  currentDeviceHash,
  devices,
  blockedDevices,
  securityEvents,
  loading,
  error,
  onRefresh,
  onBlockDevice,
  onUnblockDevice,
  onBanSuspects,
  onClearAlerts,
}: OwnerDeviceMonitorProps) {
  const [activeTab, setActiveTab] = useState<'devices' | 'blocked' | 'alerts'>('devices');
  const [confirmBlockHash, setConfirmBlockHash] = useState<string | null>(null);
  const [busyHash, setBusyHash] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const suspectDevices = devices.filter(
    (d) => d.isSuspect && !d.isBlocked && d.deviceHash !== currentDeviceHash
  );

  const handleBlock = async (device: TrackedDeviceRecord) => {
    setBusyHash(device.deviceHash);
    try {
      await onBlockDevice(
        device.deviceHash,
        device.suspectReason || 'Blocked by owner (unauthorized / leak / crack suspect)'
      );
      setConfirmBlockHash(null);
    } finally {
      setBusyHash(null);
    }
  };

  const handleUnblock = async (deviceHash: string) => {
    setBusyHash(deviceHash);
    try {
      await onUnblockDevice(deviceHash);
    } finally {
      setBusyHash(null);
    }
  };

  const handleBanAllSuspects = async () => {
    setBulkBusy(true);
    try {
      await onBanSuspects();
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <section
      aria-label="Device Detection and Security Shield"
      data-testid="owner-device-monitor"
      className="kentok-panel rounded-2xl p-5 flex flex-col gap-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/15 border border-red-400/45 text-red-200">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white truncate">
              Device Detection &amp; Anti-Crack / Anti-Leak Shield
            </h2>
            <p className="text-xs text-[#C4B5FD]/85 truncate">
              Detects every device accessing your site and permanently blocks crackers or leakers
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {suspectDevices.length > 0 && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBanAllSuspects()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/60 bg-red-950/60 px-3 py-1.5 text-xs font-bold text-red-100 hover:bg-red-900/70 cursor-pointer disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>{bulkBusy ? 'Blocking...' : `Block Suspects (${suspectDevices.length})`}</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#A855F7]/35 bg-[#130F24] px-3 py-1.5 text-xs font-semibold text-[#E9D5FF] hover:bg-[#7C3AED]/40 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Stat summary */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3 py-2.5">
          <div className="text-[11px] text-[#C4B5FD]/75">Detected Devices</div>
          <div className="font-mono-tabular text-base font-extrabold text-white mt-0.5">
            {devices.length}
          </div>
        </div>
        <div className="rounded-xl border border-amber-400/30 bg-amber-950/20 px-3 py-2.5">
          <div className="text-[11px] text-amber-200/80">Suspects</div>
          <div className="font-mono-tabular text-base font-extrabold text-amber-200 mt-0.5">
            {suspectDevices.length}
          </div>
        </div>
        <div className="rounded-xl border border-red-400/35 bg-red-950/25 px-3 py-2.5">
          <div className="text-[11px] text-red-200/80">Blocked Forever</div>
          <div className="font-mono-tabular text-base font-extrabold text-red-200 mt-0.5">
            {blockedDevices.length}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/45 bg-red-950/35 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
              activeTab === 'devices'
                ? 'border-[#C084FC] bg-[#7C3AED]/45 text-white'
                : 'border-white/10 bg-[#0A0914] text-[#C4B5FD]/80 hover:text-white'
            }`}
          >
            Devices ({devices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('blocked')}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
              activeTab === 'blocked'
                ? 'border-red-400/70 bg-red-950/55 text-red-100'
                : 'border-white/10 bg-[#0A0914] text-[#C4B5FD]/80 hover:text-white'
            }`}
          >
            Blocked ({blockedDevices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
              activeTab === 'alerts'
                ? 'border-amber-400/70 bg-amber-950/55 text-amber-100'
                : 'border-white/10 bg-[#0A0914] text-[#C4B5FD]/80 hover:text-white'
            }`}
          >
            Security Alerts ({securityEvents.length})
          </button>
        </div>

        {activeTab === 'alerts' && securityEvents.length > 0 && (
          <button
            type="button"
            onClick={() => void onClearAlerts()}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Alerts</span>
          </button>
        )}
      </div>

      {/* Tab Content */}
      <div className="flex flex-col gap-2 max-h-[290px] overflow-y-auto kentok-scrollbar pr-1">
        {activeTab === 'devices' && (
          <>
            {devices.length === 0 ? (
              <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-6 px-4 text-center text-xs text-[#C4B5FD]/75">
                No device sessions recorded yet.
              </div>
            ) : (
              devices.map((dev) => {
                const isSelf = dev.deviceHash === currentDeviceHash;
                const isMobile =
                  dev.deviceLabel.toLowerCase().includes('android') ||
                  dev.deviceLabel.toLowerCase().includes('iphone') ||
                  dev.deviceLabel.toLowerCase().includes('ipad');
                const confirming = confirmBlockHash === dev.deviceHash;

                return (
                  <div
                    key={dev.deviceHash}
                    className={`rounded-xl border px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      dev.isBlocked
                        ? 'border-red-500/45 bg-red-950/25 opacity-80'
                        : dev.isSuspect
                          ? 'border-amber-400/45 bg-amber-950/20'
                          : 'border-[#A855F7]/25 bg-[#0F0C1D]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isMobile ? (
                          <Smartphone className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                        ) : (
                          <Laptop className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                        )}
                        <span className="text-xs font-bold text-white">{dev.deviceLabel}</span>
                        {isSelf && (
                          <span className="rounded-md border border-emerald-400/50 bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-200">
                            THIS DEVICE
                          </span>
                        )}
                        <span className="rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase text-slate-200">
                          {dev.role}
                        </span>
                        {dev.isBlocked ? (
                          <span className="rounded-md border border-red-400/55 bg-red-950/60 px-1.5 py-0.5 text-[10px] font-extrabold text-red-200">
                            BLOCKED
                          </span>
                        ) : dev.isSuspect ? (
                          <span className="rounded-md border border-amber-400/55 bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                            SUSPECT
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#C4B5FD]/80 font-mono-tabular">
                        <span>IP: {dev.ipPreview}</span>
                        <span>ID: {dev.deviceHash.slice(0, 12)}</span>
                        {dev.keyCode && <span>Key: {dev.keyCode}</span>}
                        {dev.failedAttempts > 0 && (
                          <span className="text-amber-300 font-bold">
                            Fails: {dev.failedAttempts}
                          </span>
                        )}
                        <span>Seen: {formatClockTime(dev.lastSeenAt)}</span>
                      </div>

                      <div className="mt-0.5 text-[11px] text-slate-300/80 truncate">
                        {dev.lastAction}
                      </div>
                      {dev.suspectReason && (
                        <div className="mt-1 text-[11px] font-semibold text-amber-200 flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>{dev.suspectReason}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelf ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
                          <ShieldCheck className="h-3 w-3" />
                          <span>Protected</span>
                        </span>
                      ) : dev.isBlocked ? (
                        <button
                          type="button"
                          disabled={busyHash === dev.deviceHash}
                          onClick={() => void handleUnblock(dev.deviceHash)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50 cursor-pointer disabled:opacity-50"
                        >
                          <Unlock className="h-3 w-3" />
                          <span>Unblock</span>
                        </button>
                      ) : confirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyHash === dev.deviceHash}
                            onClick={() => void handleBlock(dev)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-400 bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
                          >
                            <Ban className="h-3 w-3" />
                            <span>Confirm Ban</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBlockHash(null)}
                            className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmBlockHash(dev.deviceHash)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-400/45 bg-red-950/40 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-900/55 cursor-pointer"
                        >
                          <Ban className="h-3 w-3" />
                          <span>Block Device</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {activeTab === 'blocked' && (
          <>
            {blockedDevices.length === 0 ? (
              <div className="rounded-xl border border-emerald-400/20 bg-[#080811] py-6 px-4 text-center text-xs text-emerald-200/80 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                <span>No blocked devices right now.</span>
              </div>
            ) : (
              blockedDevices.map((blk) => (
                <div
                  key={blk.deviceHash}
                  className="rounded-xl border border-red-500/45 bg-red-950/25 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-white">{blk.deviceLabel}</span>
                      <span className="rounded-md border border-red-400/50 bg-red-950/60 px-1.5 py-0.5 text-[10px] font-extrabold text-red-200">
                        {blk.autoBlocked ? 'AUTO-BLOCKED' : 'OWNER BLOCKED'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-red-200/80 font-mono-tabular">
                      <span>IP: {blk.ipPreview}</span>
                      <span>ID: {blk.deviceHash.slice(0, 12)}</span>
                      {blk.keyCode && <span>Key: {blk.keyCode}</span>}
                      <span>{formatClockTime(blk.blockedAt)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-red-100/90">{blk.reason}</div>
                  </div>

                  <button
                    type="button"
                    disabled={busyHash === blk.deviceHash}
                    onClick={() => void handleUnblock(blk.deviceHash)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Unlock className="h-3 w-3" />
                    <span>Unblock</span>
                  </button>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'alerts' && (
          <>
            {securityEvents.length === 0 ? (
              <div className="rounded-xl border border-[#A855F7]/20 bg-[#080811] py-6 px-4 text-center text-xs text-[#C4B5FD]/75">
                No crack, forged token, or key-leak alerts detected.
              </div>
            ) : (
              securityEvents.map((ev) => {
                const badge = getEventBadge(ev.type);
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-white/10 bg-[#0B0916] px-3 py-2.5 flex flex-col gap-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[10px] font-extrabold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-xs font-bold text-white">{ev.deviceLabel}</span>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-[#C4B5FD]/70">
                        {formatClockTime(ev.timestamp)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-200">{ev.message}</div>
                    <div className="flex flex-wrap items-center gap-x-3 text-[10px] text-[#C4B5FD]/70 font-mono-tabular">
                      <span>IP: {ev.ipPreview}</span>
                      <span>ID: {ev.deviceHash.slice(0, 12)}</span>
                      {ev.keyCode && <span>Key: {ev.keyCode}</span>}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>
    </section>
  );
}
