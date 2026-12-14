import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { AddSlotModal } from './components/AddSlotModal';
import { AuctionSlotsPanel } from './components/AuctionSlotsPanel';
import { BlockedUsersModal } from './components/BlockedUsersModal';
import { CommandSetupModal } from './components/CommandSetupModal';
import { ConnectTikTokModal, type TikTokDiagnoseResponse } from './components/ConnectTikTokModal';
import { LiveBidStageCard } from './components/LiveBidStageCard';
import { LiveCommentsPanel } from './components/LiveCommentsPanel';
import { OwnerDeviceMonitor } from './components/OwnerDeviceMonitor';
import { OwnerKeyManager } from './components/OwnerKeyManager';
import { SettingsView } from './components/SettingsView';
import { SidebarNav } from './components/SidebarNav';
import { ThemeMediaModal } from './components/ThemeMediaModal';
import { TopHeader } from './components/TopHeader';
import { VouchesModal } from './components/VouchesModal';
import { WinnerPanel } from './components/WinnerPanel';
import { WinnersLedgerView } from './components/WinnersLedgerView';
import {
  DEFAULT_SETTINGS,
  INITIAL_COMMENTS,
  INITIAL_SLOTS,
  INITIAL_VOUCHES,
  INITIAL_WINNERS,
} from './data/seedData';
import type {
  AccessKeyDuration,
  AccessKeyRecord,
  AccessStatus,
  BlockedDeviceRecord,
  CommentFilter,
  NavSection,
  RoomStateSnapshot,
  SecurityEventRecord,
  StreamSettings,
  TikTokAuthStatus,
  TikTokAuthorizedAccount,
  TikTokConnectionMethod,
  TikTokDiagnosticStage,
  TrackedDeviceRecord,
} from './types/auction';
import {
  buildWinnerCsv,
  getNextQueuedSlotId,
  THANK_YOU_VOUCH_MESSAGES,
} from './utils/auctionLogic';

const DURATION_PRESETS = [30, 60, 90, 120, 180];
const SNIPE_PRESETS = [0, 5, 10, 15, 20, 30];
const DEVICE_LOCK_REF_STORAGE = 'kentok_device_lock_ref_v1';
const SESSION_TOKEN_STORAGE = 'kentok_session_token_v1';

function readStoredSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(SESSION_TOKEN_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

function saveStoredSessionToken(token?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = (token ?? '').trim();
    if (trimmed) {
      localStorage.setItem(SESSION_TOKEN_STORAGE, trimmed);
    } else {
      localStorage.removeItem(SESSION_TOKEN_STORAGE);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearStoredSessionToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(SESSION_TOKEN_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

function readStoredBlockedRef(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(DEVICE_LOCK_REF_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

function saveStoredBlockedRef(ref?: string | null): void {
  if (typeof window === 'undefined' || !ref) return;
  try {
    localStorage.setItem(DEVICE_LOCK_REF_STORAGE, ref);
  } catch {
    // Ignore storage errors
  }
}

function clearStoredBlockedRef(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(DEVICE_LOCK_REF_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

function readUrlParams(): {
  roomId: string;
  overlayMode: boolean;
  initialKey: string;
  initialOverlayToken: string;
} {
  if (typeof window === 'undefined') {
    return { roomId: 'main', overlayMode: false, initialKey: '', initialOverlayToken: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawRoom = params.get('room') ?? 'main';
  const roomId = rawRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'main';
  const overlayMode = params.get('overlay') === '1' || params.get('overlay') === 'true';
  const initialKey = (params.get('key') ?? '').trim();
  const initialOverlayToken = (params.get('overlayToken') ?? '').trim();

  if (initialKey || initialOverlayToken || params.has('owner')) {
    const cleanedUrl = new URL(window.location.href);
    cleanedUrl.searchParams.delete('key');
    cleanedUrl.searchParams.delete('overlayToken');
    cleanedUrl.searchParams.delete('owner');
    window.history.replaceState({}, '', cleanedUrl.toString());
  }

  return { roomId, overlayMode, initialKey, initialOverlayToken };
}

function createInitialRoomSnapshot(roomId: string): RoomStateSnapshot {
  return {
    roomId,
    slots: INITIAL_SLOTS,
    activeSlotId: INITIAL_SLOTS[0].id,
    comments: INITIAL_COMMENTS,
    winners: INITIAL_WINNERS,
    vouches: INITIAL_VOUCHES,
    blockedUsers: [],
    settings: DEFAULT_SETTINGS,
    secondsLeft: INITIAL_SLOTS[0].durationSeconds,
    timerRunning: false,
    snipeActive: false,
    snipeCount: 0,
    activeSnipeDelaySeconds: null,
    tieActive: false,
    tiePendingSeconds: 0,
    tieAmount: 0,
    tieBidders: [],
    lastGiftBonus: null,
    lastQualifyingGift: null,
    thankYouMessage: THANK_YOU_VOUCH_MESSAGES[0],
    tiktok: {
      status: 'disconnected',
      username: '',
      creatorDisplayName: null,
      creatorRegion: null,
      roomTitle: null,
      roomId: null,
      viewerCount: 0,
      error: null,
      errorCode: null,
      connectedAt: null,
      connectedAtIso: null,
      lastEventAt: null,
      lastEventSummary: null,
      receivedEventsCount: 0,
      reconnectAttempt: 0,
      signingKeyConfigured: false,
      resolutionSource: null,
      diagnostics: [],
      accountAuthStatus: 'disconnected',
      accountAuthError: null,
      account: null,
      connectionMethod: 'direct',
      oauthConfigured: false,
      callbackUri: '',
    },
  };
}

export default function App() {
  const initialParams = useMemo(() => readUrlParams(), []);
  const [roomId, setRoomId] = useState<string>(initialParams.roomId);
  const [overlayMode, setOverlayMode] = useState<boolean>(initialParams.overlayMode);
  const [sessionToken, setSessionToken] = useState<string>(() =>
    initialParams.overlayMode && initialParams.initialOverlayToken ? '' : readStoredSessionToken()
  );
  const [accessStatus, setAccessStatus] = useState<AccessStatus>({
    keylessEnabled: false,
    role: 'locked',
    deviceBlocked: false,
    ownerSetupRequired: false,
    envOwnerConfigured: false,
    keyInfo: null,
  });
  const [authBootstrapping, setAuthBootstrapping] = useState<boolean>(true);
  const [ownerKeys, setOwnerKeys] = useState<AccessKeyRecord[]>([]);
  const [ownerKeysLoading, setOwnerKeysLoading] = useState(false);
  const [ownerKeysError, setOwnerKeysError] = useState<string | null>(null);
  const [currentDeviceHash, setCurrentDeviceHash] = useState<string>('');
  const [trackedDevices, setTrackedDevices] = useState<TrackedDeviceRecord[]>([]);
  const [blockedDevices, setBlockedDevices] = useState<BlockedDeviceRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [accessInput, setAccessInput] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [setupModeOverride, setSetupModeOverride] = useState<'setup' | 'unlock'>('setup');
  const [accessError, setAccessError] = useState<string | null>(null);
  const [accessChecking, setAccessChecking] = useState(false);
  const [overlayUrlCopied, setOverlayUrlCopied] = useState(false);

  const isOwnerMode = !overlayMode && accessStatus.role === 'owner';
  const canControl = accessStatus.role === 'owner' || accessStatus.role === 'key';
  const canViewCurrentMode = overlayMode
    ? accessStatus.role === 'owner' || accessStatus.role === 'key' || accessStatus.role === 'overlay'
    : canControl;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('kentok-overlay-bg', overlayMode && canViewCurrentMode);
  }, [overlayMode, canViewCurrentMode]);

  const [roomState, setRoomState] = useState<RoomStateSnapshot>(() =>
    createInitialRoomSnapshot(initialParams.roomId)
  );
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [commentFilter, setCommentFilter] = useState<CommentFilter>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addSlotOpen, setAddSlotOpen] = useState(false);
  const [connectTikTokOpen, setConnectTikTokOpen] = useState(false);
  const [commandModalOpen, setCommandModalOpen] = useState(false);
  const [themeMediaModalOpen, setThemeMediaModalOpen] = useState(false);
  const [vouchesModalOpen, setVouchesModalOpen] = useState(false);
  const [blockedUsersModalOpen, setBlockedUsersModalOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const bootstrapDoneRef = useRef(false);

  // Sync URL query params cleanly via SPA history
  const updateUrl = useCallback((nextRoomId: string, nextOverlay: boolean, pushHistory = false) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', nextRoomId);
    if (nextOverlay) {
      url.searchParams.set('overlay', '1');
    } else {
      url.searchParams.delete('overlay');
    }
    if (pushHistory) {
      window.history.pushState({ roomId: nextRoomId, overlayMode: nextOverlay }, '', url.toString());
    } else {
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const authHeaders = useCallback(
    (tokenOverride?: string, includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'kentok',
      };
      if (includeJson) headers['Content-Type'] = 'application/json';
      const tok =
        tokenOverride !== undefined
          ? tokenOverride
          : sessionToken || (overlayMode ? '' : readStoredSessionToken());
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const banRef = readStoredBlockedRef();
      if (banRef) headers['X-Kentok-Device-Ref'] = banRef;
      return headers;
    },
    [overlayMode, sessionToken]
  );

  const refreshAccessStatus = useCallback(
    async (tokenOverride?: string) => {
      try {
        const res = await fetch(
          `/api/access/status?room=${encodeURIComponent(roomId)}${overlayMode ? '&overlay=1' : ''}`,
          {
            credentials: 'same-origin',
            headers: authHeaders(tokenOverride),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as AccessStatus;
          if (data.deviceBlocked) {
            if (data.blockedRef) saveStoredBlockedRef(data.blockedRef);
            clearStoredSessionToken();
            setSessionToken('');
          } else {
            clearStoredBlockedRef();
            if (data.role === 'locked' && !overlayMode) {
              clearStoredSessionToken();
              setSessionToken('');
            }
          }
          setAccessStatus(data);
          if (!overlayMode) {
            if (data.role === 'key' && data.assignedRoomId && data.assignedRoomId !== roomId) {
              setRoomId(data.assignedRoomId);
              updateUrl(data.assignedRoomId, false);
            } else if (data.role === 'owner' && roomId !== 'main' && !roomId.startsWith('owner-')) {
              setRoomId('main');
              updateUrl('main', false);
            }
          }
          return data;
        }
      } catch {
        // Ignore transient access status errors
      }
      return null;
    },
    [authHeaders, overlayMode, roomId, updateUrl]
  );

  const fetchOwnerKeys = useCallback(
    async (tokenOverride?: string) => {
      setOwnerKeysLoading(true);
      setOwnerKeysError(null);
      try {
        const res = await fetch('/api/owner/keys', {
          credentials: 'same-origin',
          headers: authHeaders(tokenOverride),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { keylessEnabled: boolean; keys: AccessKeyRecord[] };
        setOwnerKeys(data.keys ?? []);
        setAccessStatus((prev) => ({ ...prev, keylessEnabled: false }));
      } catch {
        setOwnerKeysError('Failed to load access keys.');
      } finally {
        setOwnerKeysLoading(false);
      }
    },
    [authHeaders]
  );

  const applyDevicesResponse = useCallback(
    (data: {
      currentDeviceHash?: string;
      devices?: TrackedDeviceRecord[];
      blockedDevices?: BlockedDeviceRecord[];
      securityEvents?: SecurityEventRecord[];
    }) => {
      if (data.currentDeviceHash) setCurrentDeviceHash(data.currentDeviceHash);
      setTrackedDevices(data.devices ?? []);
      setBlockedDevices(data.blockedDevices ?? []);
      setSecurityEvents(data.securityEvents ?? []);
    },
    []
  );

  const fetchOwnerDevices = useCallback(
    async (tokenOverride?: string) => {
      setDevicesLoading(true);
      setDevicesError(null);
      try {
        const res = await fetch('/api/owner/devices', {
          credentials: 'same-origin',
          headers: authHeaders(tokenOverride),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          currentDeviceHash?: string;
          devices?: TrackedDeviceRecord[];
          blockedDevices?: BlockedDeviceRecord[];
          securityEvents?: SecurityEventRecord[];
        };
        applyDevicesResponse(data);
      } catch {
        setDevicesError('Failed to load device monitor.');
      } finally {
        setDevicesLoading(false);
      }
    },
    [applyDevicesResponse, authHeaders]
  );

  const handleUnlockAccess = useCallback(
    async (passcode: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = passcode.trim();
      if (!trimmed) return { ok: false, error: 'Enter a key or owner password.' };
      try {
        const banRef = readStoredBlockedRef();
        const res = await fetch('/api/access/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'kentok',
            ...(banRef ? { 'X-Kentok-Device-Ref': banRef } : {}),
          },
          body: JSON.stringify({ key: trimmed }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          assignedRoomId?: string;
          error?: string;
          blocked?: boolean;
          blockedRef?: string;
          role?: AccessStatus['role'];
          deviceBlocked?: boolean;
          ownerSetupRequired?: boolean;
          envOwnerConfigured?: boolean;
          keyInfo?: AccessStatus['keyInfo'];
        };
        if (data.blocked || data.deviceBlocked) {
          if (data.blockedRef) saveStoredBlockedRef(data.blockedRef);
          clearStoredSessionToken();
          setSessionToken('');
          setAccessStatus((prev) => ({
            ...prev,
            role: 'locked',
            assignedRoomId: undefined,
            deviceBlocked: true,
            ownerSetupRequired: false,
            keyInfo: null,
          }));
          return { ok: false, error: data.error ?? 'Access permanently denied for this device.' };
        }
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error ?? 'Invalid access key.' };
        }

        const nextRole = data.role ?? 'key';
        const nextRoom =
          nextRole === 'owner'
            ? (data.assignedRoomId && (data.assignedRoomId === 'main' || data.assignedRoomId.startsWith('owner-'))
                ? data.assignedRoomId
                : 'main')
            : (data.assignedRoomId || roomId);

        const issuedToken = typeof data.token === 'string' ? data.token.trim() : '';
        if (issuedToken) {
          saveStoredSessionToken(issuedToken);
        }
        setSessionToken(issuedToken);
        setAccessStatus({
          keylessEnabled: false,
          role: nextRole,
          assignedRoomId: nextRoom,
          deviceBlocked: false,
          ownerSetupRequired: data.ownerSetupRequired ?? false,
          envOwnerConfigured: data.envOwnerConfigured ?? false,
          keyInfo: data.keyInfo ?? null,
        });
        if (nextRoom && nextRoom !== roomId) {
          setRoomId(nextRoom);
          updateUrl(nextRoom, overlayMode);
        } else if (wsRef.current) {
          wsRef.current.close();
        }
        if (nextRole === 'owner') {
          void fetchOwnerKeys(issuedToken);
          void fetchOwnerDevices(issuedToken);
        }
        setAccessError(null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Connection failed while checking key.' };
      }
    },
    [fetchOwnerDevices, fetchOwnerKeys, overlayMode, roomId, updateUrl]
  );

  const handleSetupOwnerPassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = password.trim();
      if (trimmed.length < 8) {
        return { ok: false, error: 'Owner password must be at least 8 characters.' };
      }
      try {
        const res = await fetch('/api/access/setup', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'kentok',
          },
          body: JSON.stringify({ password: trimmed }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          assignedRoomId?: string;
          error?: string;
          blocked?: boolean;
          role?: AccessStatus['role'];
          ownerSetupRequired?: boolean;
          envOwnerConfigured?: boolean;
        };
        if (data.blocked) {
          clearStoredSessionToken();
          setSessionToken('');
          setAccessStatus((prev) => ({
            ...prev,
            role: 'locked',
            assignedRoomId: undefined,
            deviceBlocked: true,
            ownerSetupRequired: false,
          }));
          return { ok: false, error: data.error ?? 'Access permanently denied for this device.' };
        }
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error ?? 'Could not configure owner password.' };
        }
        const nextRoom = data.assignedRoomId || 'main';
        const issuedToken = typeof data.token === 'string' ? data.token.trim() : '';
        if (issuedToken) {
          saveStoredSessionToken(issuedToken);
        }
        setSessionToken(issuedToken);
        setAccessStatus({
          keylessEnabled: false,
          role: 'owner',
          assignedRoomId: nextRoom,
          deviceBlocked: false,
          ownerSetupRequired: false,
          envOwnerConfigured: false,
          keyInfo: null,
        });
        if (nextRoom !== roomId) {
          setRoomId(nextRoom);
          updateUrl(nextRoom, overlayMode);
        } else if (wsRef.current) {
          wsRef.current.close();
        }
        void fetchOwnerKeys(issuedToken);
        void fetchOwnerDevices(issuedToken);
        setAccessError(null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Connection failed during setup.' };
      }
    },
    [fetchOwnerDevices, fetchOwnerKeys, overlayMode, roomId, updateUrl]
  );

  const handleChangeOwnerPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/owner/password', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders(undefined, true),
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error ?? 'Failed to update password.' };
        }
        const nextToken = typeof data.token === 'string' ? data.token.trim() : '';
        if (nextToken) {
          saveStoredSessionToken(nextToken);
        } else {
          clearStoredSessionToken();
        }
        setSessionToken(nextToken);
        if (wsRef.current) {
          wsRef.current.close();
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while updating password.' };
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    if (bootstrapDoneRef.current) return;
    bootstrapDoneRef.current = true;

    const init = async () => {
      try {
        if (initialParams.overlayMode && initialParams.initialOverlayToken) {
          const res = await fetch('/api/access/verify-overlay', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'kentok',
            },
            body: JSON.stringify({
              overlayToken: initialParams.initialOverlayToken,
              roomId: initialParams.roomId,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { ok?: boolean; token?: string; roomId?: string };
            if (data.ok && data.token) {
              setSessionToken(data.token);
              setAccessStatus({
                keylessEnabled: false,
                role: 'overlay',
                assignedRoomId: data.roomId ?? initialParams.roomId,
                ownerSetupRequired: false,
                envOwnerConfigured: false,
                keyInfo: null,
              });
              return;
            }
          }
        }

        if (initialParams.initialKey) {
          const unlocked = await handleUnlockAccess(initialParams.initialKey);
          if (unlocked.ok) return;
          if (unlocked.error) setAccessError(unlocked.error);
        }

        const storedToken = readStoredSessionToken();
        const status = await refreshAccessStatus(storedToken);
        if (status?.role === 'owner') {
          void fetchOwnerKeys(storedToken);
          void fetchOwnerDevices(storedToken);
        }
      } finally {
        setAuthBootstrapping(false);
      }
    };

    void init();
  }, [fetchOwnerDevices, fetchOwnerKeys, handleUnlockAccess, initialParams, refreshAccessStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const nextOverlay = params.get('overlay') === '1' || params.get('overlay') === 'true';
      setOverlayMode(nextOverlay);
      const rawRoom = params.get('room');
      if (rawRoom) {
        const cleanRoom = rawRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'main';
        setRoomId(cleanRoom);
      }
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !overlayMode) {
        void refreshAccessStatus(readStoredSessionToken());
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [overlayMode, refreshAccessStatus]);

  const handleLockOwnerMode = useCallback(() => {
    const activeToken = sessionToken || readStoredSessionToken();
    void fetch('/api/access/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'kentok',
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      },
    }).catch(() => {});
    clearStoredSessionToken();
    setSessionToken('');
    setOwnerKeys([]);
    setTrackedDevices([]);
    setBlockedDevices([]);
    setSecurityEvents([]);
    setAccessStatus((prev) => ({
      ...prev,
      role: 'locked',
      assignedRoomId: undefined,
      keyInfo: null,
    }));
    setRoomId('main');
    updateUrl('main', false);
    setRoomState(createInitialRoomSnapshot('main'));
    if (wsRef.current) {
      wsRef.current.close();
    }
  }, [sessionToken, updateUrl]);

  const handleGenerateKey = useCallback(
    async (
      duration: AccessKeyDuration,
      label: string,
      customCode: string,
      maxDevices: number | null,
      trialLimit: number | null
    ) => {
      setOwnerKeysError(null);
      const res = await fetch('/api/owner/keys/generate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ duration, label, customCode, maxDevices, trialLimit }),
      });
      if (!res.ok) {
        setOwnerKeysError('Failed to generate access key.');
        return;
      }
      const data = (await res.json()) as { keys: AccessKeyRecord[]; keylessEnabled: boolean };
      setOwnerKeys(data.keys ?? []);
      setAccessStatus((prev) => ({ ...prev, keylessEnabled: false }));
    },
    [authHeaders]
  );

  const handleResetKeyDevices = useCallback(
    async (id: string) => {
      setOwnerKeysError(null);
      const res = await fetch('/api/owner/keys/reset-devices', {
        method: 'POST',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        setOwnerKeysError('Failed to reset bound devices.');
        return;
      }
      const data = (await res.json()) as { keys: AccessKeyRecord[] };
      setOwnerKeys(data.keys ?? []);
    },
    [authHeaders]
  );

  const handleToggleRevokeKey = useCallback(
    async (id: string, revoked: boolean) => {
      setOwnerKeysError(null);
      const res = await fetch('/api/owner/keys/revoke', {
        method: 'POST',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ id, revoked }),
      });
      if (!res.ok) {
        setOwnerKeysError('Failed to update key status.');
        return;
      }
      const data = (await res.json()) as { keys: AccessKeyRecord[] };
      setOwnerKeys(data.keys ?? []);
    },
    [authHeaders]
  );

  const handleDeleteKey = useCallback(
    async (id: string) => {
      setOwnerKeysError(null);
      const res = await fetch(`/api/owner/keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        setOwnerKeysError('Failed to delete key.');
        return;
      }
      const data = (await res.json()) as { keys: AccessKeyRecord[] };
      setOwnerKeys(data.keys ?? []);
    },
    [authHeaders]
  );

  const handleBlockDevice = useCallback(
    async (deviceHash: string, reason?: string) => {
      setDevicesError(null);
      const res = await fetch('/api/owner/devices/block', {
        method: 'POST',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ deviceHash, reason }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setDevicesError(err?.error ?? 'Failed to block device.');
        return;
      }
      const data = (await res.json()) as {
        currentDeviceHash?: string;
        devices?: TrackedDeviceRecord[];
        blockedDevices?: BlockedDeviceRecord[];
        securityEvents?: SecurityEventRecord[];
      };
      applyDevicesResponse(data);
    },
    [applyDevicesResponse, authHeaders]
  );

  const handleUnblockDevice = useCallback(
    async (deviceHash: string) => {
      setDevicesError(null);
      const res = await fetch('/api/owner/devices/unblock', {
        method: 'POST',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ deviceHash }),
      });
      if (!res.ok) {
        setDevicesError('Failed to unblock device.');
        return;
      }
      const data = (await res.json()) as {
        currentDeviceHash?: string;
        devices?: TrackedDeviceRecord[];
        blockedDevices?: BlockedDeviceRecord[];
        securityEvents?: SecurityEventRecord[];
      };
      applyDevicesResponse(data);
    },
    [applyDevicesResponse, authHeaders]
  );

  const handleBanSuspects = useCallback(async () => {
    setDevicesError(null);
    const res = await fetch('/api/owner/devices/ban-suspects', {
      method: 'POST',
      headers: authHeaders(undefined, true),
    });
    if (!res.ok) {
      setDevicesError('Failed to block suspect devices.');
      return;
    }
    const data = (await res.json()) as {
      currentDeviceHash?: string;
      devices?: TrackedDeviceRecord[];
      blockedDevices?: BlockedDeviceRecord[];
      securityEvents?: SecurityEventRecord[];
    };
    applyDevicesResponse(data);
  }, [applyDevicesResponse, authHeaders]);

  const handleClearAlerts = useCallback(async () => {
    setDevicesError(null);
    const res = await fetch('/api/owner/devices/clear-alerts', {
      method: 'POST',
      headers: authHeaders(undefined, true),
    });
    if (!res.ok) {
      setDevicesError('Failed to clear security alerts.');
      return;
    }
    const data = (await res.json()) as {
      currentDeviceHash?: string;
      devices?: TrackedDeviceRecord[];
      blockedDevices?: BlockedDeviceRecord[];
      securityEvents?: SecurityEventRecord[];
    };
    applyDevicesResponse(data);
  }, [applyDevicesResponse, authHeaders]);

  const authHeadersRef = useRef(authHeaders);
  authHeadersRef.current = authHeaders;
  const refreshAccessStatusRef = useRef(refreshAccessStatus);
  refreshAccessStatusRef.current = refreshAccessStatus;
  const sessionTokenRef = useRef(sessionToken);
  sessionTokenRef.current = sessionToken;

  // Connect to authoritative server WebSocket + initial REST fetch
  useEffect(() => {
    if (!canViewCurrentMode) {
      setWsConnected(false);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let active = true;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;
    let attempt = 0;

    fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
      credentials: 'same-origin',
      headers: authHeadersRef.current(),
    })
      .then(async (res) => {
        if (res.ok) return (await res.json()) as RoomStateSnapshot;
        if (res.status === 403) {
          const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
          if (errJson?.error) setAccessError(errJson.error);
          void refreshAccessStatusRef.current();
        }
        return null;
      })
      .then((data: RoomStateSnapshot | null) => {
        if (active && data && Array.isArray(data.slots)) {
          setRoomState(data);
        }
      })
      .catch(() => {});

    const connectWs = () => {
      if (!active) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(roomId)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        attempt = 0;
        setWsConnected(true);
        if (sessionTokenRef.current) {
          ws.send(JSON.stringify({ type: 'auth:sync', token: sessionTokenRef.current }));
        }
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(event.data)) as { type?: string; payload?: unknown };
          if (msg.type === 'pong') return;
          if (msg.type === 'state:sync' && msg.payload) {
            setRoomState(msg.payload as RoomStateSnapshot);
          } else if (msg.type === 'timer:tick' && msg.payload) {
            const tick = msg.payload as {
              secondsLeft: number;
              timerRunning: boolean;
              snipeActive: boolean;
              snipeCount: number;
              activeSnipeDelaySeconds?: number | null;
              tieActive?: boolean;
              tiePendingSeconds?: number;
            };
            setRoomState((prev) => ({
              ...prev,
              secondsLeft: tick.secondsLeft,
              timerRunning: tick.timerRunning,
              snipeActive: tick.snipeActive,
              snipeCount: tick.snipeCount,
              activeSnipeDelaySeconds:
                tick.activeSnipeDelaySeconds !== undefined
                  ? tick.activeSnipeDelaySeconds
                  : prev.activeSnipeDelaySeconds,
              tieActive: tick.tieActive ?? prev.tieActive,
              tiePendingSeconds: tick.tiePendingSeconds ?? prev.tiePendingSeconds,
            }));
          } else if (msg.type === 'tiktok:status' && msg.payload) {
            setRoomState((prev) => ({
              ...prev,
              tiktok: msg.payload as RoomStateSnapshot['tiktok'],
            }));
          } else if (msg.type === 'access:policy') {
            void refreshAccessStatusRef.current();
          } else if (msg.type === 'device:blocked') {
            const blockedRef =
              msg.payload && typeof msg.payload === 'object' && 'blockedRef' in msg.payload
                ? String((msg.payload as { blockedRef?: unknown }).blockedRef ?? '')
                : '';
            if (blockedRef) saveStoredBlockedRef(blockedRef);
            clearStoredSessionToken();
            setSessionToken('');
            setAccessStatus((prev) => ({
              ...prev,
              role: 'locked',
              assignedRoomId: undefined,
              deviceBlocked: true,
              ownerSetupRequired: false,
              keyInfo: null,
            }));
            setRoomState(createInitialRoomSnapshot(roomId));
          } else if (msg.type === 'access:denied') {
            const deniedErr =
              msg.payload && typeof msg.payload === 'object' && 'error' in msg.payload
                ? String((msg.payload as { error?: unknown }).error ?? '')
                : '';
            const lowerErr = deniedErr.toLowerCase();
            if (
              lowerErr.includes('device limit') ||
              lowerErr.includes('trial') ||
              lowerErr.includes('exhausted') ||
              lowerErr.includes('revoked') ||
              lowerErr.includes('expired')
            ) {
              setAccessError(deniedErr);
            }
            clearStoredSessionToken();
            setSessionToken('');
            setAccessStatus((prev) => ({
              ...prev,
              role: 'locked',
              assignedRoomId: undefined,
              keyInfo: null,
            }));
            setRoomState(createInitialRoomSnapshot(roomId));
            void refreshAccessStatusRef.current('');
          }
        } catch {
          // Ignore invalid WS messages
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = undefined;
        }
        if (!active) return;
        setWsConnected(false);
        wsRef.current = null;
        const delay = Math.min(6000, 800 * Math.pow(1.5, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const handleWakeReconnect = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const currentWs = wsRef.current;
      if (!currentWs || currentWs.readyState === WebSocket.CLOSED || currentWs.readyState === WebSocket.CLOSING) {
        if (reconnectTimer) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        attempt = 0;
        connectWs();
      } else if (currentWs.readyState === WebSocket.OPEN) {
        currentWs.send(JSON.stringify({ type: 'ping' }));
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleWakeReconnect);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleWakeReconnect);
    }

    connectWs();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleWakeReconnect);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleWakeReconnect);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [roomId, canViewCurrentMode, sessionToken]);

  const sendAction = useCallback(
    async (type: string, payload: Record<string, unknown> = {}) => {
      if (!canControl) {
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type,
            payload,
            ...(sessionToken ? { token: sessionToken } : {}),
          })
        );
        return;
      }
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/action`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders(undefined, true),
          body: JSON.stringify({ type, payload }),
        });
        if (res.ok) {
          const next = (await res.json()) as RoomStateSnapshot;
          setRoomState(next);
        } else if (res.status === 403) {
          const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
          if (errJson?.error) setAccessError(errJson.error);
          setRoomState(createInitialRoomSnapshot(roomId));
          void refreshAccessStatus();
        }
      } catch {
        // Network error handled by reconnect
      }
    },
    [roomId, sessionToken, canControl, authHeaders, refreshAccessStatus]
  );

  const handleConnectTikTok = async (username: string, method?: TikTokConnectionMethod) => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/tiktok/connect`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(undefined, true),
      body: JSON.stringify({ username, ...(method ? { method } : {}) }),
    });
    const data = (await res.json().catch(() => null)) as {
      state?: RoomStateSnapshot;
      tiktok?: RoomStateSnapshot['tiktok'];
      error?: string;
    } | null;
    if (data?.state) {
      setRoomState(data.state);
    } else if (data?.tiktok) {
      setRoomState((prev) => ({ ...prev, tiktok: data.tiktok! }));
    } else if (!res.ok && data?.error) {
      setRoomState((prev) => ({
        ...prev,
        tiktok: {
          ...prev.tiktok,
          status: 'error',
          error: data.error ?? 'Failed to connect TikTok Live.',
        },
      }));
    }
  };

  const handleDisconnectTikTok = async () => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/tiktok/disconnect`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(),
    });
    const data = (await res.json().catch(() => null)) as { state?: RoomStateSnapshot } | null;
    if (data?.state) {
      setRoomState(data.state);
    }
  };

  const handleRunTikTokDiagnostics = async (
    username: string,
    fresh = true,
    method?: TikTokConnectionMethod
  ): Promise<TikTokDiagnoseResponse | null> => {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/tiktok/diagnose`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(undefined, true),
        body: JSON.stringify({ username, fresh, ...(method ? { method } : {}) }),
      });
      const data = (await res.json().catch(() => null)) as TikTokDiagnoseResponse | null;
      if (data?.diagnostics) {
        setRoomState((prev) => ({
          ...prev,
          tiktok: {
            ...prev.tiktok,
            diagnostics: data.diagnostics,
          },
        }));
      }
      return data;
    } catch {
      return null;
    }
  };

  const handleRefreshTikTokAuthStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/auth/tiktok/status?roomId=${encodeURIComponent(roomId)}`, {
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        oauthConfigured?: boolean;
        callbackUri?: string;
        accountAuthStatus?: TikTokAuthStatus;
        accountAuthError?: string | null;
        account?: TikTokAuthorizedAccount | null;
        connectionMethod?: TikTokConnectionMethod;
        signingKeyConfigured?: boolean;
        diagnostics?: TikTokDiagnosticStage[];
      } | null;
      if (!res.ok || !data || data.ok === false) return null;
      setRoomState((prev) => ({
        ...prev,
        tiktok: {
          ...prev.tiktok,
          oauthConfigured: Boolean(data.oauthConfigured),
          callbackUri: data.callbackUri ?? prev.tiktok.callbackUri,
          accountAuthStatus: data.accountAuthStatus ?? prev.tiktok.accountAuthStatus,
          accountAuthError: data.accountAuthError ?? null,
          account: data.account ?? null,
          connectionMethod: data.connectionMethod ?? prev.tiktok.connectionMethod,
          signingKeyConfigured:
            typeof data.signingKeyConfigured === 'boolean'
              ? data.signingKeyConfigured
              : prev.tiktok.signingKeyConfigured,
          diagnostics: data.diagnostics ?? prev.tiktok.diagnostics,
        },
      }));
      return data;
    } catch {
      return null;
    }
  }, [authHeaders, roomId]);

  const handleRequestTikTokAuthUrl = useCallback(async () => {
    try {
      const res = await fetch(`/api/auth/tiktok/url?roomId=${encodeURIComponent(roomId)}`, {
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        url?: string;
        callbackUri?: string;
        oauthConfigured?: boolean;
        error?: string;
      } | null;
      if (data?.callbackUri || typeof data?.oauthConfigured === 'boolean') {
        setRoomState((prev) => ({
          ...prev,
          tiktok: {
            ...prev.tiktok,
            oauthConfigured: Boolean(data.oauthConfigured),
            callbackUri: data.callbackUri ?? prev.tiktok.callbackUri,
          },
        }));
      }
      return (
        data ?? {
          ok: false,
          error: 'Could not reach TikTok authorization endpoint.',
        }
      );
    } catch {
      return {
        ok: false,
        error: 'Network error requesting TikTok authorization URL.',
      };
    }
  }, [authHeaders, roomId]);

  const handleDisconnectTikTokAccount = useCallback(async () => {
    const res = await fetch('/api/auth/tiktok/disconnect', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(undefined, true),
      body: JSON.stringify({ roomId }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      state?: RoomStateSnapshot;
    } | null;
    if (data?.state) {
      setRoomState(data.state);
    } else if (res.ok) {
      setRoomState((prev) => ({
        ...prev,
        tiktok: {
          ...prev.tiktok,
          accountAuthStatus: 'disconnected',
          accountAuthError: null,
          account: null,
        },
      }));
    }
  }, [authHeaders, roomId]);

  const handleSelectTikTokMethod = useCallback(
    async (method: TikTokConnectionMethod) => {
      setRoomState((prev) => ({
        ...prev,
        tiktok: {
          ...prev.tiktok,
          connectionMethod: method,
        },
      }));
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/tiktok/method`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders(undefined, true),
          body: JSON.stringify({ method }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          state?: RoomStateSnapshot;
        } | null;
        if (data?.state) {
          setRoomState(data.state);
        }
      } catch {
        // Keep optimistic state if offline; WebSocket reconnects will sync
      }
    },
    [authHeaders, roomId]
  );

  const handleSwitchRoom = (nextRoom: string) => {
    if (accessStatus.role !== 'owner') return;
    setRoomId(nextRoom);
    updateUrl(nextRoom, overlayMode);
  };

  const {
    slots,
    activeSlotId,
    comments,
    winners,
    vouches = [],
    blockedUsers = [],
    settings,
    secondsLeft,
    timerRunning,
    snipeActive,
    snipeCount,
    activeSnipeDelaySeconds,
    tieActive,
    tiePendingSeconds,
    lastQualifyingGift,
    thankYouMessage,
    tiktok,
  } = roomState;

  const activeSlot = useMemo(
    () => slots.find((s) => s.id === activeSlotId) ?? slots[0],
    [slots, activeSlotId]
  );

  const activeComments = useMemo(
    () => comments.filter((c) => c.slotId === activeSlot.id),
    [comments, activeSlot.id]
  );

  const activeSlotWinner = useMemo(
    () => winners.find((w) => w.slotId === activeSlot.id) ?? null,
    [winners, activeSlot.id]
  );

  const hasNextQueued = useMemo(
    () => getNextQueuedSlotId(slots, activeSlot.id) !== null,
    [slots, activeSlot.id]
  );

  const soldCount = slots.filter((s) => s.status === 'sold').length;
  const grossVolume = winners.reduce((acc, w) => acc + w.winningBid, 0);

  const handleCycleDuration = () => {
    const current = settings.defaultDurationSeconds || activeSlot.durationSeconds;
    const idx = DURATION_PRESETS.indexOf(current);
    const nextDuration = DURATION_PRESETS[(idx + 1) % DURATION_PRESETS.length];
    void sendAction('timer:setDuration', { seconds: nextDuration });
  };

  const handleCycleSnipeDelay = () => {
    const idx = SNIPE_PRESETS.indexOf(settings.snipeDelaySeconds);
    const nextSnipe = SNIPE_PRESETS[(idx + 1) % SNIPE_PRESETS.length];
    void sendAction('settings:update', { snipeDelaySeconds: nextSnipe });
  };

  const handleUpdateSettings = (partial: Partial<StreamSettings>) => {
    void sendAction('settings:update', partial as Record<string, unknown>);
  };

  const copyScopedOverlayUrl = useCallback(
    async (keyId?: string): Promise<boolean> => {
      if (typeof window === 'undefined' || !canControl) return false;
      try {
        const res = await fetch('/api/access/overlay-token', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders(undefined, true),
          body: JSON.stringify({ roomId, ...(keyId ? { keyId } : {}) }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { ok?: boolean; overlayToken?: string; roomId?: string };
        if (!data.ok || !data.overlayToken) return false;

        const targetRoom = data.roomId || roomId;
        const url = new URL(window.location.origin);
        url.searchParams.set('overlay', '1');
        url.searchParams.set('room', targetRoom);
        url.searchParams.set('overlayToken', data.overlayToken);
        const finalUrl = url.toString();

        try {
          await navigator.clipboard.writeText(finalUrl);
          return true;
        } catch {
          const el = document.createElement('textarea');
          el.value = finalUrl;
          el.setAttribute('readonly', '');
          el.style.position = 'fixed';
          el.style.opacity = '0';
          document.body.appendChild(el);
          el.select();
          const ok = document.execCommand('copy');
          document.body.removeChild(el);
          return ok;
        }
      } catch {
        return false;
      }
    },
    [authHeaders, canControl, roomId]
  );

  const handleCopyOverlayUrl = useCallback(async () => {
    const copied = await copyScopedOverlayUrl();
    if (copied) {
      setOverlayUrlCopied(true);
      window.setTimeout(() => setOverlayUrlCopied(false), 2000);
    }
  }, [copyScopedOverlayUrl]);

  const handleExportCsv = () => {
    const csv = buildWinnerCsv(winners);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kentok-winners-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const sharedModals = (
    <>
      <AddSlotModal
        open={addSlotOpen}
        defaultDuration={settings.defaultDurationSeconds}
        onClose={() => setAddSlotOpen(false)}
        onCreateSlot={(input) => {
          void sendAction('slot:create', input);
        }}
      />

      <ConnectTikTokModal
        open={connectTikTokOpen}
        roomId={roomId}
        accessRole={accessStatus.role}
        tiktok={tiktok}
        wsConnected={wsConnected}
        onClose={() => setConnectTikTokOpen(false)}
        onConnectTikTok={handleConnectTikTok}
        onDisconnectTikTok={handleDisconnectTikTok}
        onRunDiagnostics={handleRunTikTokDiagnostics}
        onRefreshAuthStatus={handleRefreshTikTokAuthStatus}
        onRequestTikTokAuthUrl={handleRequestTikTokAuthUrl}
        onDisconnectTikTokAccount={handleDisconnectTikTokAccount}
        onSelectConnectionMethod={handleSelectTikTokMethod}
        onSwitchRoom={handleSwitchRoom}
        onCopyOverlayUrl={handleCopyOverlayUrl}
      />

      <CommandSetupModal
        open={commandModalOpen}
        settings={settings}
        onClose={() => setCommandModalOpen(false)}
        onSave={handleUpdateSettings}
      />

      <ThemeMediaModal
        open={themeMediaModalOpen}
        settings={settings}
        snipeActive={snipeActive}
        sessionToken={sessionToken}
        onClose={() => setThemeMediaModalOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onTestSnipeAction={() => void sendAction('snipe:test')}
        onResetSnipeVisual={() => void sendAction('snipe:resetVisual')}
      />

      <VouchesModal
        open={vouchesModalOpen}
        vouches={vouches}
        currencySymbol={settings.currencySymbol}
        canControl={canControl}
        onClose={() => setVouchesModalOpen(false)}
        onAddVouch={(input) => void sendAction('vouch:add', input)}
      />

      <BlockedUsersModal
        open={blockedUsersModalOpen}
        blockedUsers={blockedUsers}
        autoBlockForeignBidders={settings.autoBlockForeignBidders ?? true}
        allowedCountries={settings.allowedCountries?.length ? settings.allowedCountries : ['PH']}
        onClose={() => setBlockedUsersModalOpen(false)}
        onBlockUser={(username, reason) =>
          void sendAction('user:block', { username, reason })
        }
        onUnblockUser={(username) => void sendAction('user:unblock', { username })}
        onClearBlocked={() => void sendAction('user:clearBlocked')}
        onToggleAutoBlock={(enabled) =>
          void sendAction('settings:update', { autoBlockForeignBidders: enabled })
        }
        onToggleAllowedCountry={(code) => {
          const current = settings.allowedCountries?.length ? settings.allowedCountries : ['PH'];
          let next: string[];
          if (code === 'ALL') {
            next = ['ALL'];
          } else {
            const withoutAll = current.filter((c) => c !== 'ALL');
            if (withoutAll.includes(code)) {
              const filtered = withoutAll.filter((c) => c !== code);
              next = filtered.length > 0 ? filtered : ['ALL'];
            } else {
              next = [...withoutAll, code];
            }
          }
          void sendAction('settings:update', { allowedCountries: next });
        }}
      />
    </>
  );

  // Full Private Key Gate when locked (blocks dashboard, comments, vouches, overlay, and controls)
  if (!canViewCurrentMode) {
    if (accessStatus.deviceBlocked) {
      return (
        <div
          data-testid="device-blocked-screen"
          className="min-h-screen bg-[#050509] text-white flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl border border-red-500/50 bg-[#12070B] p-6 sm:p-7 flex flex-col gap-4 shadow-[0_0_40px_rgba(239,68,68,0.2)]">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-red-400/60 bg-red-950/70 text-red-200">
                <Ban className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-extrabold tracking-tight text-red-100">
                  ACCESS PERMANENTLY BLOCKED
                </h1>
                <p className="text-xs text-red-300/90">
                  This device has been blocked from opening this site
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-red-400/30 bg-black/40 px-3.5 py-3 text-xs text-red-100/85 leading-relaxed">
              Your device was permanently denied access by the site security system due to unauthorized attempts, key sharing, or an owner block.
            </div>
          </div>
        </div>
      );
    }

    const showFirstRunSetup =
      Boolean(accessStatus.ownerSetupRequired) && setupModeOverride === 'setup';

    return (
      <div
        data-testid="access-lock-screen"
        className="min-h-screen bg-[#050509] text-white flex items-center justify-center p-4"
      >
        <div className="kentok-panel-active w-full max-w-md rounded-3xl p-6 sm:p-7 flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#C084FC]/60 bg-[#120E24] text-[#E9D5FF] shadow-[0_0_24px_rgba(168,85,247,0.35)]">
              <Lock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-extrabold tracking-tight text-white">
                  {showFirstRunSetup ? 'SET OWNER PASSWORD' : 'KENSUI PRIVATE ACCESS'}
                </h1>
              </div>
              <p className="text-xs text-[#C084FC]">
                {showFirstRunSetup
                  ? 'Create your new Owner Password to unlock your dashboard'
                  : 'Access key or owner password required to continue'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#A855F7]/25 bg-[#090913] px-3.5 py-3 text-xs text-[#E9D5FF]/85 flex items-start gap-2.5 leading-relaxed">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              {showFirstRunSetup
                ? 'All your auction slots and settings are safe. Enter your new Owner Password (8+ characters) below — this one-time setup locks automatically once saved.'
                : 'Dashboard, live comments, vouches, overlay controls, and start buttons are locked behind server-verified session tokens.'}
            </span>
          </div>

          {authBootstrapping ? (
            <div className="py-4 text-center text-xs font-semibold text-[#C084FC]">
              Verifying secure session...
            </div>
          ) : showFirstRunSetup ? (
            <form
              data-testid="owner-setup-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setAccessChecking(true);
                const res = await handleSetupOwnerPassword(setupPassword);
                setAccessChecking(false);
                if (res.ok) {
                  setSetupPassword('');
                } else {
                  setAccessError(res.error ?? 'Failed to save owner password');
                }
              }}
              className="flex flex-col gap-3"
            >
              <div className="relative">
                <KeyRound className="h-4 w-4 text-[#C084FC]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showSetupPassword ? 'text' : 'password'}
                  value={setupPassword}
                  onChange={(e) => {
                    setSetupPassword(e.target.value);
                    setAccessError(null);
                  }}
                  placeholder="Enter new Owner Password (min 8 chars)..."
                  minLength={8}
                  className="w-full rounded-xl border border-[#A855F7]/40 bg-[#05050A] pl-10 pr-10 py-2.5 text-sm text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowSetupPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#C084FC]/75 hover:text-white cursor-pointer"
                >
                  {showSetupPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {accessError && (
                <p className="text-xs font-semibold text-red-300">{accessError}</p>
              )}

              <button
                type="submit"
                disabled={accessChecking}
                className="kentok-btn-primary w-full rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {accessChecking ? 'Saving & Unlocking...' : 'Save Password & Open Dashboard'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSetupModeOverride('unlock');
                  setAccessError(null);
                }}
                className="text-xs font-semibold text-[#C084FC] hover:text-white cursor-pointer"
              >
                I already have an Access Key
              </button>
            </form>
          ) : (
            <form
              data-testid="access-lock-banner"
              onSubmit={async (e) => {
                e.preventDefault();
                setAccessChecking(true);
                const res = await handleUnlockAccess(accessInput);
                setAccessChecking(false);
                if (res.ok) {
                  setAccessInput('');
                } else {
                  setAccessError(res.error ?? 'Invalid access key');
                }
              }}
              className="flex flex-col gap-3"
            >
              <div className="relative">
                <KeyRound className="h-4 w-4 text-[#C084FC]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  value={accessInput}
                  onChange={(e) => {
                    setAccessInput(e.target.value);
                    setAccessError(null);
                  }}
                  placeholder="Enter access key or owner password..."
                  className="w-full rounded-xl border border-[#A855F7]/40 bg-[#05050A] pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-[#A855F7]/50 focus:border-[#C084FC] focus:outline-none"
                  autoFocus
                />
              </div>

              {accessError && (
                <p className="text-xs font-semibold text-red-300">{accessError}</p>
              )}

              <button
                type="submit"
                disabled={accessChecking}
                className="kentok-btn-primary w-full rounded-xl px-4 py-2.5 text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {accessChecking ? 'Verifying Key...' : 'Unlock Dashboard'}
              </button>

              {accessStatus.ownerSetupRequired && (
                <button
                  type="button"
                  onClick={() => {
                    setSetupModeOverride('setup');
                    setAccessError(null);
                  }}
                  className="text-xs font-semibold text-[#C084FC] hover:text-white cursor-pointer"
                >
                  First-time Owner? Set Owner Password
                </button>
              )}
            </form>
          )}

          <div className="flex items-center justify-center gap-4 border-t border-[#A855F7]/20 pt-3 text-xs text-[#C084FC]/85">
            <a href="/terms" className="hover:text-white hover:underline">
              Terms of Service
            </a>
            <span aria-hidden="true" className="text-[#A855F7]/40">
              ·
            </span>
            <a href="/privacy" className="hover:text-white hover:underline">
              Privacy Policy
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Clean Popout / OBS Overlay Mode (?overlay=1) — 100% transparent background, pure stage only
  if (overlayMode) {
    return (
      <div className="min-h-screen bg-transparent text-white flex flex-col items-center justify-start sm:justify-center p-2 sm:p-3 overflow-y-auto">
        <LiveBidStageCard
          slot={activeSlot}
          settings={settings}
          secondsLeft={secondsLeft}
          timerRunning={timerRunning}
          snipeActive={snipeActive}
          snipeCount={snipeCount}
          activeSnipeDelaySeconds={activeSnipeDelaySeconds}
          tieActive={tieActive}
          tiePendingSeconds={tiePendingSeconds}
          tiktok={tiktok}
          lastQualifyingGift={lastQualifyingGift}
          roomId={roomId}
          vouches={vouches}
          thankYouMessage={thankYouMessage}
          hasNextQueued={hasNextQueued}
          isOverlayMode
          onOpenConnectTikTok={() => setConnectTikTokOpen(true)}
          onOpenCommandModal={() => setCommandModalOpen(true)}
          onOpenThemeMediaModal={() => setThemeMediaModalOpen(true)}
          onOpenVouches={() => setVouchesModalOpen(true)}
          onCycleDuration={handleCycleDuration}
          onToggleNoMinimum={() => void sendAction('settings:update', { noMinimum: !settings.noMinimum })}
          onCycleSnipeDelay={handleCycleSnipeDelay}
          onToggleTimer={() => void sendAction('timer:toggle')}
          onExtend15={() => void sendAction('timer:extend', { seconds: 15 })}
          onResetTimer={() => void sendAction('timer:reset')}
          onLockWinner={() => void sendAction('winner:lock')}
          onClearTopBid={() => void sendAction('slot:clearBid')}
          onAdvanceNextSlot={() => void sendAction('slot:advanceNext')}
        />
        {sharedModals}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050509] text-white flex">
      <SidebarNav
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        totalSlots={slots.length}
        soldCount={soldCount}
        totalComments={comments.length}
        winnersCount={winners.length}
        grossVolume={grossVolume}
        currencySymbol={settings.currencySymbol}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <TopHeader
          activeNav={activeNav}
          activeSlotLabel={`${activeSlot.slotNumber} · ${activeSlot.title}`}
          vouchCount={vouches.length}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenNewSlot={() => setAddSlotOpen(true)}
          onOpenVouches={() => setVouchesModalOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto flex flex-col gap-5">

          {activeNav === 'overview' && (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div className="xl:col-span-5 flex flex-col gap-5">
                  <LiveBidStageCard
                    slot={activeSlot}
                    settings={settings}
                    secondsLeft={secondsLeft}
                    timerRunning={timerRunning}
                    snipeActive={snipeActive}
                    snipeCount={snipeCount}
                    activeSnipeDelaySeconds={activeSnipeDelaySeconds}
                    tieActive={tieActive}
                    tiePendingSeconds={tiePendingSeconds}
                    tiktok={tiktok}
                    lastQualifyingGift={lastQualifyingGift}
                    roomId={roomId}
                    vouches={vouches}
                    thankYouMessage={thankYouMessage}
                    hasNextQueued={hasNextQueued}
                    onOpenConnectTikTok={() => setConnectTikTokOpen(true)}
                    onOpenCommandModal={() => setCommandModalOpen(true)}
                    onOpenThemeMediaModal={() => setThemeMediaModalOpen(true)}
                    onOpenVouches={() => setVouchesModalOpen(true)}
                    onCycleDuration={handleCycleDuration}
                    onToggleNoMinimum={() =>
                      void sendAction('settings:update', { noMinimum: !settings.noMinimum })
                    }
                    onCycleSnipeDelay={handleCycleSnipeDelay}
                    onToggleTimer={() => void sendAction('timer:toggle')}
                    onExtend15={() => void sendAction('timer:extend', { seconds: 15 })}
                    onResetTimer={() => void sendAction('timer:reset')}
                    onLockWinner={() => void sendAction('winner:lock')}
                    onClearTopBid={() => void sendAction('slot:clearBid')}
                    onAdvanceNextSlot={() => void sendAction('slot:advanceNext')}
                    onCopyOverlayUrl={() => void handleCopyOverlayUrl()}
                    overlayUrlCopied={overlayUrlCopied}
                    onOpenPopoutOverlay={() => {
                      setOverlayMode(true);
                      updateUrl(roomId, true, true);
                    }}
                  />
                </div>

                <div className="xl:col-span-7 flex flex-col gap-5">
                  <LiveCommentsPanel
                    comments={activeComments}
                    filter={commentFilter}
                    currencySymbol={settings.currencySymbol}
                    isSlotSold={activeSlot.status === 'sold'}
                    leadingBidder={activeSlot.leadingBidder}
                    currentBid={activeSlot.currentBid}
                    tiktok={tiktok}
                    extensionTiers={settings.giftExtensionTiers}
                    wsConnected={wsConnected}
                    isOwnerMode={isOwnerMode}
                    accessRole={accessStatus.role}
                    activeKeyInfo={accessStatus.keyInfo}
                    blockedCount={blockedUsers.length}
                    onUnlockAccess={handleUnlockAccess}
                    onLockOwnerMode={handleLockOwnerMode}
                    onChangeFilter={setCommentFilter}
                    onOpenConnectTikTok={() => setConnectTikTokOpen(true)}
                    onOpenBlockedUsers={() => setBlockedUsersModalOpen(true)}
                    onBlockUser={(username) => void sendAction('user:block', { username })}
                    onSubmitComment={(username, text) =>
                      void sendAction('comment:submit', { username, text, source: 'host' })
                    }
                    onSendExampleGift={(username, giftName, giftValue) =>
                      void sendAction('gift:send', { username, giftName, giftValue, source: 'host' })
                    }
                    onLockWinner={() => void sendAction('winner:lock')}
                    onClearDemoComments={() => void sendAction('room:clearDemo')}
                  />

                  {isOwnerMode && (
                    <>
                      <OwnerKeyManager
                        roomId={roomId}
                        keys={ownerKeys}
                        loading={ownerKeysLoading}
                        error={ownerKeysError}
                        envOwnerConfigured={accessStatus.envOwnerConfigured}
                        onGenerateKey={handleGenerateKey}
                        onToggleRevoke={handleToggleRevokeKey}
                        onResetDevices={handleResetKeyDevices}
                        onDeleteKey={handleDeleteKey}
                        onCopyObsUrl={copyScopedOverlayUrl}
                        onChangeOwnerPassword={handleChangeOwnerPassword}
                      />
                      <OwnerDeviceMonitor
                        currentDeviceHash={currentDeviceHash}
                        devices={trackedDevices}
                        blockedDevices={blockedDevices}
                        securityEvents={securityEvents}
                        loading={devicesLoading}
                        error={devicesError}
                        onRefresh={() => fetchOwnerDevices()}
                        onBlockDevice={handleBlockDevice}
                        onUnblockDevice={handleUnblockDevice}
                        onBanSuspects={handleBanSuspects}
                        onClearAlerts={handleClearAlerts}
                      />
                    </>
                  )}

                  <WinnerPanel
                    activeSlot={activeSlot}
                    activeSlotWinner={activeSlotWinner}
                    recentWinners={winners}
                    hasNextQueued={hasNextQueued}
                    currencySymbol={settings.currencySymbol}
                    onLockWinner={() => void sendAction('winner:lock')}
                    onToggleClaimStatus={(winnerId) =>
                      void sendAction('winner:toggleClaim', { winnerId })
                    }
                    onAdvanceNextSlot={() => void sendAction('slot:advanceNext')}
                    onExportCsv={handleExportCsv}
                  />
                </div>
              </div>

              <AuctionSlotsPanel
                slots={slots}
                activeSlotId={activeSlot.id}
                currencySymbol={settings.currencySymbol}
                onSelectSlot={(slotId) => void sendAction('slot:select', { slotId })}
                onSetSlotLive={(slotId) => void sendAction('slot:goLive', { slotId })}
              />
            </>
          )}

          {activeNav === 'slots' && (
            <AuctionSlotsPanel
              slots={slots}
              activeSlotId={activeSlot.id}
              currencySymbol={settings.currencySymbol}
              onSelectSlot={(slotId) => {
                void sendAction('slot:select', { slotId });
                setActiveNav('overview');
              }}
              onSetSlotLive={(slotId) => {
                void sendAction('slot:goLive', { slotId });
                setActiveNav('overview');
              }}
            />
          )}

          {activeNav === 'comments' && (
            <LiveCommentsPanel
              comments={activeComments}
              filter={commentFilter}
              currencySymbol={settings.currencySymbol}
              isSlotSold={activeSlot.status === 'sold'}
              leadingBidder={activeSlot.leadingBidder}
              currentBid={activeSlot.currentBid}
              tiktok={tiktok}
              extensionTiers={settings.giftExtensionTiers}
              wsConnected={wsConnected}
              isOwnerMode={isOwnerMode}
              accessRole={accessStatus.role}
              activeKeyInfo={accessStatus.keyInfo}
              blockedCount={blockedUsers.length}
              onUnlockAccess={handleUnlockAccess}
              onLockOwnerMode={handleLockOwnerMode}
              onChangeFilter={setCommentFilter}
              onOpenConnectTikTok={() => setConnectTikTokOpen(true)}
              onOpenBlockedUsers={() => setBlockedUsersModalOpen(true)}
              onBlockUser={(username) => void sendAction('user:block', { username })}
              onSubmitComment={(username, text) =>
                void sendAction('comment:submit', { username, text, source: 'host' })
              }
              onSendExampleGift={(username, giftName, giftValue) =>
                void sendAction('gift:send', { username, giftName, giftValue, source: 'host' })
              }
              onLockWinner={() => void sendAction('winner:lock')}
              onClearDemoComments={() => void sendAction('room:clearDemo')}
              expanded
            />
          )}

          {activeNav === 'winners' && (
            <WinnersLedgerView
              winners={winners}
              currencySymbol={settings.currencySymbol}
              onToggleClaimStatus={(winnerId) =>
                void sendAction('winner:toggleClaim', { winnerId })
              }
              onExportCsv={handleExportCsv}
            />
          )}

          {activeNav === 'settings' && (
            <div className="flex flex-col gap-5 max-w-2xl">
              <SettingsView
                settings={settings}
                onSaveSettings={handleUpdateSettings}
                onResetRoom={() => void sendAction('room:reset')}
                onOpenThemeMedia={() => setThemeMediaModalOpen(true)}
              />
              {isOwnerMode && (
                <>
                  <OwnerKeyManager
                    roomId={roomId}
                    keys={ownerKeys}
                    loading={ownerKeysLoading}
                    error={ownerKeysError}
                    envOwnerConfigured={accessStatus.envOwnerConfigured}
                    onGenerateKey={handleGenerateKey}
                    onToggleRevoke={handleToggleRevokeKey}
                    onResetDevices={handleResetKeyDevices}
                    onDeleteKey={handleDeleteKey}
                    onCopyObsUrl={copyScopedOverlayUrl}
                    onChangeOwnerPassword={handleChangeOwnerPassword}
                  />
                  <OwnerDeviceMonitor
                    currentDeviceHash={currentDeviceHash}
                    devices={trackedDevices}
                    blockedDevices={blockedDevices}
                    securityEvents={securityEvents}
                    loading={devicesLoading}
                    error={devicesError}
                    onRefresh={() => fetchOwnerDevices()}
                    onBlockDevice={handleBlockDevice}
                    onUnblockDevice={handleUnblockDevice}
                    onBanSuspects={handleBanSuspects}
                    onClearAlerts={handleClearAlerts}
                  />
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {sharedModals}
    </div>
  );
}
