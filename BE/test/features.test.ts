/** Test tích hợp cho tính năng mới: thẻ ghi nhớ AI, hỏi đáp AI về ghi chú, ôn câu sai. */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { resetAiRateLimit } from "../src/utils/rateLimit.js";
import { ollama, setup } from "./helpers.js";

const ctx = await setup();
const api = request(ctx.app);
const V = "/api/v1";
after(() => ctx.teardown());
beforeEach(() => {
  resetAiRateLimit();
  ollama.mode = "ok";
});

function as(token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) => api.get(url).set(auth),
    post: (url: string) => api.post(url).set(auth),
    patch: (url: string) => api.patch(url).set(auth),
    delete: (url: string) => api.delete(url).set(auth),
  };
}

async function register(name: string, email: string) {
  const res = await api.post(`${V}/auth/register`).send({ name, email, password: "meo-an-ca-7" });
  assert.equal(res.status, 201);
  return as(res.body.data.token);
}

const content =
  "Mô hình TCP/IP gồm bốn tầng: ứng dụng, giao vận, internet và truy cập mạng. Mạng máy tính dùng giao thức để truyền dữ liệu.";
const an = await register("An", "an@feat.vn");
const binh = await register("Bình", "binh@feat.vn");
const subjectId = (await an.post(`${V}/subjects`).send({ name: "Mạng" })).body.data.id;
const noteId = (await an.post(`${V}/notes`).send({ title: "TCP/IP", content, subjectId })).body.data.id;
const shortNoteId = (await an.post(`${V}/notes`).send({ title: "Ngắn", content: "Quá ngắn", subjectId })).body.data.id;

describe("Thẻ ghi nhớ AI", () => {
  test("chưa có bộ thẻ thì trả null", async () => {
    const res = await an.get(`${V}/notes/${noteId}/flashcards`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data, null);
  });

  test("tạo bộ thẻ 10 thẻ mặc định, số thẻ tự chọn 5–20", async () => {
    const res = await an.post(`${V}/notes/${noteId}/flashcards`).send({});
    assert.equal(res.status, 201);
    assert.equal(res.body.data.cards.length, 10);
    assert.deepEqual(Object.keys(res.body.data.cards[0]).sort(), ["back", "due", "dueAt", "front", "id", "known", "nextDays"]);
    assert.equal(res.body.data.cards[0].known, false);
    assert.equal((await an.post(`${V}/notes/${noteId}/flashcards`).send({ count: 4 })).status, 400);
    assert.equal((await an.post(`${V}/notes/${noteId}/flashcards`).send({ count: 21 })).status, 400);
  });

  test("đánh dấu đã nhớ, đặt lại; tạo lại thì thay bộ cũ", async () => {
    const deck = (await an.get(`${V}/notes/${noteId}/flashcards`)).body.data;
    const cardId = deck.cards[0].id;
    const marked = await an.patch(`${V}/notes/${noteId}/flashcards/cards/${cardId}`).send({ known: true });
    assert.equal(marked.status, 200);
    assert.equal(marked.body.data.cards[0].known, true);
    assert.equal((await an.patch(`${V}/notes/${noteId}/flashcards/cards/${cardId}`).send({ known: "yes" })).status, 400);
    assert.equal((await an.patch(`${V}/notes/${noteId}/flashcards/cards/000000000000000000000000`).send({ known: true })).status, 404);
    const reset = await an.post(`${V}/notes/${noteId}/flashcards/reset`);
    assert.ok(reset.body.data.cards.every((c: { known: boolean }) => !c.known));

    const again = await an.post(`${V}/notes/${noteId}/flashcards`).send({ count: 5 });
    assert.equal(again.body.data.id, deck.id);
    assert.equal(again.body.data.cards.length, 5);
  });

  test("ghi chú quá ngắn trả 422, AI sai định dạng trả 502", async () => {
    assert.equal((await an.post(`${V}/notes/${shortNoteId}/flashcards`).send({})).body.error.code, "NOTE_CONTENT_TOO_SHORT");
    ollama.mode = "invalid";
    assert.equal((await an.post(`${V}/notes/${noteId}/flashcards`).send({})).status, 502);
  });

  test("người không được chia sẻ không xem được; được chia sẻ thì có bộ thẻ riêng", async () => {
    assert.equal((await binh.get(`${V}/notes/${noteId}/flashcards`)).status, 404);
    await an.post(`${V}/notes/${noteId}/share`).send({ email: "binh@feat.vn" });
    assert.equal((await binh.get(`${V}/notes/${noteId}/flashcards`)).body.data, null);
    const own = await binh.post(`${V}/notes/${noteId}/flashcards`).send({});
    assert.equal(own.status, 201);
    assert.equal((await an.get(`${V}/notes/${noteId}/flashcards`)).body.data.cards.length, 5);
  });
});

describe("Hỏi đáp AI về ghi chú", () => {
  test("hỏi và lưu lịch sử, câu mới nhất ở đầu", async () => {
    const res = await an.post(`${V}/notes/${noteId}/questions`).send({ question: "TCP/IP có mấy tầng?" });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.found, true);
    assert.equal(res.body.data.answer, "TCP/IP có bốn tầng.");
    // Prompt gửi kèm nội dung ghi chú và câu hỏi.
    assert.ok(ollama.calls.at(-1)!.content.includes("TCP/IP có mấy tầng?"));
    assert.ok(ollama.calls.at(-1)!.content.includes("bốn tầng: ứng dụng"));

    const off = await an.post(`${V}/notes/${noteId}/questions`).send({ question: "Câu hỏi ngoài lề về lịch sử?" });
    assert.equal(off.body.data.found, false);
    const list = await an.get(`${V}/notes/${noteId}/questions`);
    assert.equal(list.body.data.length, 2);
    assert.equal(list.body.data[0].question, "Câu hỏi ngoài lề về lịch sử?");
  });

  test("câu hỏi quá ngắn/dài trả 400", async () => {
    assert.equal((await an.post(`${V}/notes/${noteId}/questions`).send({ question: "a" })).status, 400);
    assert.equal((await an.post(`${V}/notes/${noteId}/questions`).send({ question: "x".repeat(501) })).status, 400);
  });

  test("lịch sử riêng từng người, xóa được lịch sử của mình", async () => {
    assert.equal((await binh.get(`${V}/notes/${noteId}/questions`)).body.data.length, 0);
    await binh.post(`${V}/notes/${noteId}/questions`).send({ question: "Giao thức là gì?" });
    assert.equal((await an.delete(`${V}/notes/${noteId}/questions`)).status, 204);
    assert.equal((await an.get(`${V}/notes/${noteId}/questions`)).body.data.length, 0);
    assert.equal((await binh.get(`${V}/notes/${noteId}/questions`)).body.data.length, 1);
  });
});

describe("Ôn câu sai", () => {
  let quiz: { id: string; questions: { id: string }[] };
  before(async () => {
    resetAiRateLimit();
    quiz = (await an.post(`${V}/notes/${noteId}/quizzes`).send({ count: 4 })).body.data;
  });

  async function submit(pick: (i: number) => "right" | "wrong") {
    // Lấy đáp án đúng bằng một lần nộp thử không được — dùng DB để biết correctKey.
    const { Quiz } = await import("../src/models/Quiz.js");
    const doc = await Quiz.findById(quiz.id);
    const answers = doc!.questions.map((q, i) => {
      const wrong = ["A", "B", "C", "D"].find((k) => k !== q.correctKey)!;
      return { questionId: String(q._id), selectedKey: pick(i) === "right" ? q.correctKey : wrong };
    });
    const res = await an.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    assert.equal(res.status, 200);
    return doc!;
  }

  test("câu sai ở lần làm gần nhất hiện trong danh sách, không lộ đáp án", async () => {
    await submit((i) => (i < 2 ? "wrong" : "right"));
    const res = await an.get(`${V}/review/mistakes`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 2);
    assert.equal(res.body.meta.notes[0].noteTitle, "TCP/IP");
    assert.equal(res.body.data[0].correctKey, undefined);
    assert.equal(res.body.data[0].explanation, undefined);
    assert.equal((await an.get(`${V}/stats`)).body.data.totals.mistakes, 2);
    // Người khác không thấy câu sai của tôi.
    assert.equal((await binh.get(`${V}/review/mistakes`)).body.data.length, 0);
  });

  test("trả lời sai thì vẫn còn; trả lời đúng thì câu biến mất", async () => {
    const doc = await submit((i) => (i < 2 ? "wrong" : "right"));
    const q = doc.questions[0];
    const wrongKey = ["A", "B", "C", "D"].find((k) => k !== q.correctKey && k !== "X")!;
    const wrong = await an.post(`${V}/review/mistakes/${q._id}`).send({ selectedKey: wrongKey });
    assert.equal(wrong.body.data.isCorrect, false);
    assert.equal(wrong.body.data.correctKey, q.correctKey);
    assert.equal((await an.get(`${V}/review/mistakes`)).body.data.length, 2);

    const right = await an.post(`${V}/review/mistakes/${q._id}`).send({ selectedKey: q.correctKey });
    assert.equal(right.body.data.isCorrect, true);
    assert.equal((await an.get(`${V}/review/mistakes`)).body.data.length, 1);
  });

  test("làm lại quiz và sai lại thì câu đã thuộc hiện lại; làm đúng hết thì danh sách trống", async () => {
    await submit(() => "wrong");
    assert.equal((await an.get(`${V}/review/mistakes`)).body.data.length, 4);
    assert.equal((await an.get(`${V}/review/mistakes`).query({ noteId: shortNoteId })).body.data.length, 0);
    await submit(() => "right");
    assert.equal((await an.get(`${V}/review/mistakes`)).body.data.length, 0);
  });

  test("dữ liệu sai trả 400/404; câu của người khác trả 404", async () => {
    const qid = quiz.questions[0].id;
    assert.equal((await an.post(`${V}/review/mistakes/${qid}`).send({ selectedKey: "E" })).status, 400);
    assert.equal((await an.post(`${V}/review/mistakes/abc`).send({ selectedKey: "A" })).status, 404);
    assert.equal((await binh.post(`${V}/review/mistakes/${qid}`).send({ selectedKey: "A" })).status, 404);
  });

  test("xóa hẳn ghi chú (khỏi thùng rác) thì xóa cả bộ thẻ và lịch sử hỏi đáp", async () => {
    const { FlashcardDeck } = await import("../src/models/FlashcardDeck.js");
    const { NoteQuestion } = await import("../src/models/NoteQuestion.js");
    assert.ok((await FlashcardDeck.countDocuments({ note: noteId })) > 0);
    assert.equal((await an.delete(`${V}/notes/${noteId}`)).status, 204);
    assert.ok((await FlashcardDeck.countDocuments({ note: noteId })) > 0); // còn trong thùng rác thì giữ lại
    assert.equal((await an.delete(`${V}/notes/trash/${noteId}`)).status, 204);
    assert.equal(await FlashcardDeck.countDocuments({ note: noteId }), 0);
    assert.equal(await NoteQuestion.countDocuments({ note: noteId }), 0);
  });
});
