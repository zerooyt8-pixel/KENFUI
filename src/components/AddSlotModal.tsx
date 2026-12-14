import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';

interface AddSlotModalProps {
  open: boolean;
  defaultDuration: number;
  onClose: () => void;
  onCreateSlot: (input: {
    title: string;
    category: string;
    startingBid: number;
    minIncrement: number;
    durationSeconds: number;
  }) => void;
}

export function AddSlotModal({
  open,
  defaultDuration,
  onClose,
  onCreateSlot,
}: AddSlotModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Collectibles');
  const [startingBid, setStartingBid] = useState('250');
  const [minIncrement, setMinIncrement] = useState('20');
  const [durationSeconds, setDurationSeconds] = useState(String(defaultDuration));
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const parsedStart = Number.parseInt(startingBid, 10);
    const parsedInc = Number.parseInt(minIncrement, 10);
    const parsedDur = Number.parseInt(durationSeconds, 10);

    if (!cleanTitle) {
      setError('Enter an item title for this auction slot.');
      return;
    }
    if (!Number.isFinite(parsedStart) || parsedStart <= 0) {
      setError('Starting bid must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedInc) || parsedInc <= 0) {
      setError('Minimum increment must be greater than 0.');
      return;
    }

    onCreateSlot({
      title: cleanTitle,
      category: category.trim() || 'General',
      startingBid: parsedStart,
      minIncrement: parsedInc,
      durationSeconds: Number.isFinite(parsedDur) && parsedDur >= 15 ? parsedDur : defaultDuration,
    });

    setTitle('');
    setError('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-slot-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm overflow-hidden"
    >
      <div className="kentok-panel-active flex w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-2xl">
        <div className="shrink-0 flex items-center justify-between gap-4 border-b border-[#A855F7]/25 px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 id="add-slot-title" className="font-display text-base sm:text-lg font-bold text-white">
            Create Auction Slot
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-[#D8B4FE] hover:bg-[#7C3AED]/25 hover:text-white cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5 flex flex-col gap-4 kentok-scrollbar">
          <div>
            <label htmlFor="slot-title" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Item Title
            </label>
            <input
              id="slot-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Obsidian Carbon Wireless Mouse"
              className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white placeholder-[#A855F7]/45 focus:border-[#C084FC] focus:outline-none focus:ring-1 focus:ring-[#A855F7]"
            />
          </div>

          <div>
            <label htmlFor="slot-category" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
              Category
            </label>
            <input
              id="slot-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3.5 py-2.5 text-sm text-white focus:border-[#C084FC] focus:outline-none focus:ring-1 focus:ring-[#A855F7]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="slot-start-bid" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
                Start Bid
              </label>
              <input
                id="slot-start-bid"
                type="number"
                min={1}
                value={startingBid}
                onChange={(e) => setStartingBid(e.target.value)}
                className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-sm text-white focus:border-[#C084FC] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="slot-increment" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
                Step
              </label>
              <input
                id="slot-increment"
                type="number"
                min={1}
                value={minIncrement}
                onChange={(e) => setMinIncrement(e.target.value)}
                className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-sm text-white focus:border-[#C084FC] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="slot-duration" className="block text-xs font-semibold text-[#E9D5FF] mb-1.5">
                Seconds
              </label>
              <input
                id="slot-duration"
                type="number"
                min={15}
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value)}
                className="font-mono-tabular w-full rounded-xl border border-[#A855F7]/40 bg-[#07070E] px-3 py-2 text-sm text-white focus:border-[#C084FC] focus:outline-none"
              />
            </div>
          </div>

          {error && <p className="text-xs font-medium text-[#F472B6]">{error}</p>}

          <div className="mt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#A855F7]/30 bg-[#0F0D1C] px-4 py-2 text-xs font-semibold text-[#D8B4FE] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="kentok-btn-primary rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer"
            >
              Create Slot
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
