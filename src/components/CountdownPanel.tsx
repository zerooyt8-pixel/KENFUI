import { Pause, Play, Plus, RotateCcw, Timer } from 'lucide-react';
import { formatCountdown } from '../utils/auctionLogic';

interface CountdownPanelProps {
  secondsLeft: number;
  totalDuration: number;
  isRunning: boolean;
  isSold: boolean;
  autoLockOnZero: boolean;
  onToggleRunning: () => void;
  onExtend15: () => void;
  onReset: () => void;
}

export function CountdownPanel({
  secondsLeft,
  totalDuration,
  isRunning,
  isSold,
  autoLockOnZero,
  onToggleRunning,
  onExtend15,
  onReset,
}: CountdownPanelProps) {
  const progressPct =
    totalDuration > 0 ? Math.min(100, Math.max(0, Math.round((secondsLeft / totalDuration) * 100))) : 0;
  const isUrgent = !isSold && secondsLeft > 0 && secondsLeft <= 15;

  return (
    <section
      aria-label="Countdown Timer"
      className="kentok-panel-active rounded-2xl p-5 flex flex-col justify-between gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7C3AED]/25 border border-[#A855F7]/50 text-[#D8B4FE] shadow-[0_0_12px_rgba(168,85,247,0.35)]">
            <Timer className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Countdown Timer</h2>
            <p className="text-xs text-[#C084FC]">
              {isSold
                ? 'Round completed'
                : autoLockOnZero
                  ? 'Auto-locks winner at 00:00'
                  : 'Manual winner lock'}
            </p>
          </div>
        </div>
        <span
          className={`font-mono-tabular text-xs font-semibold ${
            isSold
              ? 'text-[#C084FC]'
              : isUrgent
                ? 'text-[#F0ABFC] kentok-neon-text'
                : isRunning
                  ? 'text-[#E9D5FF]'
                  : 'text-[#C4B5FD]/75'
          }`}
        >
          {isSold ? 'Locked' : isRunning ? 'Running' : 'Paused'}
        </span>
      </div>

      <div className="rounded-xl bg-[#06060C] px-4 py-4 border border-[#A855F7]/35 shadow-[inset_0_0_24px_rgba(124,58,237,0.16)]">
        <div className="flex items-baseline justify-between gap-4">
          <span
            data-testid="countdown-display"
            className={`font-mono-tabular text-4xl sm:text-5xl font-bold tracking-tight ${
              isUrgent ? 'text-[#F5D0FE] kentok-neon-text' : 'text-white'
            }`}
          >
            {formatCountdown(secondsLeft)}
          </span>
          <span className="font-mono-tabular text-xs font-medium text-[#C084FC]">
            {progressPct}% left
          </span>
        </div>

        <div className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-[#17122B]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#E9D5FF] shadow-[0_0_12px_rgba(192,132,252,0.85)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={onToggleRunning}
          disabled={isSold || secondsLeft <= 0}
          className="kentok-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
        >
          {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{isRunning ? 'Pause' : 'Start'}</span>
        </button>

        <button
          type="button"
          onClick={onExtend15}
          disabled={isSold}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#A855F7]/45 bg-[#151129] px-3 py-2 text-xs font-semibold text-[#E9D5FF] hover:border-[#C084FC] hover:bg-[#1E173B] hover:text-white transition-all disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#A855F7]/30 bg-[#0F0D1D] px-3 py-2 text-xs font-semibold text-[#D8B4FE] hover:border-[#C084FC]/60 hover:bg-[#17132D] hover:text-white transition-all whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      </div>
    </section>
  );
}
