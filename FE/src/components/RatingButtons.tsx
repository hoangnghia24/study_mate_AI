"use client";

import type { NextDays, Rating } from "@/lib/api";

const LEVELS: { rating: Rating; label: string; color: string }[] = [
  { rating: "again", label: "Quên", color: "text-danger" },
  { rating: "hard", label: "Khó", color: "text-warning" },
  { rating: "good", label: "Được", color: "text-primary" },
  { rating: "easy", label: "Dễ", color: "text-success" },
];

/** Bốn nút tự đánh giá khi ôn thẻ, mỗi nút ghi sẵn lần ôn kế tiếp nếu chọn mức đó. */
export function RatingButtons({ nextDays, disabled, onRate }: {
  nextDays: NextDays;
  disabled?: boolean;
  onRate: (rating: Rating) => void;
}) {
  return (
    <div className="mt-5 grid grid-cols-4 gap-2">
      {LEVELS.map(({ rating, label, color }) => (
        <button key={rating} className="btn-outline flex-col gap-0 px-1" disabled={disabled} onClick={() => onRate(rating)}>
          <span className={color}>{label}</span>
          <span className="text-[11px] font-normal text-muted">{nextDays[rating] ? `${nextDays[rating]} ngày` : "ôn lại ngay"}</span>
        </button>
      ))}
    </div>
  );
}
