import { useEffect, useState, type ChangeEvent } from 'react';
import { Image as ImageIcon, Palette, RotateCcw, Sparkles, Star, Trash2, Upload, Video, X } from 'lucide-react';
import type { MediaType, OverlayThemeId, SnipeActionMode, StreamSettings } from '../types/auction';
import { OVERLAY_THEMES } from '../utils/overlayThemes';

interface ThemeMediaModalProps {
  open: boolean;
  settings: StreamSettings;
  snipeActive: boolean;
  sessionToken?: string;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<StreamSettings>) => void;
  onTestSnipeAction: () => void;
  onResetSnipeVisual: () => void;
}

const THEME_LIST = Object.values(OVERLAY_THEMES);

export function ThemeMediaModal({
  open,
  settings,
  snipeActive,
  sessionToken = '',
  onClose,
  onUpdateSettings,
  onTestSnipeAction,
  onResetSnipeVisual,
}: ThemeMediaModalProps) {
  const [uploadingTarget, setUploadingTarget] = useState<'base' | 'snipe' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [overlayTitleInput, setOverlayTitleInput] = useState(settings.overlayTitle ?? 'KENSUI');
  const [baseUrlInput, setBaseUrlInput] = useState(settings.baseMediaUrl ?? '');
  const [snipeUrlInput, setSnipeUrlInput] = useState(settings.snipeMediaUrl ?? '');

  useEffect(() => {
    if (open) {
      setOverlayTitleInput(settings.overlayTitle ?? 'KENSUI');
      setBaseUrlInput(settings.baseMediaUrl ?? '');
      setSnipeUrlInput(settings.snipeMediaUrl ?? '');
    }
  }, [open, settings.overlayTitle, settings.baseMediaUrl, settings.snipeMediaUrl]);

  if (!open) return null;

  const uploadMediaFile = async (file: File, target: 'base' | 'snipe') => {
    setUploadError(null);
    if (file.size > 12 * 1024 * 1024) {
      setUploadError('File must be 12 MB or smaller.');
      return;
    }

    setUploadingTarget(target);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'kentok',
      };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const res = await fetch('/api/media', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          mimeType: file.type,
          dataBase64: dataUrl,
        }),
      });
      const json = (await res.json()) as { url?: string; mediaType?: MediaType; error?: string };
      if (!res.ok || !json.url) {
        throw new Error(json.error ?? 'Upload failed');
      }

      if (target === 'base') {
        setBaseUrlInput(json.url);
        onUpdateSettings({
          baseMediaUrl: json.url,
          baseMediaType: json.mediaType ?? 'image',
        });
      } else {
        setSnipeUrlInput(json.url);
        onUpdateSettings({
          snipeMediaUrl: json.url,
          snipeMediaType: json.mediaType ?? 'image',
        });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>, target: 'base' | 'snipe') => {
    const file = e.target.files?.[0];
    if (file) {
      void uploadMediaFile(file, target);
    }
    e.target.value = '';
  };

  const applyExternalUrl = (target: 'base' | 'snipe', rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      onUpdateSettings(
        target === 'base'
          ? { baseMediaUrl: null, baseMediaType: null }
          : { snipeMediaUrl: null, snipeMediaType: null }
      );
      return;
    }
    const lower = trimmed.toLowerCase();
    const isVideo = lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.includes('video');
    const mediaType: MediaType = isVideo ? 'video' : 'image';
    onUpdateSettings(
      target === 'base'
        ? { baseMediaUrl: trimmed, baseMediaType: mediaType }
        : { snipeMediaUrl: trimmed, snipeMediaType: mediaType }
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Theme, Background Media and Snipe Actions"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden"
    >
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div className="kentok-panel-active relative z-10 flex w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#A855F7]/25">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C3AED]/30 border border-[#C084FC]/50 text-[#E9D5FF]">
              <Palette className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
                Theme, Video/Picture & Snipe Actions
              </h2>
              <p className="text-xs text-[#C084FC] leading-relaxed">
                Auto-switch overlay theme or picture/video when Snipe Delay triggers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close theme and media modal"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#9333EA]/20 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 flex flex-col gap-5 kentok-scrollbar">
          {/* Overlay Header Name (e.g. ★ KENSUI ★) */}
          <div className="rounded-xl border border-[#A855F7]/30 bg-[#080812] p-3.5 sm:p-4 flex flex-col gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
              <label
                htmlFor="theme-overlay-title"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E9D5FF]"
              >
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0" />
                <span>Overlay Display Name</span>
              </label>
              <span className="text-[11px] font-semibold text-[#C084FC] whitespace-nowrap truncate max-w-full">
                ★ {(overlayTitleInput || 'KENSUI').toUpperCase()} ★
              </span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <input
                id="theme-overlay-title"
                type="text"
                maxLength={32}
                value={overlayTitleInput}
                onChange={(e) => setOverlayTitleInput(e.target.value)}
                onBlur={() =>
                  onUpdateSettings({
                    overlayTitle: overlayTitleInput.trim() || 'KENSUI',
                  })
                }
                placeholder="e.g. KENSUI"
                className="flex-1 min-w-0 rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-sm font-bold text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    overlayTitle: overlayTitleInput.trim() || 'KENSUI',
                  })
                }
                className="kentok-btn-primary rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Base Theme Picker */}
          <div>
            <div className="text-xs font-semibold text-[#E9D5FF] mb-2">Base Live Bid Theme</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {THEME_LIST.map((item) => {
                const active = settings.baseTheme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`base-theme-${item.id}`}
                    onClick={() => onUpdateSettings({ baseTheme: item.id as OverlayThemeId })}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] sm:text-xs font-semibold transition-all cursor-pointer min-w-0 ${
                      active
                        ? 'border-[#C084FC] bg-[#221646] text-white shadow-[0_0_16px_rgba(168,85,247,0.28)]'
                        : 'border-[#A855F7]/25 bg-[#090913] text-[#C4B5FD] hover:border-[#A855F7]/55'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full shrink-0 border border-white/40"
                      style={{ background: item.swatch }}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Base Background Image / Video */}
          <div className="rounded-xl border border-[#A855F7]/25 bg-[#080812] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-[#E9D5FF]">
                  Base Background Picture or Video
                </span>
                <span className="block text-[11px] text-[#C084FC]/85">
                  {settings.baseMediaUrl
                    ? 'Custom media active'
                    : 'Default KENSUI stage backdrop active'}
                </span>
              </div>
              {settings.baseMediaUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setBaseUrlInput('');
                    onUpdateSettings({ baseMediaUrl: null, baseMediaType: null });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-300 hover:text-red-200 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Use Default</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#C084FC]/45 bg-[#1B1236] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>{uploadingTarget === 'base' ? 'Uploading...' : 'Upload Image / Video'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                  onChange={(e) => handleFileChange(e, 'base')}
                  className="hidden"
                />
              </label>

              <input
                type="url"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                onBlur={() => applyExternalUrl('base', baseUrlInput)}
                placeholder="Or paste https:// image or .mp4 URL"
                className="flex-1 min-w-[180px] rounded-xl border border-[#A855F7]/35 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none"
              />
            </div>
          </div>

          {/* Snipe Delay Action Selector */}
          <div className="rounded-xl border border-red-500/40 bg-red-950/15 p-4 flex flex-col gap-3.5">
            <div>
              <div className="text-xs font-bold text-white uppercase tracking-wide">
                Snipe Delay Action
              </div>
              <p className="text-[11px] text-red-200/80 mt-0.5">
                Triggered automatically when a valid bid arrives inside the {settings.snipeDelaySeconds}s snipe window
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'none', label: 'Timer Only' },
                  { id: 'theme', label: 'Change Theme' },
                  { id: 'media', label: 'Change Media' },
                ] as const
              ).map((mode) => {
                const active = settings.snipeActionMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateSettings({ snipeActionMode: mode.id as SnipeActionMode })}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'border-red-400 bg-red-600/35 text-white'
                        : 'border-white/10 bg-black/40 text-slate-300 hover:border-red-400/50'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>

            {settings.snipeActionMode === 'theme' && (
              <div>
                <div className="text-[11px] font-semibold text-red-200 mb-2">
                  Target Theme on Snipe Trigger
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {THEME_LIST.map((item) => {
                    const active = settings.snipeTheme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`snipe-theme-${item.id}`}
                        onClick={() => onUpdateSettings({ snipeTheme: item.id as OverlayThemeId })}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] sm:text-xs font-semibold transition-all cursor-pointer min-w-0 ${
                          active
                            ? 'border-red-400 bg-red-950/60 text-white'
                            : 'border-white/10 bg-black/45 text-slate-300 hover:border-red-400/50'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full shrink-0 border border-white/40"
                          style={{ background: item.swatch }}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {settings.snipeActionMode === 'media' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-red-200">
                    Snipe Picture or Video Backdrop
                  </span>
                  {settings.snipeMediaUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setSnipeUrlInput('');
                        onUpdateSettings({ snipeMediaUrl: null, snipeMediaType: null });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-300 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/50 bg-red-950/50 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors cursor-pointer">
                    {settings.snipeMediaType === 'video' ? (
                      <Video className="h-3.5 w-3.5" />
                    ) : (
                      <ImageIcon className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingTarget === 'snipe' ? 'Uploading...' : 'Upload Snipe Media'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                      onChange={(e) => handleFileChange(e, 'snipe')}
                      className="hidden"
                    />
                  </label>

                  <input
                    type="url"
                    value={snipeUrlInput}
                    onChange={(e) => setSnipeUrlInput(e.target.value)}
                    onBlur={() => applyExternalUrl('snipe', snipeUrlInput)}
                    placeholder="Or paste https:// snipe image/video URL"
                    className="flex-1 min-w-[180px] rounded-xl border border-red-500/35 bg-[#07070E] px-3 py-2 text-xs text-white placeholder-red-200/40 focus:border-red-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-red-500/20">
              <button
                type="button"
                onClick={onTestSnipeAction}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/60 bg-red-600/30 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-600/55 transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{snipeActive ? 'Toggle Snipe Off' : 'Preview Snipe Action'}</span>
              </button>

              {snipeActive && (
                <button
                  type="button"
                  onClick={onResetSnipeVisual}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restore Base Look</span>
                </button>
              )}
            </div>
          </div>

          {uploadError && (
            <div className="rounded-xl border border-red-500/50 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
              {uploadError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
