import type { PlanTask } from "./api";

/** Thứ Hai đứng đầu; value khớp Date.getUTCDay() (0 = Chủ nhật). */
export const WEEKDAYS = [
  { value: 1, label: "T2" },
  { value: 2, label: "T3" },
  { value: 3, label: "T4" },
  { value: 4, label: "T5" },
  { value: 5, label: "T6" },
  { value: 6, label: "T7" },
  { value: 0, label: "CN" },
];
export const ALL_WEEKDAYS = WEEKDAYS.map((d) => d.value);

/** "2026-12-31" → "T5, 31/12/2026" (ngày đã theo giờ Việt Nam nên không đổi múi giờ). */
export function dayLabel(date: string) {
  const [year, month, day] = date.split("-");
  const weekday = WEEKDAYS.find((d) => d.value === new Date(date).getUTCDay())!;
  return `${weekday.label}, ${day}/${month}/${year}`;
}

export const daysLeftText = (days: number) => (days > 0 ? `còn ${days} ngày` : days === 0 ? "thi hôm nay" : "đã thi");

/** Ngày mai theo giờ Việt Nam, dùng làm ngày thi sớm nhất chọn được. */
export const tomorrow = () => new Date(Date.now() + (7 + 24) * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Tên việc và trang để làm việc đó. Việc học và ôn chặng làm ngay trong trang lộ trình. */
export function taskInfo(task: PlanTask, roadmapId: string): { icon: string; text: string; href: string } {
  switch (task.kind) {
    case "study":
      return { icon: "📖", text: `Học: ${task.title ?? "chủ đề"}`, href: `/roadmaps/${roadmapId}#stage-${task.stageId}` };
    case "review":
      return { icon: "🔁", text: `Ôn lại chặng: ${task.title ?? ""}`, href: `/roadmaps/${roadmapId}#stage-${task.stageId}` };
    case "mistakes":
      return { icon: "🎯", text: "Ôn các câu quiz đã trả lời sai", href: "/review" };
    case "cards":
      return { icon: "🃏", text: "Ôn thẻ ghi nhớ của các ghi chú trong lộ trình", href: `/roadmaps/${roadmapId}#notes` };
    case "exam":
      return { icon: "⏱", text: "Làm một bài thi thử", href: "/exams" };
  }
}
