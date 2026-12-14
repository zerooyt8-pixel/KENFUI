import { useState } from 'react';
import { Package } from 'lucide-react';

interface SlotArtworkProps {
  imageUrl?: string;
  title: string;
  slotNumber: string;
  className?: string;
}

export function SlotArtwork({ imageUrl, title, slotNumber, className = '' }: SlotArtworkProps) {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#120D24] via-[#090912] to-[#1D1038] ${className}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 35%, rgba(168, 85, 247, 0.38), transparent 65%)',
          }}
        />
        <Package className="relative z-10 h-7 w-7 text-[#C084FC]" />
        <span className="font-mono-tabular relative z-10 mt-1.5 text-[11px] font-semibold tracking-wider text-[#E9D5FF]">
          {slotNumber}
        </span>
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={title}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
