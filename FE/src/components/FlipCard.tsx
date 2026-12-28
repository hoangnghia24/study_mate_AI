"use client";

import { MathText } from "./MathText";

/** Thẻ hai mặt, bấm để lật. */
export function FlipCard({ front, back, label, flipped, onFlip }: {
  front: string;
  back: string;
  label: string;
  flipped: boolean;
  onFlip: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onFlip}
      aria-label={flipped ? "Mặt sau thẻ" : "Mặt trước thẻ"}
      className={`card flex min-h-64 w-full flex-col items-center justify-center p-8 text-center transition ${
        flipped ? "border-violet! bg-violet-soft!" : "hover:shadow-md"
      }`}
    >
      <span className="badge mb-4 bg-white text-muted">{label} · {flipped ? "Mặt sau" : "Mặt trước"}</span>
      <span className={`wrap-anywhere ${flipped ? "text-base leading-7" : "text-xl font-bold"}`}><MathText text={flipped ? back : front} /></span>
      {!flipped && <span className="mt-6 text-xs text-muted">Nhấn để xem đáp án</span>}
    </button>
  );
}
