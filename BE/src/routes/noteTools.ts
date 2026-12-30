import { Router } from "express";
import type { Types } from "mongoose";
import { replyWithAi } from "../ai/aiTask.js";
import { assertTurnActive } from "../ai/queue.js";
import { answerQuestion, FLASHCARD_COUNT, generateFlashcards } from "../ai/index.js";
import { FlashcardDeck } from "../models/FlashcardDeck.js";
import { NoteQuestion } from "../models/NoteQuestion.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { ApiError, assertObjectId, notFound, toJson, validationError } from "../utils/http.js";
import { assertLongEnough, findReadableNote } from "./notes.js";
import { noteText } from "../utils/noteContent.js";
import { assertNoteStillExists } from "../utils/noteGuards.js";
import { isDue, previewDays, RATINGS, review, type Rating } from "../utils/schedule.js";

/**
 * Công cụ học trên một ghi chú (chủ ghi chú và người được chia sẻ đều dùng được, dữ liệu riêng từng người):
 * thẻ ghi nhớ AI và hỏi đáp AI. Gắn vào /api/v1/notes.
 */
export const noteToolsRouter = Router();

type DeckDoc = InstanceType<typeof FlashcardDeck>;

const deckJson = (deck: DeckDoc) => ({
  id: String(deck._id),
  noteId: String(deck.note),
  model: deck.model,
  createdAt: deck.createdAt,
  updatedAt: deck.updatedAt,
  cards: deck.cards.map((c) => ({
    id: String(c._id),
    front: c.front,
    back: c.back,
    known: c.known,
    dueAt: c.dueAt,
    due: isDue(c),
    nextDays: previewDays(c),
  })),
});

/* ---------- Thẻ ghi nhớ ---------- */

noteToolsRouter.get("/:id/flashcards", async (req, res) => {
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  const deck = await FlashcardDeck.findOne({ note: note._id, owner: me });
  res.json({ data: deck ? deckJson(deck) : null });
});

/** Tạo (hoặc tạo lại, thay bộ cũ) bộ thẻ ghi nhớ bằng AI. Body {count?} 5–20, mặc định 10. */
noteToolsRouter.post("/:id/flashcards", aiRateLimit, async (req, res) => {
  const count = Number(req.body?.count ?? FLASHCARD_COUNT);
  if (!Number.isInteger(count) || count < 5 || count > 20) {
    throw validationError({ count: "Số thẻ phải từ 5 đến 20." });
  }
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  assertLongEnough(note);
  await replyWithAi(req, res, { kind: "flashcards", title: note.title, noteId: String(note._id) }, async () => {
    const { cards, model } = await generateFlashcards(noteText(note.content), count);
    await assertNoteStillExists(note._id);
    assertTurnActive();
    const deck = await FlashcardDeck.findOneAndUpdate(
      { note: note._id, owner: me },
      { cards, model },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return { status: 201, data: deckJson(deck) };
  });
});

const CARD_MAX = 100;

function readCardBody(body: unknown) {
  const { front, back } = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (typeof front !== "string" || !front.trim() || front.trim().length > 300) errors.front = "Mặt trước bắt buộc, tối đa 300 ký tự.";
  if (typeof back !== "string" || !back.trim() || back.trim().length > 600) errors.back = "Mặt sau bắt buộc, tối đa 600 ký tự.";
  if (Object.keys(errors).length) throw validationError(errors);
  return { front: (front as string).trim(), back: (back as string).trim() };
}

async function findDeck(noteId: string, owner: Types.ObjectId) {
  assertObjectId(noteId, "note");
  const deck = await FlashcardDeck.findOne({ note: noteId, owner });
  if (!deck) throw notFound("flashcard deck");
  return deck;
}

/** Tự thêm một thẻ vào bộ: body {front, back}. */
noteToolsRouter.post("/:id/flashcards/cards", async (req, res) => {
  const deck = await findDeck(String(req.params.id), req.user!._id);
  if (deck.cards.length >= CARD_MAX) throw new ApiError(409, "DECK_FULL", `Mỗi bộ có tối đa ${CARD_MAX} thẻ.`);
  deck.cards.push(readCardBody(req.body));
  await deck.save();
  res.status(201).json({ data: deckJson(deck) });
});

/**
 * Tự đánh giá khi ôn thẻ ({rating}: again, hard, good, easy; tự xếp lịch ôn kế tiếp) hoặc sửa nội dung thẻ ({front, back}).
 * Vẫn nhận {known} như trước: true = good, false = again.
 */
noteToolsRouter.patch("/:id/flashcards/cards/:cardId", async (req, res) => {
  const deck = await findDeck(String(req.params.id), req.user!._id);
  const card = deck.cards.id(String(req.params.cardId));
  if (!card) throw notFound("flashcard");
  const { known, rating = known === true ? "good" : known === false ? "again" : undefined } = req.body ?? {};
  if (req.body?.front !== undefined || req.body?.back !== undefined) card.set(readCardBody(req.body));
  else if (RATINGS.includes(rating as Rating)) card.set(review(card, rating as Rating));
  else throw validationError({ rating: "rating phải là again, hard, good hoặc easy." });
  await deck.save();
  res.json({ data: deckJson(deck) });
});

/** Xóa một thẻ sai. Xóa thẻ cuối cùng thì xóa luôn bộ thẻ (data = null). */
noteToolsRouter.delete("/:id/flashcards/cards/:cardId", async (req, res) => {
  const deck = await findDeck(String(req.params.id), req.user!._id);
  const card = deck.cards.id(String(req.params.cardId));
  if (!card) throw notFound("flashcard");
  deck.cards.pull(card._id);
  if (deck.cards.length) await deck.save();
  else await deck.deleteOne();
  res.json({ data: deck.cards.length ? deckJson(deck) : null });
});

/** Đặt lại toàn bộ thẻ về "chưa nhớ" để ôn lại từ đầu. */
noteToolsRouter.post("/:id/flashcards/reset", async (req, res) => {
  const deck = await findDeck(String(req.params.id), req.user!._id);
  deck.cards.forEach((c) => c.set({ known: false, dueAt: null, stability: null, difficulty: null, reviewedAt: null, box: 0 }));
  await deck.save();
  res.json({ data: deckJson(deck) });
});

/* ---------- Hỏi đáp AI ---------- */

const QUESTION_HISTORY = 20;

noteToolsRouter.get("/:id/questions", async (req, res) => {
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  const items = await NoteQuestion.find({ note: note._id, owner: me }).sort({ createdAt: -1 }).limit(QUESTION_HISTORY);
  res.json({ data: items.map(toJson) });
});

/** Hỏi AI một câu về ghi chú: body {question} 3–500 ký tự. AI chỉ trả lời dựa trên ghi chú. */
noteToolsRouter.post("/:id/questions", aiRateLimit, async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 3 || question.length > 500) {
    throw validationError({ question: "Câu hỏi cần 3–500 ký tự." });
  }
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  assertLongEnough(note);
  await replyWithAi(req, res, { kind: "question", title: question, noteId: String(note._id) }, async () => {
    const { answer, found, quotes, model } = await answerQuestion(noteText(note.content), question);
    await assertNoteStillExists(note._id);
    assertTurnActive();
    const item = await NoteQuestion.create({
      note: note._id,
      owner: me,
      question,
      answer,
      found,
      quotes: quotes.map((text) => ({ noteId: String(note._id), text })),
      model,
    });
    return { status: 201, data: toJson(item) };
  });
});

/** Xóa lịch sử hỏi đáp của mình trên ghi chú này. */
noteToolsRouter.delete("/:id/questions", async (req, res) => {
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  await NoteQuestion.deleteMany({ note: note._id, owner: me });
  res.status(204).end();
});
