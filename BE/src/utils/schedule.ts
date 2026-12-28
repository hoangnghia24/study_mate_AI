/** Lịch ôn thẻ lặp lại ngắt quãng: nhớ thì lần ôn sau xa hơn, quên thì quay lại từ đầu. */
export const INTERVAL_DAYS = [1, 3, 7, 14, 30, 60];

export const DAY = 24 * 60 * 60 * 1000;
const VN_OFFSET = 7 * 60 * 60 * 1000;

/** Ngày dạng YYYY-MM-DD theo giờ Việt Nam (UTC+7). */
export const dayKey = (date: Date) => new Date(date.getTime() + VN_OFFSET).toISOString().slice(0, 10);

/** 0 giờ (giờ Việt Nam) của ngày cách hôm nay `days` ngày. */
function startOfDay(now: Date, days: number) {
  const today = Math.floor((now.getTime() + VN_OFFSET) / DAY) * DAY - VN_OFFSET;
  return new Date(today + days * DAY);
}

type Card = { known?: boolean | null; box?: number | null; dueAt?: Date | null };

/** Thẻ mới (chưa có lịch) hoặc đã tới ngày ôn. */
export const isDue = (card: Card, now = new Date()) => !card.dueAt || card.dueAt <= now;

/** Tính lịch mới sau khi người học tự đánh giá. Ôn sớm một thẻ chưa tới hạn thì không đẩy lịch ra xa thêm. */
export function review(card: Card, known: boolean, now = new Date()) {
  if (!known) return { known, box: 0, dueAt: now };
  if (!isDue(card, now)) return { known, box: card.box ?? 0, dueAt: card.dueAt! };
  const box = Math.min((card.box ?? 0) + 1, INTERVAL_DAYS.length);
  return { known, box, dueAt: startOfDay(now, INTERVAL_DAYS[box - 1]) };
}
