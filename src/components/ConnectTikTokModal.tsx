import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Unplug,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AccessRole,
  TikTokAuthStatus,
  TikTokConnectionMethod,
  TikTokConnectionStatus,
  TikTokDiagnosticStage,
  TikTokStatusState,
} from '../types/auction';

export interface TikTokDiagnoseResponse {
  ok?: boolean;
  signingKeyConfigured?: boolean;
  connectionMethod?: TikTokConnectionMethod;
  diagnostics?: TikTokDiagnosticStage[];
  error?: string;
}

export interface TikTokAuthUrlResponse {
  ok?: boolean;
  url?: string;
  callbackUri?: string;
  oauthConfigured?: boolean;
  error?: string;
}

interface ConnectTikTokModalProps {
  open: boolean;
  roomId: string;
  accessRole?: AccessRole;
  tiktok: TikTokConnectionStatus;
  wsConnected: boolean;
  onClose: () => void;
  onConnectTikTok: (username: string, method?: TikTokConnectionMethod) => Promise<void>;
  onDisconnectTikTok: () => Promise<void>;
  onRunDiagnostics?: (
    username: string,
    fresh?: boolean,
    method?: TikTokConnectionMethod
  ) => Promise<TikTokDiagnoseResponse | null>;
  onRefreshAuthStatus?: () => Promise<unknown>;
  onRequestTikTokAuthUrl?: () => Promise<TikTokAuthUrlResponse>;
  onDisconnectTikTokAccount?: () => Promise<void>;
  onSelectConnectionMethod?: (method: TikTokConnectionMethod) => Promise<void>;
  onSwitchRoom: (nextRoomId: string) => void;
  onCopyOverlayUrl: () => Promise<void>;
}

const STREAM_STATUS_META: Record<
  TikTokStatusState,
  { label: string; dotClass: string; badgeClass: string }
> = {
  disconnected: {
    label: 'Disconnected',
    dotClass: 'bg-slate-400',
    badgeClass: 'border-white/15 bg-white/5 text-slate-300',
  },
  resolving: {
    label: 'Resolving LIVE room',
    dotClass: 'bg-sky-400',
    badgeClass: 'border-sky-400/45 bg-sky-950/50 text-sky-200',
  },
  connecting: {
    label: 'Connecting',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-400/45 bg-amber-950/50 text-amber-200',
  },
  connected: {
    label: 'Connected',
    dotClass: 'bg-emerald-400 animate-pulse',
    badgeClass: 'border-emerald-400/50 bg-emerald-950/45 text-emerald-200',
  },
  reconnecting: {
    label: 'Reconnecting',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-400/50 bg-amber-950/45 text-amber-200',
  },
  offline: {
    label: 'Creator offline',
    dotClass: 'bg-orange-400',
    badgeClass: 'border-orange-400/50 bg-orange-950/45 text-orange-200',
  },
  error: {
    label: 'Connection failed',
    dotClass: 'bg-red-400',
    badgeClass: 'border-red-500/50 bg-red-950/45 text-red-200',
  },
};

const AUTH_STATUS_META: Record<
  TikTokAuthStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  disconnected: {
    label: 'Not connected',
    dotClass: 'bg-slate-400',
    badgeClass: 'border-white/15 bg-white/5 text-slate-300',
  },
  initiating: {
    label: 'Connecting...',
    dotClass: 'bg-amber-400 animate-pulse',
    badgeClass: 'border-amber-400/45 bg-amber-950/50 text-amber-200',
  },
  waiting: {
    label: 'Waiting for authorization',
    dotClass: 'bg-sky-400 animate-pulse',
    badgeClass: 'border-sky-400/45 bg-sky-950/50 text-sky-200',
  },
  connected: {
    label: 'Account connected',
    dotClass: 'bg-emerald-400',
    badgeClass: 'border-emerald-400/50 bg-emerald-950/45 text-emerald-200',
  },
  error: {
    label: 'Connection failed',
    dotClass: 'bg-red-400',
    badgeClass: 'border-red-500/50 bg-red-950/45 text-red-200',
  },
};

const DIAG_STATUS_CLASS: Record<TikTokDiagnosticStage['status'], string> = {
  pass: 'border-emerald-400/40 bg-emerald-950/45 text-emerald-200',
  fail: 'border-red-500/50 bg-red-950/50 text-red-200',
  warn: 'border-amber-400/45 bg-amber-950/45 text-amber-200',
  skip: 'border-white/15 bg-white/5 text-slate-400',
  pending: 'border-[#A855F7]/30 bg-[#120F24] text-[#C4B5FD]',
};

function formatDurationFromIso(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return '00:00';
  const startedMs = Date.parse(iso);
  if (!Number.isFinite(startedMs) || startedMs <= 0) return '00:00';
  const elapsedSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const hours = Math.floor(elapsedSec / 3600);
  const mins = Math.floor((elapsedSec % 3600) / 60);
  const secs = elapsedSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getAccountInitials(name: string | undefined | null): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'TK';
  return clean.slice(0, 2).toUpperCase();
}

export function ConnectTikTokModal({
  open,
  roomId,
  accessRole = 'key',
  tiktok,
  wsConnected,
  onClose,
  onConnectTikTok,
  onDisconnectTikTok,
  onRunDiagnostics,
  onRefreshAuthStatus,
  onRequestTikTokAuthUrl,
  onDisconnectTikTokAccount,
  onSelectConnectionMethod,
  onSwitchRoom,
  onCopyOverlayUrl,
}: ConnectTikTokModalProps) {
  const [usernameInput, setUsernameInput] = useState(tiktok.username || '');
  const [roomInput, setRoomInput] = useState(roomId);
  const [submittingStream, setSubmittingStream] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'room' | 'overlay' | 'callback' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagData, setDiagData] = useState<TikTokDiagnoseResponse | null>(null);

  const [localAuthState, setLocalAuthState] = useState<TikTokAuthStatus | null>(null);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [disconnectingAccount, setDisconnectingAccount] = useState(false);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const diagSectionRef = useRef<HTMLDivElement | null>(null);

  const serverAuthStatus: TikTokAuthStatus =
    tiktok.account && tiktok.accountAuthStatus === 'connected'
      ? 'connected'
      : tiktok.accountAuthStatus ?? 'disconnected';

  const effectiveAuthStatus: TikTokAuthStatus =
    serverAuthStatus === 'connected' ? 'connected' : localAuthState ?? serverAuthStatus;

  const effectiveAuthError =
    effectiveAuthStatus === 'connected' ? null : localAuthError ?? tiktok.accountAuthError ?? null;

  const activeMethod: TikTokConnectionMethod = tiktok.connectionMethod ?? 'direct';

  useEffect(() => {
    if (!open) return;
    setRoomInput(roomId);
    setUsernameInput(tiktok.username || tiktok.account?.username || '');
    setLocalAuthError(null);
    setPendingAuthUrl(null);
    setPopupBlocked(false);
    setAvatarFailed(false);
    void onRefreshAuthStatus?.();
  }, [open, roomId, onRefreshAuthStatus]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [tiktok.account?.avatarUrl]);

  useEffect(() => {
    if (open && !usernameInput.trim() && tiktok.account?.username) {
      setUsernameInput(tiktok.account.username);
    }
  }, [open, tiktok.account?.username, usernameInput]);

  useEffect(() => {
    if (serverAuthStatus === 'connected') {
      setLocalAuthState(null);
      setLocalAuthError(null);
      setPendingAuthUrl(null);
      setPopupBlocked(false);
    }
  }, [serverAuthStatus]);

  useEffect(() => {
    if (!open || tiktok.status !== 'connected' || !tiktok.connectedAtIso) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, tiktok.status, tiktok.connectedAtIso]);

  useEffect(() => {
    if (!open) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;

      const data = event.data as
        | { type?: string; roomId?: string; error?: string }
        | null
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.roomId && data.roomId !== roomId) return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        try {
          popupRef.current?.close();
        } catch {
          // Ignore close failures
        }
        popupRef.current = null;
        setLocalAuthState(null);
        setLocalAuthError(null);
        setPendingAuthUrl(null);
        setPopupBlocked(false);
        void onRefreshAuthStatus?.();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        try {
          popupRef.current?.close();
        } catch {
          // Ignore close failures
        }
        popupRef.current = null;
        setLocalAuthState('error');
        setLocalAuthError(data.error || 'TikTok authorization was cancelled or could not be verified.');
        setPendingAuthUrl(null);
        void onRefreshAuthStatus?.();
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, roomId, onRefreshAuthStatus]);

  useEffect(() => {
    if (!open || localAuthState !== 'waiting') return;

    const syncAfterReturn = () => {
      void onRefreshAuthStatus?.();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncAfterReturn();
      }
    };

    window.addEventListener('focus', syncAfterReturn);
    document.addEventListener('visibilitychange', handleVisibility);

    const pollId = window.setInterval(() => {
      if (popupRef.current && popupRef.current.closed) {
        popupRef.current = null;
        window.clearInterval(pollId);
        void Promise.resolve(onRefreshAuthStatus?.()).then((res) => {
          const statusRes = res as { accountAuthStatus?: TikTokAuthStatus } | null | undefined;
          if (statusRes?.accountAuthStatus !== 'connected') {
            setLocalAuthState((prev) => (prev === 'waiting' ? 'disconnected' : prev));
            setLocalAuthError((prev) =>
              prev ?? 'Authorization window was closed before completing TikTok sign-in.'
            );
          }
        });
      }
    }, 450);

    return () => {
      window.removeEventListener('focus', syncAfterReturn);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(pollId);
    };
  }, [open, localAuthState, onRefreshAuthStatus]);

  if (!open) return null;

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const globalRoomUrl = `${baseOrigin}/?room=${encodeURIComponent(roomId)}`;
  const overlayUrlPreview = `${baseOrigin}/?overlay=1&room=${encodeURIComponent(roomId)} (read-only token)`;
  const callbackUriDisplay = tiktok.callbackUri || `${baseOrigin}/auth/callback`;

  const streamStatusMeta = STREAM_STATUS_META[tiktok.status] ?? STREAM_STATUS_META.disconnected;
  const authStatusMeta = AUTH_STATUS_META[effectiveAuthStatus] ?? AUTH_STATUS_META.disconnected;

  const isStreamBusy =
    submittingStream || tiktok.status === 'resolving' || tiktok.status === 'connecting';
  const canDisconnectStream =
    tiktok.status === 'connected' ||
    tiktok.status === 'connecting' ||
    tiktok.status === 'resolving' ||
    tiktok.status === 'reconnecting';
  const stages: TikTokDiagnosticStage[] =
    diagData?.diagnostics && diagData.diagnostics.length > 0
      ? diagData.diagnostics
      : tiktok.diagnostics ?? [];

  const handleCopyText = async (value: string, key: 'room' | 'overlay' | 'callback') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyOverlay = async () => {
    await onCopyOverlayUrl();
    setCopiedKey('overlay');
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleStartTikTokAuth = async () => {
    if (!onRequestTikTokAuthUrl) return;
    setLocalAuthError(null);
    setPendingAuthUrl(null);
    setPopupBlocked(false);
    setLocalAuthState('initiating');

    // Synchronously reserve popup inside user gesture so browsers do not block it after async fetch
    let popup: Window | null = null;
    try {
      popup = window.open(
        'about:blank',
        'tiktok_oauth_popup',
        'width=600,height=760,scrollbars=yes,resizable=yes'
      );
    } catch {
      popup = null;
    }

    const res = await onRequestTikTokAuthUrl();
    if (!res?.ok || !res.url) {
      try {
        if (popup && !popup.closed) popup.close();
      } catch {
        // Ignore close errors
      }
      popupRef.current = null;
      setLocalAuthState('error');
      setLocalAuthError(
        res?.error || 'Could not start TikTok authorization. Check server OAuth configuration.'
      );
      return;
    }

    setLocalAuthState('waiting');
    if (popup && !popup.closed) {
      popupRef.current = popup;
      try {
        popup.location.replace(res.url);
        popup.focus();
      } catch {
        setPendingAuthUrl(res.url);
        setPopupBlocked(true);
      }
    } else {
      popupRef.current = null;
      setPendingAuthUrl(res.url);
      setPopupBlocked(true);
    }
  };

  const handleDisconnectAccountClick = async () => {
    if (!onDisconnectTikTokAccount) return;
    setDisconnectingAccount(true);
    setLocalAuthError(null);
    setPendingAuthUrl(null);
    setPopupBlocked(false);
    try {
      await onDisconnectTikTokAccount();
      setLocalAuthState(null);
    } finally {
      setDisconnectingAccount(false);
    }
  };

  const handleConnectSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim()) return;
    setSubmittingStream(true);
    try {
      await onConnectTikTok(usernameInput.trim(), activeMethod);
    } finally {
      setSubmittingStream(false);
    }
  };

  const handleDiagnose = async () => {
    if (!onRunDiagnostics) return;
    setDiagOpen(true);
    setDiagRunning(true);
    try {
      const result = await onRunDiagnostics(
        usernameInput.trim() || tiktok.username || tiktok.account?.username || '',
        true,
        activeMethod
      );
      if (result) {
        setDiagData(result);
        window.requestAnimationFrame(() => {
          diagSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    } finally {
      setDiagRunning(false);
    }
  };

  const handleRoomSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (cleaned) {
      onSwitchRoom(cleaned);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect TikTok Account, Live Stream, and Global Sync"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden"
    >
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div className="kentok-panel-active relative z-10 flex w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        {/* Sticky Modal Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#A855F7]/25">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C3AED]/30 border border-[#C084FC]/50 text-[#E9D5FF]">
              <Radio className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                TikTok Account &amp; LIVE Stream
              </h2>
              <p className="text-xs text-[#C084FC] leading-relaxed">
                Authorize via TikTok Login Kit or connect any eligible public TikTok LIVE room
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close TikTok connection modal"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 kentok-scrollbar flex flex-col gap-4">
          {/* Card 1: Direct TikTok Account Authorization */}
          <section
            data-testid="tiktok-account-card"
            className="rounded-xl border border-[#A855F7]/35 bg-[#080814] p-3.5 sm:p-4 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#C084FC] shrink-0" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#E9D5FF]">
                  TikTok Account
                </span>
              </div>

              <div
                data-testid="tiktok-account-status-badge"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${authStatusMeta.badgeClass}`}
              >
                <span className={`h-2 w-2 rounded-full shrink-0 ${authStatusMeta.dotClass}`} />
                <span>{authStatusMeta.label}</span>
              </div>
            </div>

            {effectiveAuthStatus === 'connected' && tiktok.account ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-950/20 p-3 min-w-0">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {tiktok.account.avatarUrl && !avatarFailed ? (
                      <img
                        src={tiktok.account.avatarUrl}
                        alt={tiktok.account.displayName}
                        onError={() => setAvatarFailed(true)}
                        className="h-11 w-11 rounded-full object-cover border border-emerald-400/50 shrink-0"
                      />
                    ) : (
                      <div className="h-11 w-11 rounded-full bg-[#7C3AED]/40 border border-emerald-400/50 flex items-center justify-center text-xs font-bold text-white shrink-0">
                        {getAccountInitials(tiktok.account.username || tiktok.account.displayName)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-sm text-white truncate">
                          {tiktok.account.displayName}
                        </span>
                        {tiktok.account.isVerified && (
                          <UserCheck
                            aria-label="Verified TikTok account"
                            className="h-3.5 w-3.5 text-sky-400 shrink-0"
                          />
                        )}
                      </div>
                      <div className="text-xs text-emerald-200/90 truncate">
                        {tiktok.account.username
                          ? `@${tiktok.account.username}`
                          : 'Verified TikTok account (username scope not granted)'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="tiktok-oauth-reconnect-btn"
                    onClick={() => void handleStartTikTokAuth()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#A855F7]/45 bg-[#16122B] px-3 py-2 text-xs font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white cursor-pointer flex-1 sm:flex-none"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reconnect</span>
                  </button>

                  <button
                    type="button"
                    data-testid="tiktok-oauth-disconnect-btn"
                    disabled={disconnectingAccount}
                    onClick={() => void handleDisconnectAccountClick()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-400/45 bg-red-950/45 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-900/60 disabled:opacity-50 cursor-pointer flex-1 sm:flex-none"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{disconnectingAccount ? 'Disconnecting...' : 'Disconnect account'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <p className="text-xs text-[#C4B5FD]/85 leading-relaxed">
                  Authorize directly with the official TikTok Login Kit app or browser consent screen.
                  KENTOK never asks for your TikTok password.
                </p>

                <button
                  type="button"
                  data-testid="tiktok-oauth-connect-btn"
                  disabled={effectiveAuthStatus === 'initiating' || effectiveAuthStatus === 'waiting'}
                  onClick={() => void handleStartTikTokAuth()}
                  className="kentok-btn-primary w-full rounded-xl px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer min-h-[42px]"
                >
                  {effectiveAuthStatus === 'initiating' ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>Connecting...</span>
                    </>
                  ) : effectiveAuthStatus === 'waiting' ? (
                    <>
                      <Smartphone className="h-4 w-4 animate-pulse" />
                      <span>Waiting for authorization...</span>
                    </>
                  ) : (
                    <>
                      <Smartphone className="h-4 w-4" />
                      <span>Connect with TikTok</span>
                    </>
                  )}
                </button>

                {popupBlocked && pendingAuthUrl && (
                  <div className="rounded-xl border border-sky-400/45 bg-sky-950/35 px-3 py-2.5 text-xs text-sky-100 flex flex-col gap-2">
                    <span>
                      Your browser blocked the popup window. Open TikTok authorization directly:
                    </span>
                    <a
                      href={pendingAuthUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300/45 bg-sky-600/30 px-3 py-2 text-xs font-bold text-white hover:bg-sky-600/50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open TikTok Authorization</span>
                    </a>
                  </div>
                )}

                {effectiveAuthError && (
                  <div
                    data-testid="tiktok-oauth-error-banner"
                    className="rounded-xl border border-red-500/50 bg-red-950/40 px-3 py-2.5 text-xs text-red-100 flex items-start gap-2 break-words"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                      <p>{effectiveAuthError}</p>
                      {!tiktok.oauthConfigured && (
                        <div className="rounded-lg border border-white/10 bg-black/45 p-2 text-[11px] text-[#E9D5FF] flex flex-col gap-1">
                          <span className="font-semibold text-white/90">
                            Callback URI to whitelist in TikTok Developer Portal:
                          </span>
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="font-mono-tabular truncate text-[10px] text-[#C4B5FD]">
                              {callbackUriDisplay}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText(callbackUriDisplay, 'callback')}
                              className="inline-flex items-center gap-1 rounded border border-[#A855F7]/40 bg-[#1B1433] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#7C3AED] shrink-0 cursor-pointer"
                            >
                              {copiedKey === 'callback' ? (
                                <Check className="h-2.5 w-2.5" />
                              ) : (
                                <Copy className="h-2.5 w-2.5" />
                              )}
                              <span>{copiedKey === 'callback' ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Card 2: Connection Method Toggle + Separate LIVE Event Stream */}
          <form
            onSubmit={handleConnectSubmit}
            className="rounded-xl border border-[#A855F7]/30 bg-[#080812] p-3.5 sm:p-4 flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#E9D5FF]">
                  Connection Method
                </span>
                <span className="text-[10px] text-[#C4B5FD]/80">
                  Account login &amp; LIVE stream are independent
                </span>
              </div>

              <div
                role="group"
                aria-label="TikTok LIVE event provider method"
                className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#A855F7]/30 bg-[#05050A] p-1"
              >
                <button
                  type="button"
                  data-testid="tiktok-method-direct-btn"
                  aria-pressed={activeMethod === 'direct'}
                  onClick={() => void onSelectConnectionMethod?.('direct')}
                  className={`rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    activeMethod === 'direct'
                      ? 'bg-[#7C3AED] text-white shadow-sm'
                      : 'text-[#C4B5FD] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  Direct to TikTok
                </button>
                <button
                  type="button"
                  data-testid="tiktok-method-eulerstream-btn"
                  aria-pressed={activeMethod === 'eulerstream'}
                  onClick={() => void onSelectConnectionMethod?.('eulerstream')}
                  className={`rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    activeMethod === 'eulerstream'
                      ? 'bg-[#7C3AED] text-white shadow-sm'
                      : 'text-[#C4B5FD] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  EulerStream
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="tiktok-username-input" className="text-xs font-semibold text-[#E9D5FF]">
                Creator @username, Profile URL, LIVE URL, or Room ID
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="tiktok-username-input"
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="@creator, https://www.tiktok.com/@creator/live, or Room ID"
                  className="min-w-0 w-full sm:flex-1 rounded-xl border border-[#A855F7]/40 bg-[#05050B] px-3.5 py-2.5 text-sm text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isStreamBusy || !usernameInput.trim()}
                  data-testid="tiktok-modal-connect-btn"
                  className="kentok-btn-primary rounded-xl px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer min-h-[42px]"
                >
                  {tiktok.status === 'resolving'
                    ? 'Resolving...'
                    : isStreamBusy
                      ? 'Connecting...'
                      : 'Connect LIVE'}
                </button>
              </div>
            </div>

            {/* Real-time LIVE Stream Telemetry */}
            <div
              data-testid="tiktok-telemetry-card"
              className="rounded-xl border border-white/10 bg-[#05050B] p-3 flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  data-testid="tiktok-status-badge"
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-bold ${streamStatusMeta.badgeClass}`}
                >
                  <span className={`h-2 w-2 rounded-full shrink-0 ${streamStatusMeta.dotClass}`} />
                  <span>{streamStatusMeta.label}</span>
                  {tiktok.status === 'reconnecting' && (tiktok.reconnectAttempt ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[11px] opacity-90">
                      ({tiktok.reconnectAttempt}/4)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {onRunDiagnostics && (
                    <button
                      type="button"
                      data-testid="tiktok-run-diagnostics-btn"
                      onClick={() => void handleDiagnose()}
                      disabled={diagRunning}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#A855F7]/40 bg-[#141026] px-2.5 py-1 text-[11px] font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white disabled:opacity-50 cursor-pointer"
                    >
                      {diagRunning ? (
                        <RefreshCw className="h-3 w-3 animate-spin" />
                      ) : (
                        <Stethoscope className="h-3 w-3" />
                      )}
                      <span>{diagRunning ? 'Checking...' : 'Run Diagnostics'}</span>
                    </button>
                  )}

                  {canDisconnectStream && (
                    <button
                      type="button"
                      data-testid="tiktok-disconnect-btn"
                      onClick={() => void onDisconnectTikTok()}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-400/50 bg-red-950/50 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-900/60 shrink-0 cursor-pointer"
                    >
                      <Unplug className="h-3 w-3" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>
              </div>

              {tiktok.error && (
                <div
                  data-testid="tiktok-error-banner"
                  className={`rounded-xl border px-3 py-2.5 text-xs break-words flex items-start gap-2 ${
                    tiktok.status === 'offline'
                      ? 'border-orange-500/50 bg-orange-950/35 text-orange-100'
                      : tiktok.status === 'reconnecting'
                        ? 'border-amber-500/50 bg-amber-950/35 text-amber-100'
                        : 'border-red-500/50 bg-red-950/40 text-red-100'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    {tiktok.errorCode && (
                      <div className="font-mono-tabular text-[10px] font-bold uppercase tracking-wider opacity-85 mb-0.5">
                        {tiktok.errorCode}
                      </div>
                    )}
                    <p>{tiktok.error}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px]">
                <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[#C4B5FD]/70">
                    <span>Creator</span>
                    {tiktok.creatorRegion && (
                      <span
                        data-testid="tiktok-creator-region"
                        className="font-mono-tabular text-[10px] font-bold text-[#E9D5FF]"
                      >
                        {tiktok.creatorRegion}
                      </span>
                    )}
                  </div>
                  <div className="font-semibold text-white truncate">
                    {tiktok.username ? `@${tiktok.username.replace(/^@+/, '')}` : '—'}
                  </div>
                  {tiktok.creatorDisplayName && tiktok.creatorDisplayName !== tiktok.username && (
                    <div className="text-[10px] text-[#C4B5FD]/75 truncate">
                      {tiktok.creatorDisplayName}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 min-w-0">
                  <div className="text-[#C4B5FD]/70">Room ID</div>
                  <div
                    data-testid="tiktok-room-id-value"
                    title={tiktok.roomId ?? undefined}
                    className="font-mono-tabular font-semibold text-white truncate"
                  >
                    {tiktok.roomId || '—'}
                  </div>
                  {tiktok.resolutionSource && tiktok.resolutionSource !== 'none' && (
                    <div className="text-[10px] text-[#C4B5FD]/70 truncate">
                      via {tiktok.resolutionSource}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 min-w-0">
                  <div className="flex items-center gap-1 text-[#C4B5FD]/70">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>Duration</span>
                  </div>
                  <div
                    data-testid="tiktok-duration-value"
                    className="font-mono-tabular font-semibold text-white"
                  >
                    {tiktok.status === 'connected'
                      ? formatDurationFromIso(tiktok.connectedAtIso, nowMs)
                      : '00:00'}
                  </div>
                </div>

                <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 min-w-0">
                  <div className="flex items-center gap-1 text-[#C4B5FD]/70">
                    <Activity className="h-3 w-3 shrink-0" />
                    <span>Events</span>
                  </div>
                  <div
                    data-testid="tiktok-events-count"
                    className="font-mono-tabular font-semibold text-white flex items-center justify-between gap-1"
                  >
                    <span>{(tiktok.receivedEventsCount ?? 0).toLocaleString('en-US')}</span>
                    {tiktok.status === 'connected' && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300">
                        <Users className="h-2.5 w-2.5" />
                        {tiktok.viewerCount.toLocaleString('en-US')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {tiktok.roomTitle && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] min-w-0">
                  <span className="text-[#C4B5FD]/75 shrink-0">LIVE Title:</span>
                  <span className="text-white/90 truncate flex-1 text-right">{tiktok.roomTitle}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] min-w-0">
                <span className="text-[#C4B5FD]/75 shrink-0">Last Event:</span>
                <span
                  data-testid="tiktok-last-event"
                  className="text-white/95 truncate flex-1 text-right"
                >
                  {tiktok.lastEventSummary || 'No stream events received yet'}
                  {tiktok.lastEventAt ? ` · ${tiktok.lastEventAt}` : ''}
                </span>
              </div>

              <div
                data-testid="tiktok-provider-note"
                className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10px] text-[#C4B5FD]/75"
              >
                <span>
                  Method:{' '}
                  <strong className="text-white/90">
                    {activeMethod === 'eulerstream'
                      ? tiktok.signingKeyConfigured
                        ? 'EulerStream (Server API Key)'
                        : 'EulerStream (Public Pool)'
                      : 'Direct to TikTok Webcast'}
                  </strong>
                </span>
                <span>Global public rooms · Unicode ready</span>
              </div>
            </div>

            {/* Collapsible 7-Stage Connection Pipeline Diagnostics */}
            {stages.length > 0 && (
              <div
                ref={diagSectionRef}
                className="rounded-xl border border-[#A855F7]/25 bg-[#07070E] overflow-hidden"
              >
                <button
                  type="button"
                  data-testid="tiktok-diagnostics-toggle-btn"
                  onClick={() => setDiagOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#E9D5FF] hover:bg-[#130F24] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Stethoscope className="h-3.5 w-3.5 text-[#C084FC]" />
                    <span>Connection Pipeline Diagnostics ({stages.length} stages)</span>
                  </span>
                  {diagOpen ? (
                    <ChevronUp className="h-4 w-4 text-[#C084FC]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#C084FC]" />
                  )}
                </button>

                {diagOpen && (
                  <div
                    data-testid="tiktok-diagnostics-list"
                    className="border-t border-[#A855F7]/20 px-3 py-2.5 flex flex-col gap-1.5 max-h-60 overflow-y-auto kentok-scrollbar"
                  >
                    {diagData && (
                      <div className="text-[11px] text-[#C4B5FD]/80 pb-1 flex items-center justify-between gap-2">
                        <span>
                          Method:{' '}
                          <strong className="text-white">
                            {activeMethod === 'eulerstream' ? 'EulerStream' : 'Direct to TikTok'}
                          </strong>
                        </span>
                        <span>
                          Signing Key:{' '}
                          <strong className="text-white">
                            {diagData.signingKeyConfigured ? 'Configured' : 'Public mode'}
                          </strong>
                        </span>
                      </div>
                    )}
                    {stages.map((stage) => (
                      <div
                        key={stage.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-white">
                            <span className="font-mono-tabular text-[#C084FC] mr-1.5">
                              #{String(stage.stageNumber).padStart(2, '0')}
                            </span>
                            {stage.label}
                          </div>
                          <div className="text-[#C4B5FD]/80 break-words mt-0.5">{stage.detail}</div>
                        </div>
                        <div className="flex flex-col items-end gap-0.5 shrink-0">
                          <span
                            className={`rounded border px-1.5 py-0.2 font-mono-tabular text-[10px] font-bold uppercase ${DIAG_STATUS_CLASS[stage.status]}`}
                          >
                            {stage.status}
                          </span>
                          {typeof stage.durationMs === 'number' && (
                            <span className="font-mono-tabular text-[10px] text-slate-400">
                              {stage.durationMs}ms
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Global Room & OBS Overlay Sharing */}
          <div className="pt-2 border-t border-[#A855F7]/20 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#E9D5FF]">
                <Globe className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                <span>{accessRole === 'owner' ? 'Global Multi-Device Sync' : 'Isolated Auction Session'}</span>
              </span>
              <span className={wsConnected ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                {wsConnected ? 'Live Server Synced' : 'Reconnecting...'}
              </span>
            </div>

            {accessRole === 'owner' ? (
              <form onSubmit={handleRoomSubmit} className="flex items-center gap-2">
                <label htmlFor="global-room-id" className="text-xs text-[#C4B5FD]/80 shrink-0">
                  Room ID
                </label>
                <input
                  id="global-room-id"
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  placeholder="main"
                  className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-[#A855F7]/35 bg-[#07070E] px-3 py-2 text-xs text-white focus:border-[#C084FC] focus:outline-none"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-xl border border-[#A855F7]/45 bg-[#151129] px-3 py-2 text-xs font-semibold text-[#E9D5FF] hover:bg-[#7C3AED] hover:text-white whitespace-nowrap cursor-pointer"
                >
                  Join Room
                </button>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#A855F7]/25 bg-[#07070E] px-3 py-2 text-xs">
                <span className="text-[#C4B5FD]/80">Session ID</span>
                <span className="font-mono-tabular font-semibold text-white truncate">{roomId}</span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#A855F7]/25 bg-[#07070E] px-3 py-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <Link2 className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                  <span className="font-mono-tabular text-[11px] text-[#E9D5FF] truncate">{globalRoomUrl}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyText(globalRoomUrl, 'room')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1B1433] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7C3AED] shrink-0 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'room' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedKey === 'room' ? 'Copied' : 'Copy Site'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#A855F7]/25 bg-[#07070E] px-3 py-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <ExternalLink className="h-3.5 w-3.5 text-[#C084FC] shrink-0" />
                  <span className="font-mono-tabular text-[11px] text-[#E9D5FF] truncate">{overlayUrlPreview}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyOverlay()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1B1433] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7C3AED] shrink-0 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'overlay' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedKey === 'overlay' ? 'Copied' : 'Copy OBS'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
