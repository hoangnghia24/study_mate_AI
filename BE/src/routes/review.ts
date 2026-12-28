import { Router } from "express";
import { isValidObjectId, type Types } from "mongoose";
import { FlashcardDeck } from "../models/FlashcardDeck.js";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { gradeAnswers, needsAi, parseAnswer, storedCorrect } from "../quiz/grade.js";
import { isTextType } from "../quiz/answerFields.js";
import { notFound } from "../utils/http.js";
import { takeAiCall } from "../utils/rateLimit.js";
import { isDue, previewDays } from "../utils/schedule.js";

/** Ôn câu sai: gom các câu trả lời sai ở mọi quiz của người học để luyện lại. */
export const reviewRouter = Router();

/**
 * Câu sai = lần làm gần nhất có câu đó chọn sai, và người học chưa trả lời đúng lại ở trang ôn tập sau lần đó.
 * Làm lại quiz và chọn đúng thì câu tự biến mất khỏi danh sách.
 */
export async function findMistakes(owner: Types.ObjectId | string, noteId?: string) {
  const filter: Record<string, unknown> = { owner, "attempts.0": { $exists: true } };
  if (noteId) filter.note = noteId;
  const quizzes = await Quiz.find(filter).lean();
  const notes = await Note.find(
    { _id: { $in: quizzes.map((q) => q.note) }, $or: [{ owner }, { sharedWith: owner }] },
    { title: 1 },
  ).lean();
  const titleById = new Map(notes.map((n) => [String(n._id), n.title]));

  const mistakes = [];
  for (const quiz of quizzes) {
    // Không thấy ghi chú = đang ở thùng rác hoặc chủ đã bỏ chia sẻ: tạm ẩn câu sai của nó.
    const noteTitle = titleById.get(String(quiz.note));
    if (noteTitle === undefined) continue;
    // Lần làm mới nhất nằm cuối mảng attempts.
    const attempts = [...quiz.attempts].sort((a, b) => new Date(a.submittedAt!).getTime() - new Date(b.submittedAt!).getTime());
    for (const q of quiz.questions) {
      if (q.flagged) continue; // câu người học đã báo sai
      const id = String(q._id);
      let last: { selectedKey: string | null; text: string | null; isCorrect: boolean; submittedAt: Date } | null = null;
      for (const a of attempts) {
        const answer = a.answers.find((x) => x.questionId === id);
        if (!answer?.selectedKey && !answer?.text) continue;
        last = {
          selectedKey: answer.selectedKey ?? null,
          text: answer.text ?? null,
          // Câu chọn đáp án so với đáp án hiện tại (có thể đã được sửa); câu gõ chữ giữ kết quả đã chấm.
          isCorrect: isTextType(q.type) ? storedCorrect(answer, q) : answer.selectedKey === q.correctKey,
          submittedAt: a.submittedAt!,
        };
      }
      if (!last || last.isCorrect) continue;
      if (q.masteredAt && q.masteredAt >= last.submittedAt) continue;
      mistakes.push({
        questionId: id,
        quizId: String(quiz._id),
        noteId: String(quiz.note),
        noteTitle,
        type: q.type ?? "choice",
        question: q.question,
        options: q.options.map((o) => ({ key: o.key, text: o.text })),
        lastSelectedKey: last.selectedKey,
        lastText: last.text,
        lastWrongAt: last.submittedAt,
      });
    }
  }
  mistakes.sort((a, b) => new Date(b.lastWrongAt).getTime() - new Date(a.lastWrongAt).getTime());
  return mistakes;
}

/** Thẻ tới ngày ôn (kể cả thẻ mới) của các ghi chú còn xem được. */
export async function findDueCards(owner: Types.ObjectId) {
  const decks = await FlashcardDeck.find({ owner }).lean();
  const notes = await Note.find(
    { _id: { $in: decks.map((d) => d.note) }, $or: [{ owner }, { sharedWith: owner }] },
    { title: 1 },
  ).lean();
  const titleById = new Map(notes.map((n) => [String(n._id), n.title]));
  const now = new Date();
  return decks
    .flatMap((deck) => {
      const noteTitle = titleById.get(String(deck.note));
      if (noteTitle === undefined) return [];
      return deck.cards.filter((c) => isDue(c, now)).map((c) => ({
        id: String(c._id),
        noteId: String(deck.note),
        noteTitle,
        front: c.front,
        back: c.back,
        dueAt: c.dueAt ?? null,
        nextDays: previewDays(c, now),
      }));
    })
    // Thẻ quá hạn lâu nhất trước, thẻ mới sau cùng.
    .sort((a, b) => (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity) || 0);
}

/** GET /review/flashcards: các thẻ cần ôn hôm nay từ mọi ghi chú. */
reviewRouter.get("/flashcards", async (req, res) => {
  res.json({ data: await findDueCards(req.user!._id) });
});

/** GET /review/mistakes?noteId=: danh sách câu sai (không kèm đáp án đúng, giống quiz). */
reviewRouter.get("/mistakes", async (req, res) => {
  const noteId = typeof req.query.noteId === "string" && req.query.noteId ? req.query.noteId : undefined;
  if (noteId && !isValidObjectId(noteId)) throw notFound("note");
  const mistakes = await findMistakes(req.user!._id, noteId);
  // Nhóm theo ghi chú để frontend hiện bộ lọc.
  const byNote = new Map<string, { noteId: string; noteTitle: string; count: number }>();
  for (const m of mistakes) {
    const row = byNote.get(m.noteId) ?? { noteId: m.noteId, noteTitle: m.noteTitle, count: 0 };
    row.count++;
    byNote.set(m.noteId, row);
  }
  res.json({ data: mistakes, meta: { total: mistakes.length, notes: [...byNote.values()] } });
});

/**
 * POST /review/mistakes/:questionId {selectedKey} hoặc {text}: trả lời lại một câu sai; đúng thì câu được đánh dấu đã thuộc.
 * {selfCorrect: true}: người học tự chấm câu gõ chữ là đúng sau khi so với đáp án mẫu.
 */
reviewRouter.post("/mistakes/:questionId", async (req, res) => {
  const { questionId } = req.params;
  if (!isValidObjectId(questionId)) throw notFound("question");
  const quiz = await Quiz.findOne({ owner: req.user!._id, "questions._id": questionId });
  const question = quiz?.questions.id(questionId);
  if (!quiz || !question) throw notFound("question");

  const selfCorrect = req.body?.selfCorrect === true && isTextType(question.type);
  const answer = selfCorrect ? null : parseAnswer(question, req.body ?? {}, isTextType(question.type) ? "text" : "selectedKey");
  if (needsAi(question, answer)) takeAiCall(req);
  const graded = selfCorrect ? { isCorrect: true, gradedBy: "self" as const } : (await gradeAnswers([{ question, answer }]))[0];
  if (graded.isCorrect) {
    // Chỉ ghi trường này vì trong lúc AI chấm, quiz có thể đã được làm lại hoặc sửa.
    await Quiz.updateOne({ _id: quiz._id, "questions._id": questionId }, { $set: { "questions.$.masteredAt": new Date() } });
  }
  res.json({
    data: {
      questionId,
      selectedKey: answer?.selectedKey ?? null,
      text: answer?.text ?? null,
      correctKey: question.correctKey ?? null,
      acceptedAnswers: question.acceptedAnswers ?? [],
      isCorrect: graded.isCorrect,
      gradedBy: graded.gradedBy ?? null,
      feedback: "feedback" in graded ? graded.feedback : "",
      explanation: question.explanation,
      quote: question.quote,
    },
  });
});
