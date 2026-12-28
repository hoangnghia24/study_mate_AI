import { Router } from "express";
import type { Types } from "mongoose";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { isTextType } from "../quiz/answerFields.js";
import { type Answer, type GradedAnswer, gradeAnswers, needsAi, parseAnswer, storedCorrect } from "../quiz/grade.js";
import { matchesText } from "../quiz/textMatch.js";
import { ApiError, assertObjectId, notFound, validationError } from "../utils/http.js";
import { takeAiCall } from "../utils/rateLimit.js";

export const quizzesRouter = Router();

type QuizDoc = InstanceType<typeof Quiz>;
type QuestionDoc = QuizDoc["questions"][number];
type SavedAnswer = QuizDoc["attempts"][number]["answers"][number];

/** Quiz không kèm correctKey, explanation và quote vì lộ đáp án (mục 2.3). */
export function publicQuiz(quiz: QuizDoc) {
  return {
    id: String(quiz._id),
    noteId: String(quiz.note),
    model: quiz.model,
    createdAt: quiz.createdAt,
    focusTopics: quiz.focusTopics ?? [],
    questions: quiz.questions.map((q) => ({
      id: String(q._id),
      type: q.type,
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

/** Một câu trong kết quả: câu hỏi kèm đáp án và câu trả lời của người học. */
const resultJson = (q: QuestionDoc, a: SavedAnswer | GradedAnswer) => ({
  questionId: String(q._id),
  type: q.type,
  topic: q.topic,
  question: q.question,
  options: q.options.map((o) => ({ key: o.key, text: o.text })),
  selectedKey: a.selectedKey ?? null,
  correctKey: q.correctKey ?? null,
  text: a.text ?? null,
  acceptedAnswers: q.acceptedAnswers ?? [],
  gradedBy: a.gradedBy ?? null,
  feedback: a.feedback ?? "",
  isCorrect: storedCorrect(a, q),
  explanation: q.explanation,
  quote: q.quote,
});

/** Nộp bài: mỗi câu {questionId, selectedKey} (chọn đáp án) hoặc {questionId, text} (điền từ, trả lời ngắn). */
quizzesRouter.post("/:id/submit", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const answers: unknown = req.body?.answers;
  const byQuestion = new Map<string, Answer>();
  const incomplete = () => validationError({ answers: "Cần trả lời đúng một lần cho mỗi câu hỏi." });

  if (Array.isArray(answers)) {
    for (const answer of answers) {
      const questionId = answer?.questionId;
      if (typeof questionId !== "string") throw validationError({ answers: "Mỗi câu trả lời cần questionId." });
      if (byQuestion.has(questionId)) throw validationError({ answers: `Câu ${questionId} bị trả lời trùng.` });
      const question = quiz.questions.find((q) => String(q._id) === questionId);
      if (!question) throw incomplete();
      byQuestion.set(questionId, parseAnswer(question, answer));
    }
  }
  if (byQuestion.size !== quiz.questions.length) throw incomplete();

  const items = quiz.questions.map((question) => ({ question, answer: byQuestion.get(String(question._id))! }));
  if (items.some(({ question, answer }) => needsAi(question, answer))) takeAiCall(req);
  const graded = await gradeAnswers(items);
  const score = graded.filter((r) => r.isCorrect).length;
  const submittedAt = new Date();
  const attempt = {
    score,
    total: graded.length,
    answers: graded.map((g, i) => ({ questionId: String(items[i].question._id), ...g })),
    submittedAt,
  };
  // AI chấm có thể mất vài chục giây: thêm lần làm bằng $push để không đè lên thay đổi trong lúc chờ.
  const saved = await Quiz.findByIdAndUpdate(quiz._id, { $push: { attempts: attempt } }, { returnDocument: "after" });
  if (!saved) throw notFound("quiz");

  res.json({
    data: {
      quizId: String(quiz._id),
      attemptIndex: saved.attempts.length - 1,
      score,
      total: graded.length,
      submittedAt,
      results: graded.map((g, i) => resultJson(items[i].question, g)),
    },
  });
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
      ...resultJson(q, a),
      // Câu hỏi đã được sửa sau lần làm này nên đáp án có thể khác lúc làm.
      edited: Boolean(q.editedAt && q.editedAt > attempt.submittedAt),
    };
  });
  res.json({
    data: {
      quizId: String(quiz._id),
      noteId: String(quiz.note),
      attemptIndex: Number(req.params.index),
      score: attempt.score,
      total: attempt.total,
      submittedAt: attempt.submittedAt,
      deletedQuestions: attempt.answers.length - results.length,
      results,
    },
  });
});

/** Người học tự chấm lại câu gõ chữ {isCorrect}, vì máy so chữ và AI chấm đều có thể nhầm. */
quizzesRouter.patch("/:id/attempts/:index/answers/:questionId", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const { index, questionId } = req.params;
  const isCorrect: unknown = req.body?.isCorrect;
  if (typeof isCorrect !== "boolean") throw validationError({ isCorrect: "isCorrect phải là true hoặc false." });
  const attempt = /^\d+$/.test(index) ? quiz.attempts[Number(index)] : undefined;
  const answer = attempt?.answers.find((a) => a.questionId === questionId);
  if (!attempt || !answer) throw notFound("attempt");
  if (typeof answer.text !== "string") {
    throw new ApiError(409, "NOT_SELF_GRADED", "Chỉ tự chấm lại được câu điền từ và trả lời ngắn.");
  }
  answer.set({ isCorrect, gradedBy: "self" });
  attempt.score = attempt.answers.filter((a) => a.isCorrect).length;
  await quiz.save();
  res.json({ data: { questionId, isCorrect, gradedBy: "self", score: attempt.score } });
});

/* ---------- Sửa, xóa, báo sai câu hỏi do AI tạo ---------- */

const fullQuestion = (q: QuestionDoc) => ({
  id: String(q._id),
  type: q.type,
  topic: q.topic,
  question: q.question,
  options: q.options.map((o) => ({ key: o.key, text: o.text })),
  correctKey: q.correctKey ?? null,
  acceptedAnswers: q.acceptedAnswers ?? [],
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

/**
 * Báo sai ({flagged}) hoặc sửa cả câu: {question, explanation} kèm {options: {A,B,C,D}, correctKey} với trắc nghiệm,
 * {correctKey} với đúng/sai, {acceptedAnswers} với điền từ và trả lời ngắn. Không đổi được dạng câu.
 */
quizzesRouter.patch("/:id/questions/:questionId", async (req, res) => {
  const quiz = await findQuiz(req.params.id, req.user!._id);
  const target = findQuestion(quiz, req.params.questionId);
  const { flagged, question, options, correctKey, acceptedAnswers, explanation } = (req.body ?? {}) as Record<string, unknown>;

  if (typeof flagged === "boolean") target.flagged = flagged;
  if (question !== undefined) {
    const errors: Record<string, string> = {};
    const isText = (value: unknown, max: number): value is string =>
      typeof value === "string" && !!value.trim() && value.trim().length <= max;
    if (!isText(question, 1000)) errors.question = "Câu hỏi bắt buộc, tối đa 1000 ký tự.";
    const update: Record<string, unknown> = {};
    if (isTextType(target.type)) {
      const given: unknown[] = Array.isArray(acceptedAnswers) ? acceptedAnswers : [];
      if (!given.length || given.length > 10 || !given.every((a) => isText(a, 1000))) {
        errors.acceptedAnswers = "Cần 1 đến 10 đáp án, mỗi đáp án tối đa 1000 ký tự.";
      } else if (!given.every((a) => matchesText(a as string, [a as string]))) {
        errors.acceptedAnswers = "Đáp án phải có chữ hoặc số.";
      }
      if (target.type === "fill" && isText(question, 1000) && question.split(/_{2,}/).length !== 2) {
        errors.question = "Câu điền từ cần đúng một chỗ trống, viết là _____.";
      }
      update.acceptedAnswers = given.map((a) => String(a).trim());
    } else {
      const keys = target.options.map((o) => o.key!);
      if (target.type !== "truefalse") {
        const texts = keys.map((key) => (options as Record<string, unknown> | undefined)?.[key]);
        if (!texts.every((t) => isText(t, 500))) errors.options = "Cần đủ 4 phương án, mỗi phương án tối đa 500 ký tự.";
        else if (new Set(texts.map((t) => (t as string).trim().toLowerCase())).size < keys.length) errors.options = "Các phương án không được trùng nhau.";
        update.options = keys.map((key, i) => ({ key, text: String(texts[i]).trim() }));
      }
      if (!keys.includes(correctKey as string)) errors.correctKey = "Hãy chọn đáp án đúng.";
      update.correctKey = correctKey;
    }
    if (typeof explanation !== "string" || explanation.length > 2000) errors.explanation = "Giải thích tối đa 2000 ký tự.";
    if (Object.keys(errors).length) throw validationError(errors);
    target.set({
      question: (question as string).trim(),
      ...update,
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
