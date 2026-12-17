import { Router } from "express";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { Subject } from "../models/Subject.js";
import { findMistakes } from "./review.js";

/** Thống kê cá nhân cho trang Tổng quan: số ghi chú, quiz, lần làm và điểm trung bình theo môn. */
export const statsRouter = Router();

const percent = (score: number, total: number) => (total ? Math.round((score / total) * 100) : null);

statsRouter.get("/", async (req, res) => {
  const me = req.user!._id;
  const [subjects, notes, quizzes] = await Promise.all([
    Subject.find({ owner: me }).sort({ name: 1 }).lean(),
    Note.find({ owner: me }, { title: 1, subject: 1, aiSummary: 1 }).lean(),
    Quiz.find({ owner: me }, { note: 1, attempts: 1 }).lean(),
  ]);
  // Quiz làm trên ghi chú được chia sẻ: lấy thêm tiêu đề ghi chú đó.
  const sharedNotes = await Note.find(
    { _id: { $in: quizzes.map((q) => q.note) }, owner: { $ne: me } },
    { title: 1, subject: 1, aiSummary: 1 },
  ).lean();

  const noteById = new Map([...notes, ...sharedNotes].map((n) => [String(n._id), n]));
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
  const attempts: { quizId: string; noteId: string; noteTitle: string; score: number; total: number; submittedAt: Date }[] = [];
  for (const quiz of quizzes) {
    const note = noteById.get(String(quiz.note));
    const row = note ? bySubject.get(String(note.subject)) : undefined;
    if (row) row.quizzes++;
    for (const a of quiz.attempts) {
      score += a.score ?? 0;
      total += a.total ?? 0;
      if (row) {
        row.attempts++;
        row.score += a.score ?? 0;
        row.total += a.total ?? 0;
      }
      attempts.push({
        quizId: String(quiz._id),
        noteId: String(quiz.note),
        noteTitle: note?.title ?? "(ghi chú đã xóa)",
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
      },
      bySubject: [...bySubject.values()].map(({ score, total, ...row }) => ({ ...row, averageScore: percent(score, total) })),
      recentAttempts: attempts.slice(0, 5),
    },
  });
});
