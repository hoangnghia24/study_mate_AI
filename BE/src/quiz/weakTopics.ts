/** Tìm chủ đề người học hay sai từ các lần làm quiz. */
import type { Types } from "mongoose";
import { type QuizFocus, topicKey } from "../ai/topics.js";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { validationError } from "../utils/http.js";
import { storedCorrect } from "./grade.js";

/** Chỉ xét chừng này câu mới nhất của mỗi chủ đề, để làm tốt quiz mới thì chủ đề hết yếu. */
const RECENT_QUESTIONS = 10;
/** Đúng dưới 70% các câu gần đây thì coi là phần yếu. */
const WEAK_BELOW = 0.7;
const MAX_MISSED = 10;
const MAX_AVOID = 40;

type Id = Types.ObjectId | string;
export type TopicStat = { topic: string; total: number; wrong: number; weak: boolean; missed: string[] };
export type NoteTopics = {
  noteId: string;
  noteTitle: string;
  topics: TopicStat[];
  /** Số câu đã làm nhưng chưa có chủ đề. */
  untagged: { quizId: string; questionId: string; question: string }[];
};

/** Thống kê theo chủ đề của từng ghi chú còn xem được; mỗi câu lấy kết quả ở lần làm mới nhất, bỏ câu bị báo sai. */
export async function topicStats(owner: Types.ObjectId, noteId?: Id): Promise<NoteTopics[]> {
  const quizzes = await Quiz.find({ owner, "attempts.0": { $exists: true }, ...(noteId && { note: noteId }) }).lean();
  const notes = await Note.find(
    { _id: { $in: quizzes.map((q) => q.note) }, $or: [{ owner }, { sharedWith: owner }] },
    { title: 1 },
  ).lean();

  return notes.map((note) => {
    const byTopic = new Map<string, { topic: string; answers: { question: string; isCorrect: boolean; at: number }[] }>();
    const untagged: NoteTopics["untagged"] = [];
    for (const quiz of quizzes) {
      if (String(quiz.note) !== String(note._id)) continue;
      for (const q of quiz.questions) {
        if (q.flagged) continue;
        const id = String(q._id);
        let last: { isCorrect: boolean; at: number } | null = null;
        for (const attempt of quiz.attempts) {
          const answer = attempt.answers.find((a) => a.questionId === id);
          const at = attempt.submittedAt.getTime();
          if (answer && (!last || at >= last.at)) last = { isCorrect: storedCorrect(answer, q), at };
        }
        if (!last) continue;
        if (!q.topic) {
          untagged.push({ quizId: String(quiz._id), questionId: id, question: q.question });
          continue;
        }
        const row = byTopic.get(topicKey(q.topic)) ?? { topic: q.topic, answers: [] };
        row.answers.push({ question: q.question, ...last });
        byTopic.set(topicKey(q.topic), row);
      }
    }
    const topics = [...byTopic.values()].map(({ topic, answers }) => {
      const recent = answers.sort((a, b) => b.at - a.at).slice(0, RECENT_QUESTIONS);
      const missed = recent.filter((a) => !a.isCorrect).map((a) => a.question);
      const total = recent.length;
      return { topic, total, wrong: missed.length, weak: (total - missed.length) / total < WEAK_BELOW, missed };
    });
    // Yếu nhất trước: sai nhiều câu hơn, rồi tới tỷ lệ sai cao hơn.
    topics.sort((a, b) => b.wrong - a.wrong || b.wrong / b.total - a.wrong / a.total || a.topic.localeCompare(b.topic, "vi"));
    return { noteId: String(note._id), noteTitle: note.title, topics, untagged };
  });
}

/** Chủ đề đã dùng ở các quiz của tôi trong ghi chú này. */
export async function knownTopics(owner: Types.ObjectId, noteId: Id) {
  const quizzes = await Quiz.find({ owner, note: noteId }, { "questions.topic": 1 }).lean();
  const topics = quizzes.flatMap((quiz) => quiz.questions.map((q) => q.topic ?? "")).filter(Boolean);
  return [...new Map(topics.map((t) => [topicKey(t), t])).values()].slice(-20);
}

/** Thông tin gửi kèm khi tạo quiz. Có `topics` thì là quiz theo phần yếu: chỉ nhận chủ đề người học đã từng làm. */
export async function quizFocus(owner: Types.ObjectId, noteId: Types.ObjectId, topics: unknown): Promise<QuizFocus> {
  if (topics === undefined) return { knownTopics: await knownTopics(owner, noteId) };
  const wanted = new Set(Array.isArray(topics) ? topics.filter((t) => typeof t === "string").map(topicKey) : []);
  const [stats] = await topicStats(owner, noteId);
  const chosen = (stats?.topics ?? []).filter((t) => wanted.has(topicKey(t.topic)));
  if (!chosen.length) throw validationError({ topics: "Hãy chọn ít nhất một chủ đề bạn đã làm quiz." });
  const missed = chosen.flatMap((t) => t.missed).slice(0, MAX_MISSED);
  const quizzes = await Quiz.find({ owner, note: noteId }, { "questions.question": 1, "questions.topic": 1 }).sort({ createdAt: -1 }).lean();
  const avoid = quizzes
    .flatMap((quiz) => quiz.questions)
    .filter((q) => wanted.has(topicKey(q.topic ?? "")) && !missed.includes(q.question))
    .map((q) => q.question);
  return { topics: chosen.map((t) => t.topic), missed, avoid: [...new Set(avoid)].slice(0, MAX_AVOID) };
}
