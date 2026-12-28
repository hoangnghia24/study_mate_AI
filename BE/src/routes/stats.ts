import { Router } from "express";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { Subject } from "../models/Subject.js";
import { findDueCards, findMistakes } from "./review.js";
import { DAY, dayKey } from "../utils/schedule.js";

/** Thống kê cá nhân cho trang Tổng quan: số ghi chú, quiz, lần làm và điểm trung bình theo môn. */
export const statsRouter = Router();

const percent = (score: number, total: number) => (total ? Math.round((score / total) * 100) : null);

statsRouter.get("/", async (req, res) => {
  const me = req.user!._id;
  const [subjects, notes, allQuizzes] = await Promise.all([
    Subject.find({ owner: me }).sort({ name: 1 }).lean(),
    Note.find({ owner: me }, { title: 1, subject: 1, aiSummary: 1 }).lean(),
    Quiz.find({ owner: me }, { note: 1, attempts: 1 }).lean(),
  ]);
  // Quiz làm trên ghi chú được chia sẻ: lấy thêm tiêu đề ghi chú đó.
  const sharedNotes = await Note.find(
    { _id: { $in: allQuizzes.map((q) => q.note) }, owner: { $ne: me } },
    { title: 1, subject: 1, sharedWith: 1 },
  ).lean();
  // Ghi chú đã bị bỏ chia sẻ: điểm cũ vẫn tính nhưng không cho biết tên ghi chú nữa.
  const revoked = new Set(sharedNotes.filter((n) => !n.sharedWith.some((id) => id.equals(me))).map((n) => String(n._id)));

  const noteById = new Map([...notes, ...sharedNotes].map((n) => [String(n._id), n]));
  // Quiz của ghi chú trong thùng rác tạm thời không tính.
  const quizzes = allQuizzes.filter((q) => noteById.has(String(q.note)));
  const bySubject = new Map(
    subjects.map((s) => [
      String(s._id),
      { subjectId: String(s._id), name: s.name, color: s.color, notes: 0, quizzes: 0, attempts: 0, score: 0, total: 0 },
    ]),
  );
  for (const note of notes) {
    const row = bySubject.get(String(note.subject));
    if (row) row.notes++;
  }

  let score = 0;
  let total = 0;
  const attempts: { quizId: string; noteId: string | null; noteTitle: string | null; score: number; total: number; submittedAt: Date }[] = [];
  // Điểm theo từng ngày và môn trong 12 tuần gần nhất, để vẽ biểu đồ tiến bộ.
  const since = Date.now() - 12 * 7 * DAY;
  const daily = new Map<string, { date: string; subjectId: string | null; score: number; total: number }>();
  for (const quiz of quizzes) {
    const note = noteById.get(String(quiz.note))!;
    const row = bySubject.get(String(note.subject));
    if (row) row.quizzes++;
    for (const a of quiz.attempts) {
      score += a.score ?? 0;
      total += a.total ?? 0;
      if (row) {
        row.attempts++;
        row.score += a.score ?? 0;
        row.total += a.total ?? 0;
      }
      if (a.submittedAt.getTime() >= since) {
        const date = dayKey(a.submittedAt);
        const subjectId = row?.subjectId ?? null;
        const day = daily.get(`${date} ${subjectId}`) ?? { date, subjectId, score: 0, total: 0 };
        day.score += a.score ?? 0;
        day.total += a.total ?? 0;
        daily.set(`${date} ${subjectId}`, day);
      }
      attempts.push({
        quizId: String(quiz._id),
        noteId: revoked.has(String(quiz.note)) ? null : String(quiz.note),
        noteTitle: revoked.has(String(quiz.note)) ? null : note.title,
        score: a.score ?? 0,
        total: a.total ?? 0,
        submittedAt: a.submittedAt,
      });
    }
  }
  attempts.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

  res.json({
    data: {
      totals: {
        subjects: subjects.length,
        notes: notes.length,
        notesWithSummary: notes.filter((n) => n.aiSummary).length,
        quizzes: quizzes.length,
        attempts: attempts.length,
        averageScore: percent(score, total),
        // Số câu đang sai cần ôn lại (trang "Ôn câu sai").
        mistakes: (await findMistakes(me)).length,
        // Số thẻ ghi nhớ tới ngày ôn (trang "Ôn thẻ").
        dueCards: (await findDueCards(me)).length,
      },
      bySubject: [...bySubject.values()].map(({ score, total, ...row }) => ({ ...row, averageScore: percent(score, total) })),
      recentAttempts: attempts.slice(0, 5),
      progress: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    },
  });
});
