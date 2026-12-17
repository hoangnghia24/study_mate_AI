import { Router } from "express";
import { answerQuestion, FLASHCARD_COUNT, generateFlashcards } from "../ai/index.js";
import { FlashcardDeck } from "../models/FlashcardDeck.js";
import { NoteQuestion } from "../models/NoteQuestion.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { assertObjectId, notFound, toJson, validationError } from "../utils/http.js";
import { assertLongEnough, findReadableNote } from "./notes.js";
import { noteText } from "../utils/noteContent.js";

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
  cards: deck.cards.map((c) => ({ id: String(c._id), front: c.front, back: c.back, known: c.known })),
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
  const { cards, model } = await generateFlashcards(noteText(note.content), count);
  const deck = await FlashcardDeck.findOneAndUpdate(
    { note: note._id, owner: me },
    { cards, model },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  res.status(201).json({ data: deckJson(deck) });
});

/** Đánh dấu một thẻ đã nhớ / chưa nhớ: body {known: boolean}. */
noteToolsRouter.patch("/:id/flashcards/cards/:cardId", async (req, res) => {
  const known = req.body?.known;
  if (typeof known !== "boolean") throw validationError({ known: "known phải là true hoặc false." });
  const me = req.user!._id;
  assertObjectId(String(req.params.id), "note");
  const deck = await FlashcardDeck.findOne({ note: req.params.id, owner: me });
  const card = deck?.cards.id(String(req.params.cardId));
  if (!deck || !card) throw notFound("flashcard");
  card.known = known;
  await deck.save();
  res.json({ data: deckJson(deck) });
});

/** Đặt lại toàn bộ thẻ về "chưa nhớ" để ôn lại từ đầu. */
noteToolsRouter.post("/:id/flashcards/reset", async (req, res) => {
  assertObjectId(String(req.params.id), "note");
  const deck = await FlashcardDeck.findOne({ note: req.params.id, owner: req.user!._id });
  if (!deck) throw notFound("flashcard deck");
  deck.cards.forEach((c) => (c.known = false));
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
  const { answer, found, model } = await answerQuestion(noteText(note.content), question);
  const item = await NoteQuestion.create({ note: note._id, owner: me, question, answer, found, model });
  res.status(201).json({ data: toJson(item) });
});

/** Xóa lịch sử hỏi đáp của mình trên ghi chú này. */
noteToolsRouter.delete("/:id/questions", async (req, res) => {
  const me = req.user!._id;
  const note = await findReadableNote(String(req.params.id), me);
  await NoteQuestion.deleteMany({ note: note._id, owner: me });
  res.status(204).end();
});
