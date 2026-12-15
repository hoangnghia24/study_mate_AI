import { Router } from "express";
import type { Types } from "mongoose";
import { Quiz } from "../models/Quiz.js";
import { assertObjectId, notFound, validationError } from "../utils/http.js";

export const quizzesRouter = Router();

type QuizDoc = InstanceType<typeof Quiz>;

/** Quiz không kèm correctKey và explanation (mục 2.3). */
export function publicQuiz(quiz: QuizDoc) {
  return {
    id: String(quiz._id),
    noteId: String(quiz.note),
    model: quiz.model,
    createdAt: quiz.createdAt,
    questions: quiz.questions.map((q) => ({
      id: String(q._id),
      question: q.question,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
    })),
    attempts: quiz.attempts.map((a) => ({
      score: a.score,
      total: a.total,
      submittedAt: a.submittedAt,
    })),
  };
}

/** Mỗi người chỉ xem và làm quiz do chính mình tạo. */
async function findQuiz(id: string, owner: Types.ObjectId) {
  assertObjectId(id, "quiz");
  const quiz = await Quiz.findOne({ _id: id, owner });
  if (!quiz) throw notFound("quiz");
  return quiz;
}

quizzesRouter.get("/", async (req, res) => {
  const { noteId } = req.query;
  if (typeof noteId !== "string" || !noteId) {
    throw validationError({ noteId: "noteId là bắt buộc." });
  }
  assertObjectId(noteId, "note");
  const quizzes = await Quiz.find({ note: noteId, owner: req.user!._id }).sort({ createdAt: -1 });
  res.json({ data: quizzes.map(publicQuiz) });
});

quizzesRouter.get("/:id", async (req, res) => {
  res.json({ data: publicQuiz(await findQuiz(req.params.id, req.user!._id)) });
});

quizzesRouter.post("/:id/submit", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const answers: unknown = req.body?.answers;
  const byQuestion = new Map<string, string>();

  if (Array.isArray(answers)) {
    for (const answer of answers) {
      const questionId = answer?.questionId;
      const selectedKey = answer?.selectedKey;
      if (typeof questionId !== "string" || !["A", "B", "C", "D"].includes(selectedKey)) {
        throw validationError({ answers: "Mỗi câu trả lời cần questionId và selectedKey A–D." });
      }
      if (byQuestion.has(questionId)) {
        throw validationError({ answers: `Câu ${questionId} bị trả lời trùng.` });
      }
      byQuestion.set(questionId, selectedKey);
    }
  }
  const ids = quiz.questions.map((q) => String(q._id));
  if (byQuestion.size !== ids.length || !ids.every((id) => byQuestion.has(id))) {
    throw validationError({ answers: "Cần trả lời đúng một lần cho mỗi câu hỏi." });
  }

  const results = quiz.questions.map((q) => {
    const selectedKey = byQuestion.get(String(q._id))!;
    return {
      questionId: String(q._id),
      question: q.question,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
      selectedKey,
      correctKey: q.correctKey,
      isCorrect: selectedKey === q.correctKey,
      explanation: q.explanation,
    };
  });
  const score = results.filter((r) => r.isCorrect).length;
  const submittedAt = new Date();

  quiz.attempts.push({
    score,
    total: results.length,
    answers: results.map(({ questionId, selectedKey }) => ({ questionId, selectedKey })),
    submittedAt,
  });
  await quiz.save();

  res.json({ data: { quizId: String(quiz._id), score, total: results.length, submittedAt, results } });
});
