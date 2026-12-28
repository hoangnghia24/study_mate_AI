/**
 * Lịch ôn theo ngày thi. Tính bằng mã, không hỏi AI, nên ra ngay và luôn đúng ngày.
 *
 * - Khoảng 1/5 số ngày cuối (tối đa 7) dành để tổng ôn: thi thử, câu sai, thẻ ghi nhớ.
 * - Các ngày trước đó chia đều chủ đề chưa học, giữ thứ tự lộ trình, sao cho ngày nặng nhất nhẹ nhất có thể.
 * - Học xong một chặng thì ôn lại chặng đó sau khoảng 2 ngày và 7 ngày.
 */
import { DAY, dayKey } from "../utils/schedule.js";

export type TaskKind = "study" | "review" | "mistakes" | "cards" | "exam";
export type PlanTask = { date: string; kind: TaskKind; topic: string | null; stage: string | null; minutes: number; doneAt: Date | null };
export type PlanStage = { id: string; topics: { id: string; minutes: number; doneAt: Date | null }[] };

export const PLAN_MAX_DAYS = 365;
const REVIEW_AFTER_DAYS = [2, 7];
const MINUTES = { review: 10, mistakes: 15, cards: 15, exam: 30 };

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** Chuỗi YYYY-MM-DD là một ngày có thật (không nhận 2026-02-30). */
export const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && addDays(value, 0) === value;

/** Các ngày học được từ hôm nay tới trước ngày thi. */
export function studyDays(today: string, examDate: string, weekdays: number[]) {
  const days: string[] = [];
  for (let day = today; day < examDate; day = addDays(day, 1)) if (weekdays.includes(new Date(day).getUTCDay())) days.push(day);
  return days;
}

/** Chia dãy số thành tối đa `parts` nhóm liền nhau, nhóm lớn nhất nhỏ nhất có thể. Trả về số phần tử của từng nhóm. */
export function splitEvenly(sizes: number[], parts: number): number[] {
  const group = (limit: number) => {
    const counts: number[] = [];
    let sum = Infinity;
    for (const size of sizes) {
      if (sum + size > limit) {
        counts.push(0);
        sum = 0;
      }
      sum += size;
      counts[counts.length - 1]++;
    }
    return counts;
  };
  let low = Math.max(0, ...sizes);
  let high = sizes.reduce((a, b) => a + b, 0);
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (group(mid).length <= parts) high = mid;
    else low = mid + 1;
  }
  return group(low);
}

/** `previous`: lịch cũ khi xếp lại. Việc đã xong được giữ, việc chưa xong được xếp lại từ hôm nay. */
export function buildPlan(stages: PlanStage[], examDate: string, weekdays: number[], previous: PlanTask[] = [], now = new Date()): PlanTask[] {
  const today = dayKey(now);
  const days = studyDays(today, examDate, weekdays);
  if (!days.length) return [];
  const finalCount = days.length < 3 ? 0 : Math.min(7, Math.max(1, Math.round(days.length / 5)));
  const learning = days.slice(0, days.length - finalCount);
  const final = days.slice(days.length - finalCount);

  const topics = stages.flatMap((s) => s.topics.map((t) => ({ ...t, stage: s.id })));
  const isDone = (task: PlanTask) => (task.kind === "study" ? Boolean(topics.find((t) => t.id === task.topic)?.doneAt) : Boolean(task.doneAt));
  const kept = previous.filter(isDone);
  const tasks: PlanTask[] = [];
  const add = (date: string, kind: TaskKind, minutes: number, stage: string | null = null, topic: string | null = null) =>
    tasks.push({ date, kind, topic, stage, minutes, doneAt: null });

  // Ít chủ đề hơn số ngày thì giãn đều ra.
  const todo = topics.filter((t) => !t.doneAt);
  const groups = splitEvenly(todo.map((t) => t.minutes), learning.length);
  const lastStudy = new Map<string, string>();
  let next = 0;
  groups.forEach((count, i) => {
    const date = learning[Math.floor((i * learning.length) / groups.length)];
    for (const topic of todo.slice(next, next + count)) {
      add(date, "study", topic.minutes, topic.stage, topic.id);
      lastStudy.set(topic.stage, date);
    }
    next += count;
  });

  for (const stage of stages) {
    const doneDays = stage.topics.flatMap((t) => (t.doneAt ? [dayKey(t.doneAt)] : [])).sort();
    const learnedOn = lastStudy.get(stage.id) ?? doneDays.at(-1);
    if (!learnedOn) continue;
    const reviewed = kept.filter((t) => t.kind === "review" && t.stage === stage.id).length;
    let after = "";
    for (const offset of REVIEW_AFTER_DAYS.slice(reviewed)) {
      const date = learning.find((d) => d >= addDays(learnedOn, offset) && d > after);
      if (!date) break;
      add(date, "review", MINUTES.review, stage.id);
      after = date;
    }
  }

  final.forEach((date, i) => {
    if (i % 3 === 0) add(date, "exam", MINUTES.exam);
    add(date, "mistakes", MINUTES.mistakes);
    add(date, "cards", MINUTES.cards);
  });
  if (!final.length) add(days.at(-1)!, "mistakes", MINUTES.mistakes);

  // Xếp lại lịch trong ngày: việc đã làm hôm nay không bị giao thêm lần nữa.
  const fresh = tasks.filter((t) => !kept.some((k) => k.date === t.date && k.kind === t.kind && k.stage === t.stage && k.topic === t.topic));
  return [...kept, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
}
