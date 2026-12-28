import { Router } from "express";
import type { Types } from "mongoose";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { ApiError, assertObjectId, notFound, validationError } from "../utils/http.js";

export const quizzesRouter = Router();

type QuizDoc = InstanceType<typeof Quiz>;

/** Quiz không kèm correctKey, explanation và quote vì lộ đáp án (mục 2.3). */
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
      flagged: q.flagged,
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
  // Ghi chú đang ở thùng rác thì quiz của nó cũng tạm ẩn.
  if (!quiz || !(await Note.exists({ _id: quiz.note }))) throw notFound("quiz");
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
      quote: q.quote,
    };
  });
  const score = results.filter((r) => r.isCorrect).length;
  const submittedAt = new Date();

  quiz.attempts.push({
    score,
    total: results.length,
    answers: results.map(({ questionId, selectedKey, isCorrect }) => ({ questionId, selectedKey, isCorrect })),
    submittedAt,
  });
  await quiz.save();

  res.json({ data: { quizId: String(quiz._id), score, total: results.length, submittedAt, results } });
});

/** Xem lại lần làm thứ `index` (đếm từ 0, theo thứ tự trong quiz.attempts). */
quizzesRouter.get("/:id/attempts/:index", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const attempt = /^\d+$/.test(req.params.index) ? quiz.attempts[Number(req.params.index)] : undefined;
  if (!attempt) throw notFound("attempt");
  const results = attempt.answers.flatMap((a) => {
    const q = quiz.questions.id(a.questionId!);
    if (!q) return []; // câu đã bị xóa khỏi quiz
    return {
      questionId: String(q._id),
      question: q.question,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
      selectedKey: a.selectedKey,
      correctKey: q.correctKey,
      // Lần làm cũ chưa lưu isCorrect thì so với đáp án hiện tại.
      isCorrect: a.isCorrect ?? a.selectedKey === q.correctKey,
      explanation: q.explanation,
      quote: q.quote,
      // Câu hỏi đã được sửa sau lần làm này nên đáp án có thể khác lúc làm.
      edited: Boolean(q.editedAt && q.editedAt > attempt.submittedAt),
    };
  });
  res.json({
    data: {
      quizId: String(quiz._id),
      noteId: String(quiz.note),
      score: attempt.score,
      total: attempt.total,
      submittedAt: attempt.submittedAt,
      deletedQuestions: attempt.answers.length - results.length,
      results,
    },
  });
});

/* ---------- Sửa, xóa, báo sai câu hỏi do AI tạo ---------- */

type QuestionDoc = QuizDoc["questions"][number];

const fullQuestion = (q: QuestionDoc) => ({
  id: String(q._id),
  question: q.question,
  options: q.options.map((o) => ({ key: o.key, text: o.text })),
  correctKey: q.correctKey,
  explanation: q.explanation,
  quote: q.quote,
  flagged: q.flagged,
});

/** Câu hỏi kèm đáp án, dùng cho trang sửa quiz và xuất file. */
quizzesRouter.get("/:id/questions", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  res.json({ data: { quizId: String(quiz._id), noteId: String(quiz.note), questions: quiz.questions.map(fullQuestion) } });
});

function findQuestion(quiz: QuizDoc, id: string) {
  assertObjectId(id, "question");
  const question = quiz.questions.id(id);
  if (!question) throw notFound("question");
  return question;
}

/** Báo sai ({flagged}) hoặc sửa cả câu ({question, options: {A,B,C,D}, correctKey, explanation}). */
quizzesRouter.patch("/:id/questions/:questionId", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const target = findQuestion(quiz, req.params.questionId);
  const { flagged, question, options, correctKey, explanation } = (req.body ?? {}) as Record<string, unknown>;

  if (typeof flagged === "boolean") target.flagged = flagged;
  if (question !== undefined) {
    const errors: Record<string, string> = {};
    const isText = (value: unknown, max: number): value is string =>
      typeof value === "string" && !!value.trim() && value.trim().length <= max;
    const texts = ["A", "B", "C", "D"].map((key) => (options as Record<string, unknown> | undefined)?.[key]);
    if (!isText(question, 1000)) errors.question = "Câu hỏi bắt buộc, tối đa 1000 ký tự.";
    if (!texts.every((t) => isText(t, 500))) errors.options = "Cần đủ 4 phương án, mỗi phương án tối đa 500 ký tự.";
    else if (new Set(texts.map((t) => (t as string).trim().toLowerCase())).size < 4) errors.options = "Các phương án không được trùng nhau.";
    if (!["A", "B", "C", "D"].includes(correctKey as string)) errors.correctKey = "Hãy chọn đáp án đúng.";
    if (typeof explanation !== "string" || explanation.length > 2000) errors.explanation = "Giải thích tối đa 2000 ký tự.";
    if (Object.keys(errors).length) throw validationError(errors);
    target.set({
      question: (question as string).trim(),
      options: texts.map((t, i) => ({ key: "ABCD"[i], text: (t as string).trim() })),
      correctKey,
      explanation: (explanation as string).trim(),
      editedAt: new Date(),
      // Đã sửa xong thì không còn bị báo sai.
      flagged: false,
      // Người học đã tự kiểm tra câu này nên bỏ cảnh báo thiếu câu trích.
      quote: target.quote ?? undefined,
    });
  } else if (typeof flagged !== "boolean") {
    throw validationError({ flagged: "Cần flagged hoặc nội dung câu hỏi." });
  }
  await quiz.save();
  res.json({ data: fullQuestion(target) });
});

quizzesRouter.delete("/:id/questions/:questionId", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const target = findQuestion(quiz, req.params.questionId);
  if (quiz.questions.length === 1) {
    throw new ApiError(409, "LAST_QUESTION", "Quiz chỉ còn một câu. Hãy xóa cả quiz thay vì xóa câu này.");
  }
  quiz.questions.pull(target._id);
  await quiz.save();
  res.status(204).end();
});

quizzesRouter.delete("/:id", async (req, res) => {
  await (await findQuiz(req.params.id, req.user!._id)).deleteOne();
  res.status(204).end();
});
