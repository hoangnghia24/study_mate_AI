import { fsrs } from "ts-fsrs";

export const DAY = 24 * 60 * 60 * 1000;
const VN_OFFSET = 7 * 60 * 60 * 1000;

/** Số ngày từ mốc 1/1/1970 theo giờ Việt Nam (UTC+7). */
const dayNumber = (date: Date) => Math.floor((date.getTime() + VN_OFFSET) / DAY);

/** Ngày dạng YYYY-MM-DD theo giờ Việt Nam (UTC+7). */
export const dayKey = (date: Date) => new Date(date.getTime() + VN_OFFSET).toISOString().slice(0, 10);

/** 0 giờ (giờ Việt Nam) của ngày cách hôm nay `days` ngày. */
const startOfDay = (now: Date, days: number) => new Date((dayNumber(now) + days) * DAY - VN_OFFSET);

/** Bốn mức tự đánh giá; vị trí + 1 là điểm của FSRS: Quên, Khó, Được, Dễ. */
export const RATINGS = ["again", "hard", "good", "easy"] as const;
export type Rating = (typeof RATINGS)[number];

/**
 * Lịch ôn thẻ theo thuật toán FSRS (thư viện ts-fsrs). Mỗi thẻ có hai số đo tính từ các lần tự đánh giá của người học:
 * stability là số ngày để khả năng nhớ giảm còn 90%, difficulty là độ khó từ 1 đến 10.
 * Thẻ được hẹn đúng lúc khả năng nhớ còn khoảng 90%, xa nhất là một năm.
 */
const scheduler = fsrs({ request_retention: 0.9, maximum_interval: 365 });

type Card = {
  box?: number | null;
  dueAt?: Date | null;
  stability?: number | null;
  difficulty?: number | null;
  reviewedAt?: Date | null;
};

/** Thẻ mới (chưa có lịch) hoặc đã tới ngày ôn. */
export const isDue = (card: Card, now = new Date()) => !card.dueAt || card.dueAt <= now;

/** Số ngày hẹn của từng nấc trong lịch cố định dùng trước FSRS. */
const OLD_INTERVALS = [1, 3, 7, 14, 30, 60];

/** Trí nhớ hiện tại của thẻ, null nếu là thẻ mới. Thẻ còn lịch cũ thì lấy khoảng hẹn cũ làm stability để không mất tiến độ. */
function memoryOf(card: Card) {
  if (card.stability && card.difficulty && card.reviewedAt) {
    return { stability: card.stability, difficulty: card.difficulty, reviewedAt: card.reviewedAt };
  }
  if (!card.box || !card.dueAt) return null;
  const days = OLD_INTERVALS[Math.min(card.box, OLD_INTERVALS.length) - 1];
  const { difficulty } = scheduler.next_state(null, 0, 3);
  return { stability: days, difficulty, reviewedAt: new Date(card.dueAt.getTime() - days * DAY) };
}

/**
 * Tính lịch mới sau khi người học tự đánh giá. Quên thì thẻ cần ôn lại ngay trong hôm nay.
 * Thẻ đã nhớ hôm nay mà ôn thêm trong ngày và vẫn nhớ thì giữ nguyên lịch.
 */
export function review(card: Card, rating: Rating, now = new Date()) {
  const known = rating !== "again";
  const memory = memoryOf(card);
  const elapsed = memory ? Math.max(0, dayNumber(now) - dayNumber(memory.reviewedAt)) : 0;
  if (known && memory && elapsed === 0 && !isDue(card, now)) return { known, dueAt: card.dueAt! };

  const { stability, difficulty } = scheduler.next_state(memory, elapsed, RATINGS.indexOf(rating) + 1);
  const dueAt = known ? startOfDay(now, scheduler.next_interval(stability, elapsed)) : now;
  return { known, stability, difficulty, reviewedAt: now, dueAt };
}

/** Số ngày tới lần ôn kế tiếp nếu chọn từng mức, để hiện trên nút đánh giá (0 = ôn lại ngay). */
export function previewDays(card: Card, now = new Date()) {
  const days = (rating: Rating) => dayNumber(review(card, rating, now).dueAt) - dayNumber(now);
  return { again: days("again"), hard: days("hard"), good: days("good"), easy: days("easy") };
}
