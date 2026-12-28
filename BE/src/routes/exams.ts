import { Router } from "express";
import { isValidObjectId, type Types } from "mongoose";
import { Exam } from "../models/Exam.js";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { gradeAnswers, needsAi, parseAnswer, storedCorrect } from "../quiz/grade.js";
import { ApiError, assertObjectId, notFound, validationError } from "../utils/http.js";
import { tryAiCall } from "../utils/rateLimit.js";

/** Thi thử có đếm giờ: trộn câu từ các quiz đã tạo của nhiều ghi chú, không gọi AI. */
export const examsRouter = Router();

const MAX_QUESTIONS = 100;
const MAX_MINUTES = 180;
/** Cho trễ vài giây vì mạng chậm. */
const GRACE_MS = 30_000;

type ExamDoc = InstanceType<typeof Exam>;

/** Câu hỏi dùng được của tôi, gom theo ghi chú (bỏ câu bị báo sai và câu trùng nhau). */
async function questionPool(owner: Types.ObjectId) {
  const quizzes = await Quiz.find({ owner }, { note: 1, questions: 1 }).lean();
  const notes = await Note.find({ _id: { $in: quizzes.map((q) => q.note) } }, { title: 1, subject: 1, owner: 1 }).lean();
  return notes
    .map((note) => {
      const unique = new Map<string, (typeof quizzes)[number]["questions"][number]>();
      for (const quiz of quizzes) {
        if (String(quiz.note) !== String(note._id)) continue;
        for (const q of quiz.questions) if (!q.flagged) unique.set(q.question.trim().toLowerCase(), q);
      }
      return {
        noteId: String(note._id),
        title: note.title,
        // Ghi chú được chia sẻ thuộc môn của người khác.
        subjectId: String(note.owner) === String(owner) ? String(note.subject) : null,
        questions: [...unique.values()],
      };
    })
    .filter((n) => n.questions.length > 0)
    .sort((a, b) => a.title.localeCompare(b.title, "vi"));
}

function shuffle<T>(items: T[]) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Bài chưa nộp thì không kèm đáp án. */
function examJson(exam: ExamDoc) {
  const done = Boolean(exam.submittedAt);
  return {
    id: String(exam._id),
    minutes: exam.minutes,
    startedAt: exam.startedAt,
    // Tính ở server để đồng hồ máy người dùng sai giờ cũng không ảnh hưởng.
    secondsLeft: done ? 0 : Math.max(0, Math.ceil((exam.endsAt.getTime() - Date.now()) / 1000)),
    submittedAt: exam.submittedAt,
    late: exam.late,
    score: exam.score,
    total: exam.questions.length,
    questions: exam.questions.map((q) => ({
      id: String(q._id),
      noteTitle: q.noteTitle,
      type: q.type,
      question: q.question,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
      ...(done && {
        selectedKey: q.selectedKey ?? null,
        correctKey: q.correctKey ?? null,
        text: q.text ?? null,
        acceptedAnswers: q.acceptedAnswers ?? [],
        gradedBy: q.gradedBy ?? null,
        feedback: q.feedback ?? "",
        isCorrect: storedCorrect(q, q),
        explanation: q.explanation,
        quote: q.quote,
        noteId: q.noteId,
      }),
    })),
  };
}

async function findExam(id: string, owner: Types.ObjectId) {
  assertObjectId(id, "exam");
  const exam = await Exam.findOne({ _id: id, owner });
  if (!exam) throw notFound("exam");
  return exam;
}

/** Các ghi chú có câu hỏi để chọn khi tạo bài thi. */
examsRouter.get("/sources", async (req, res) => {
  const pool = await questionPool(req.user!._id);
  res.json({ data: pool.map(({ questions, ...note }) => ({ ...note, questions: questions.length })) });
});

/** Lịch sử thi (mới nhất trước), không kèm câu hỏi. */
examsRouter.get("/", async (req, res) => {
  const exams = await Exam.find({ owner: req.user!._id }).sort({ startedAt: -1 }).limit(50);
  res.json({
    data: exams.map((exam) => {
      const { questions, ...rest } = examJson(exam);
      return { ...rest, notes: [...new Set(questions.map((q) => q.noteTitle))] };
    }),
  });
});

/** Tạo bài thi: {noteIds, count, minutes}. Ít câu hơn yêu cầu thì lấy hết số câu đang có. */
examsRouter.post("/", async (req, res) => {
  const { noteIds, count, minutes } = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const ids = Array.isArray(noteIds) ? noteIds.filter((id): id is string => typeof id === "string" && isValidObjectId(id)) : [];
  if (!ids.length) errors.noteIds = "Hãy chọn ít nhất một ghi chú.";
  if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > MAX_QUESTIONS) {
    errors.count = `Số câu phải từ 1 đến ${MAX_QUESTIONS}.`;
  }
  if (!Number.isInteger(minutes) || (minutes as number) < 1 || (minutes as number) > MAX_MINUTES) {
    errors.minutes = `Thời gian phải từ 1 đến ${MAX_MINUTES} phút.`;
  }
  if (Object.keys(errors).length) throw validationError(errors);

  const pool = (await questionPool(req.user!._id)).filter((n) => ids.includes(n.noteId));
  const all = pool.flatMap((n) =>
    n.questions.map((q) => ({
      noteTitle: n.title,
      type: q.type ?? "choice",
      question: q.question,
      options: q.options,
      correctKey: q.correctKey,
      acceptedAnswers: q.acceptedAnswers,
      explanation: q.explanation,
      quote: q.quote,
      noteId: n.noteId,
    })),
  );
  if (!all.length) throw validationError({ noteIds: "Các ghi chú đã chọn chưa có câu hỏi quiz nào." });

  const now = new Date();
  const exam = await Exam.create({
    owner: req.user!._id,
    questions: shuffle(all).slice(0, count as number),
    minutes: minutes as number,
    startedAt: now,
    endsAt: new Date(now.getTime() + (minutes as number) * 60_000),
  });
  res.status(201).json({ data: examJson(exam) });
});

examsRouter.get("/:id", async (req, res) => {
  res.json({ data: examJson(await findExam(String(req.params.id), req.user!._id)) });
});

/** Nộp bài: {answers: {questionId: "A" hoặc chữ đã gõ}}, câu bỏ trống tính là sai. */
examsRouter.post("/:id/submit", async (req, res) => {
  const exam = await findExam(String(req.params.id), req.user!._id);
  const submitted = new ApiError(409, "EXAM_SUBMITTED", "Bài thi này đã nộp rồi.");
  if (exam.submittedAt) throw submitted;
  const answers = (req.body?.answers ?? {}) as Record<string, unknown>;
  // Giờ nộp tính trước khi AI chấm, vì chấm câu trả lời ngắn có thể mất vài chục giây.
  const now = new Date();
  const items = exam.questions.map((question) => {
    const value = answers[String(question._id)];
    const blank = value === undefined || value === null || (typeof value === "string" && !value.trim());
    return { question, answer: blank ? null : parseAnswer(question, { selectedKey: value, text: value }) };
  });
  // Hết lượt gọi AI thì vẫn cho nộp, vì bắt chờ một phút có thể làm bài thi bị trễ giờ. Câu trả lời ngắn để người học tự chấm.
  const useAi = !items.some(({ question, answer }) => needsAi(question, answer)) || tryAiCall(req);
  const graded = await gradeAnswers(items, useAi);
  graded.forEach((result, i) => exam.questions[i].set(result));
  const saved = await Exam.findOneAndUpdate(
    // Hai tab nộp cùng lúc thì chỉ lần đầu được tính.
    { _id: exam._id, submittedAt: null },
    {
      questions: exam.questions,
      submittedAt: now,
      late: now.getTime() > exam.endsAt.getTime() + GRACE_MS,
      score: graded.filter((g) => g.isCorrect).length,
    },
    { returnDocument: "after" },
  );
  if (!saved) throw submitted;
  res.json({ data: examJson(saved) });
});

/** Người học tự chấm lại câu gõ chữ của bài đã nộp: {isCorrect}. */
examsRouter.patch("/:id/questions/:questionId", async (req, res) => {
  const exam = await findExam(String(req.params.id), req.user!._id);
  const isCorrect: unknown = req.body?.isCorrect;
  if (typeof isCorrect !== "boolean") throw validationError({ isCorrect: "isCorrect phải là true hoặc false." });
  const question = exam.questions.find((q) => String(q._id) === req.params.questionId);
  if (!exam.submittedAt || !question) throw notFound("question");
  if (typeof question.text !== "string") {
    throw new ApiError(409, "NOT_SELF_GRADED", "Chỉ tự chấm lại được câu điền từ và trả lời ngắn.");
  }
  question.set({ isCorrect, gradedBy: "self" });
  exam.score = exam.questions.filter((q) => storedCorrect(q, q)).length;
  await exam.save();
  res.json({ data: { questionId: String(question._id), isCorrect, gradedBy: "self", score: exam.score } });
});

examsRouter.delete("/:id", async (req, res) => {
  await (await findExam(String(req.params.id), req.user!._id)).deleteOne();
  res.status(204).end();
});
