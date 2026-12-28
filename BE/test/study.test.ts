/** Test cho nhóm tính năng bổ sung: tài khoản, thùng rác, sửa quiz/thẻ, lịch ôn, thi thử, hỏi theo môn, nhập Office/scan. */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import request from "supertest";
import { makePdf, ollama, setup } from "./helpers.js";

const ctx = await setup();
const { Exam } = await import("../src/models/Exam.js");
const { FlashcardDeck } = await import("../src/models/FlashcardDeck.js");
const { Note } = await import("../src/models/Note.js");
const { NoteIndex } = await import("../src/models/NoteIndex.js");
const { Quiz } = await import("../src/models/Quiz.js");
const { User } = await import("../src/models/User.js");
const { readDocx, readPptx } = await import("../src/pdf/officeText.js");
const { resetAiRateLimit, resetLoginLimit } = await import("../src/utils/rateLimit.js");
const { dayKey, isDue, previewDays, review } = await import("../src/utils/schedule.js");
const { splitChunks } = await import("../src/utils/subjectIndex.js");
const { purgeOldTrash } = await import("../src/utils/trash.js");

const api = request(ctx.app);
const V = "/api/v1";
after(() => ctx.teardown());
beforeEach(() => {
  resetAiRateLimit();
  resetLoginLimit();
  ollama.mode = "ok";
  ollama.vision = false;
});

const LONG = "Giao thức TCP là giao thức hướng kết nối, bắt tay ba bước SYN, SYN-ACK, ACK rồi mới truyền dữ liệu.";
type Auth = { Authorization: string };
const bearer = (token: string): Auth => ({ Authorization: `Bearer ${token}` });
async function register(name: string, email: string) {
  const res = await api.post(`${V}/auth/register`).send({ name, email, password: "meo-an-ca-7" });
  return { id: res.body.data.user.id as string, auth: bearer(res.body.data.token) };
}
const ha = await register("Hà", "ha@study.vn");
const nam = await register("Nam", "nam@study.vn");
const adminUser = await register("Quản trị", "admin@study.vn");
await User.updateOne({ _id: adminUser.id }, { role: "admin" });

const newSubject = async (auth: Auth, name: string) => (await api.post(`${V}/subjects`).set(auth).send({ name })).body.data.id as string;
async function newNote(auth: Auth, subjectId: string, title: string, content = LONG) {
  const res = await api.post(`${V}/notes`).set(auth).send({ title, content, subjectId });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id as string;
}
async function newQuiz(auth: Auth, noteId: string, count = 5) {
  const res = await api.post(`${V}/notes/${noteId}/quizzes`).set(auth).send({ count });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data as { id: string; questions: { id: string; question: string }[] };
}
const details = async (auth: Auth, quizId: string) =>
  (await api.get(`${V}/quizzes/${quizId}/questions`).set(auth)).body.data.questions as {
    id: string; question: string; options: { key: string; text: string }[]; correctKey: string; explanation: string; flagged: boolean;
  }[];
/** Làm quiz: các câu có vị trí trong `wrong` chọn sai, còn lại chọn đúng. */
async function submit(auth: Auth, quizId: string, wrong: number[] = []) {
  const answers = (await details(auth, quizId)).map((q, i) => ({
    questionId: q.id,
    selectedKey: wrong.includes(i) ? (q.correctKey === "A" ? "B" : "A") : q.correctKey,
  }));
  const res = await api.post(`${V}/quizzes/${quizId}/submit`).set(auth).send({ answers });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
}
const mang = await newSubject(ha.auth, "Mạng máy tính");

describe("Tài khoản", () => {
  test("đổi họ tên", async () => {
    const res = await api.patch(`${V}/auth/me`).set(nam.auth).send({ name: "  Nam Trần " });
    assert.equal(res.body.data.name, "Nam Trần");
    assert.equal((await api.patch(`${V}/auth/me`).set(nam.auth).send({ name: " " })).status, 400);
  });

  test("đổi mật khẩu: cần đúng mật khẩu cũ, thiết bị khác bị đăng xuất", async () => {
    const lan = await register("Lan", "lan@study.vn");
    const change = (body: object) => api.post(`${V}/auth/change-password`).set(lan.auth).send(body);
    assert.ok((await change({ currentPassword: "sai", newPassword: "cho-gam-trang" })).body.error.details.currentPassword);
    assert.ok((await change({ currentPassword: "meo-an-ca-7", newPassword: "abc" })).body.error.details.newPassword);
    const ok = await change({ currentPassword: "meo-an-ca-7", newPassword: "cho-gam-trang" });
    assert.equal(ok.status, 200);
    assert.equal((await api.get(`${V}/auth/me`).set(lan.auth)).status, 401);
    assert.equal((await api.get(`${V}/auth/me`).set(bearer(ok.body.data.token))).status, 200);
    const login = (password: string) => api.post(`${V}/auth/login`).send({ email: "lan@study.vn", password });
    assert.equal((await login("meo-an-ca-7")).status, 401);
    assert.equal((await login("cho-gam-trang")).status, 200);
  });

  test("nhập sai mật khẩu cũ quá 5 lần thì bị chặn", async () => {
    const send = () => api.post(`${V}/auth/change-password`).set(nam.auth).send({ currentPassword: "sai", newPassword: "cho-gam-trang" });
    for (let i = 0; i < 5; i++) assert.equal((await send()).status, 400);
    assert.equal((await send()).status, 429);
  });

  test("quên mật khẩu: quản trị thấy yêu cầu, tạo link, link dùng một lần", async () => {
    const minh = await register("Minh", "minh@study.vn");
    const forgot = (email: string) => api.post(`${V}/auth/forgot-password`).send({ email });
    const known = await forgot("minh@study.vn");
    const unknown = await forgot("khong-co@study.vn");
    assert.equal(known.status, 200);
    assert.deepEqual(known.body, unknown.body); // không lộ email nào đã đăng ký

    const list = await api.get(`${V}/admin/users?q=minh`).set(adminUser.auth);
    assert.ok(list.body.data[0].resetRequestedAt);
    assert.equal((await api.post(`${V}/admin/users/${minh.id}/reset-link`).set(ha.auth)).status, 403);
    const { link } = (await api.post(`${V}/admin/users/${minh.id}/reset-link`).set(adminUser.auth)).body.data;
    const token = new URL(link).searchParams.get("token");
    assert.ok(!JSON.stringify(await User.findById(minh.id).lean()).includes(token!)); // DB chỉ giữ mã băm

    const reset = (t: unknown, password = "ca-loi-nguoc-2") => api.post(`${V}/auth/reset-password`).send({ token: t, password });
    assert.equal((await reset("bia-dat")).body.error.code, "RESET_LINK_INVALID");
    assert.equal((await reset({ $ne: null })).body.error.code, "RESET_LINK_INVALID");
    assert.equal((await reset(token, "123")).body.error.code, "VALIDATION_ERROR");
    const done = await reset(token);
    assert.equal(done.status, 200);
    assert.equal((await api.get(`${V}/auth/me`).set(minh.auth)).status, 401); // phiên cũ bị đăng xuất
    assert.equal((await reset(token)).body.error.code, "RESET_LINK_INVALID");
    assert.equal((await api.post(`${V}/auth/login`).send({ email: "minh@study.vn", password: "ca-loi-nguoc-2" })).status, 200);
  });

  test("link hết hạn và tài khoản bị khóa thì không đặt lại được", async () => {
    const make = async () =>
      new URL((await api.post(`${V}/admin/users/${nam.id}/reset-link`).set(adminUser.auth)).body.data.link).searchParams.get("token");
    const reset = (token: unknown) => api.post(`${V}/auth/reset-password`).send({ token, password: "cho-gam-trang" });
    const expired = await make();
    await User.updateOne({ _id: nam.id }, { resetExpiresAt: new Date(Date.now() - 1000) });
    assert.equal((await reset(expired)).body.error.code, "RESET_LINK_INVALID");
    const token = await make();
    await User.updateOne({ _id: nam.id }, { locked: true });
    assert.equal((await reset(token)).body.error.code, "ACCOUNT_LOCKED");
    await User.updateOne({ _id: nam.id }, { locked: false });
  });
});

describe("Thùng rác", () => {
  test("xóa rồi khôi phục: quiz, thẻ, chia sẻ còn nguyên; trong thùng rác thì ẩn ở mọi nơi", async () => {
    const subjectId = await newSubject(ha.auth, "Môn thùng rác");
    const id = await newNote(ha.auth, subjectId, "Ghi chú sẽ xóa");
    const quiz = await newQuiz(ha.auth, id);
    await submit(ha.auth, quiz.id, [0]);
    await api.post(`${V}/notes/${id}/flashcards`).set(ha.auth).send({ count: 5 });
    await api.post(`${V}/notes/${id}/share`).set(ha.auth).send({ email: "nam@study.vn" });
    const updatedAt = (await api.get(`${V}/notes/${id}`).set(ha.auth)).body.data.updatedAt;
    const stats = async () => (await api.get(`${V}/stats`).set(ha.auth)).body.data.totals;
    const before = await stats();

    assert.equal((await api.delete(`${V}/notes/${id}`).set(nam.auth)).status, 403);
    assert.equal((await api.delete(`${V}/notes/${id}`).set(ha.auth)).status, 204);
    for (const path of [`notes/${id}`, `quizzes/${quiz.id}`, `notes/${id}/flashcards`]) {
      assert.equal((await api.get(`${V}/${path}`).set(ha.auth)).status, 404, path);
    }
    assert.equal((await api.get(`${V}/notes?scope=shared`).set(nam.auth)).body.meta.total, 0);
    const hidden = await stats();
    assert.equal(hidden.notes, before.notes - 1);
    assert.equal(hidden.quizzes, before.quizzes - 1);
    assert.equal(hidden.mistakes, before.mistakes - 1);
    assert.equal(hidden.dueCards, before.dueCards - 5);
    assert.equal((await api.delete(`${V}/subjects/${subjectId}`).set(ha.auth)).body.error.code, "SUBJECT_IN_TRASH");

    const trash = await api.get(`${V}/notes?scope=trash`).set(ha.auth);
    assert.deepEqual(trash.body.data.map((n: { id: string }) => n.id), [id]);
    assert.equal(trash.body.meta.trashDays, 30);
    assert.equal((await api.get(`${V}/notes?scope=trash`).set(nam.auth)).body.meta.total, 0);
    assert.equal((await api.post(`${V}/notes/trash/${id}/restore`).set(nam.auth)).status, 404);

    const restored = await api.post(`${V}/notes/trash/${id}/restore`).set(ha.auth);
    assert.equal(restored.status, 200);
    assert.equal(restored.body.data.updatedAt, updatedAt);
    assert.equal(restored.body.data.sharedWith.length, 1);
    assert.deepEqual(await stats(), before);
  });

  test("xóa hẳn: không đụng ghi chú đang dùng, xóa luôn quiz và thẻ", async () => {
    const id = await newNote(ha.auth, mang, "Xóa hẳn");
    const quiz = await newQuiz(ha.auth, id);
    assert.equal((await api.delete(`${V}/notes/trash/${id}`).set(ha.auth)).status, 404); // chưa ở thùng rác
    await api.delete(`${V}/notes/${id}`).set(ha.auth);
    assert.equal((await api.delete(`${V}/notes/trash/${id}`).set(nam.auth)).status, 404);
    assert.equal((await api.delete(`${V}/notes/trash/${id}`).set(ha.auth)).status, 204);
    assert.equal(await Quiz.countDocuments({ _id: quiz.id }), 0);
    assert.equal(await Note.countDocuments({ _id: id }).setOptions({ withDeleted: true }), 0);
  });

  test("dọn thùng rác chỉ xóa đồ của mình; quá 30 ngày thì tự xóa", async () => {
    const keep = await newNote(ha.auth, mang, "Đang dùng");
    const old = await newNote(ha.auth, mang, "Xóa đã lâu");
    const recent = await newNote(ha.auth, mang, "Mới xóa");
    for (const id of [old, recent]) await api.delete(`${V}/notes/${id}`).set(ha.auth);
    await Note.updateOne({ _id: old }, { deletedAt: new Date(Date.now() - 31 * 86400_000) }).setOptions({ withDeleted: true });
    assert.equal(await purgeOldTrash(), 1);
    await api.delete(`${V}/notes/trash`).set(nam.auth);
    const inTrash = async () => (await api.get(`${V}/notes?scope=trash`).set(ha.auth)).body.data.map((n: { id: string }) => n.id);
    assert.deepEqual(await inTrash(), [recent]);
    await api.delete(`${V}/notes/trash`).set(ha.auth);
    assert.deepEqual(await inTrash(), []);
    assert.equal((await api.get(`${V}/notes/${keep}`).set(ha.auth)).status, 200);
  });
});

describe("Quiz: xem lại lần làm, sửa, báo sai, xóa", () => {
  test("xem lại đúng lần làm; người khác không xem được", async () => {
    const quiz = await newQuiz(ha.auth, await newNote(ha.auth, mang, "Xem lại"));
    await submit(ha.auth, quiz.id, [0, 1]);
    await submit(ha.auth, quiz.id);
    const get = (i: string, auth = ha.auth) => api.get(`${V}/quizzes/${quiz.id}/attempts/${i}`).set(auth);
    const first = (await get("0")).body.data;
    assert.equal(first.score, 3);
    assert.deepEqual(first.results.map((r: { isCorrect: boolean }) => r.isCorrect), [false, false, true, true, true]);
    assert.ok(first.results[0].explanation);
    assert.equal((await get("1")).body.data.score, 5);
    for (const bad of ["2", "-1", "abc"]) assert.equal((await get(bad)).status, 404, bad);
    assert.equal((await get("0", nam.auth)).status, 404);
  });

  test("sửa đáp án: câu sai oan rời danh sách ôn, lần làm cũ giữ nguyên điểm và có dấu đã sửa", async () => {
    const quiz = await newQuiz(ha.auth, await newNote(ha.auth, mang, "Sửa đáp án"));
    await submit(ha.auth, quiz.id, [0]);
    const q = (await details(ha.auth, quiz.id))[0];
    const mistakes = async () =>
      (await api.get(`${V}/review/mistakes`).set(ha.auth)).body.data.some((m: { questionId: string }) => m.questionId === q.id);
    assert.equal(await mistakes(), true);

    const url = `${V}/quizzes/${quiz.id}/questions/${q.id}`;
    const body = {
      question: " Câu đã sửa? ",
      options: { A: "một", B: "hai", C: "ba", D: "bốn" },
      correctKey: q.correctKey === "A" ? "B" : "A",
      explanation: "",
    };
    const bad = await api.patch(url).set(ha.auth).send({ ...body, options: { A: "x", B: "X ", C: "ba", D: "bốn" }, correctKey: "E" });
    assert.deepEqual(Object.keys(bad.body.error.details).sort(), ["correctKey", "options"]);
    assert.equal((await api.patch(url).set(nam.auth).send(body)).status, 404);
    const ok = await api.patch(url).set(ha.auth).send(body);
    assert.equal(ok.body.data.question, "Câu đã sửa?");
    assert.equal(await mistakes(), false);
    const attempt = (await api.get(`${V}/quizzes/${quiz.id}/attempts/0`).set(ha.auth)).body.data;
    assert.equal(attempt.score, 4);
    assert.equal(attempt.results[0].isCorrect, false);
    assert.equal(attempt.results[0].edited, true);
    assert.equal(attempt.results[1].edited, false);
  });

  test("báo sai: câu không còn trong ôn câu sai; xóa câu, xóa quiz", async () => {
    const quiz = await newQuiz(ha.auth, await newNote(ha.auth, mang, "Báo sai"), 2);
    await submit(ha.auth, quiz.id, [0, 1]);
    const [q0, q1] = quiz.questions;
    const url = (id: string) => `${V}/quizzes/${quiz.id}/questions/${id}`;
    const mine = async () =>
      (await api.get(`${V}/review/mistakes`).set(ha.auth)).body.data.filter((m: { quizId: string }) => m.quizId === quiz.id).length;
    await api.patch(url(q0.id)).set(ha.auth).send({ flagged: true });
    assert.equal(await mine(), 1);
    assert.equal((await api.get(`${V}/quizzes/${quiz.id}`).set(ha.auth)).body.data.questions[0].flagged, true);
    await api.patch(url(q0.id)).set(ha.auth).send({ flagged: false });
    assert.equal(await mine(), 2);
    assert.equal((await api.patch(url(q0.id)).set(ha.auth).send({})).status, 400);

    assert.equal((await api.delete(url(q0.id)).set(ha.auth)).status, 204);
    const attempt = (await api.get(`${V}/quizzes/${quiz.id}/attempts/0`).set(ha.auth)).body.data;
    assert.equal(attempt.deletedQuestions, 1);
    assert.equal(attempt.results.length, 1);
    assert.equal((await api.delete(url(q1.id)).set(ha.auth)).body.error.code, "LAST_QUESTION");
    assert.equal((await api.delete(`${V}/quizzes/${quiz.id}`).set(nam.auth)).status, 404);
    assert.equal((await api.delete(`${V}/quizzes/${quiz.id}`).set(ha.auth)).status, 204);
    assert.equal((await api.get(`${V}/quizzes/${quiz.id}`).set(ha.auth)).status, 404);
  });
});

describe("Thẻ ghi nhớ: lịch ôn và sửa thẻ", () => {
  type Card = Parameters<typeof review>[0];
  const start = new Date("2026-03-01T16:30:00Z"); // 23:30 ngày 1/3 ở Việt Nam
  const daysUntil = (card: Card, now: Date) => (Date.parse(dayKey(card.dueAt!)) - Date.parse(dayKey(now))) / 86400_000;
  /** Ôn thẻ mới lần lượt theo các mức, mỗi lần đúng ngày hẹn; trả về các khoảng hẹn. */
  function study(ratings: Parameters<typeof review>[1][]) {
    let now = start;
    let card: Card = {};
    const gaps = ratings.map((rating) => {
      card = { ...card, ...review(card, rating, now) };
      const gap = daysUntil(card, now);
      now = card.dueAt!;
      return gap;
    });
    return { card, gaps, now };
  }

  test("FSRS: thẻ mới hẹn theo mức nhớ, tính ngày theo giờ Việt Nam", () => {
    assert.deepEqual(previewDays({}, start), { again: 0, hard: 1, good: 2, easy: 8 });
    const { card } = study(["good"]);
    assert.equal(card.dueAt!.toISOString(), "2026-03-02T17:00:00.000Z"); // 0 giờ ngày 3/3
    assert.equal(isDue(card, new Date("2026-03-02T16:59:00Z")), false);
  });

  test("người nhớ tốt được hẹn xa dần, người hay thấy khó ôn dày hơn, tối đa một năm", () => {
    const good = study(["good", "good", "good", "good"]).gaps;
    const hard = study(["hard", "hard", "hard", "hard"]).gaps;
    const easy = study(["easy", "easy", "easy", "easy"]).gaps;
    good.forEach((gap, i) => {
      if (i) assert.ok(gap > good[i - 1], String(good));
      assert.ok(hard[i] < gap && gap < easy[i], `${hard} | ${good} | ${easy}`);
    });
    assert.equal(study(Array(8).fill("easy")).gaps.at(-1), 365);
  });

  test("quên thì ôn lại ngay và lần hẹn sau gần hơn nhiều; quên nhiều lần thì thẻ khó dần", () => {
    const { card, gaps, now } = study(["good", "good", "good"]);
    const forgot = { ...card, ...review(card, "again", now) };
    assert.equal(forgot.known, false);
    assert.equal(isDue(forgot, now), true);
    const relearned = { ...forgot, ...review(forgot, "good", now) };
    assert.ok(daysUntil(relearned, now) >= 1 && daysUntil(relearned, now) < gaps[2]);
    assert.ok(relearned.difficulty! > card.difficulty!);
  });

  test("ôn thêm trong ngày mà vẫn nhớ thì giữ lịch; ôn sớm hôm khác không kéo lịch lại gần", () => {
    const { card } = study(["good"]);
    for (const rating of ["hard", "good", "easy"] as const) {
      assert.deepEqual(review(card, rating, start), { known: true, dueAt: card.dueAt });
    }
    const learned = study(["good", "good", "good"]);
    const early = new Date(learned.now.getTime() - 5 * 86400_000);
    assert.ok(review(learned.card, "good", early).dueAt >= learned.card.dueAt!);
  });

  test("thẻ có lịch cố định cũ giữ ngày hẹn, lần ôn sau tính tiếp từ khoảng hẹn cũ", () => {
    const dueAt = new Date("2026-03-14T17:00:00Z");
    const old = { known: true, box: 4, dueAt }; // nấc 4: hẹn 14 ngày
    assert.equal(isDue(old, new Date("2026-03-14T16:00:00Z")), false);
    const next = previewDays(old, dueAt);
    assert.ok(next.hard > 14 && next.good > next.hard && next.easy > next.good, JSON.stringify(next));
    assert.deepEqual(previewDays({ known: false, box: 0, dueAt }, dueAt), previewDays({}, dueAt)); // từng quên: như thẻ mới
  });

  test("API nhận bốn mức, trả số ngày hẹn của từng mức; đặt lại thì thành thẻ mới", async () => {
    const id = await newNote(ha.auth, await newSubject(ha.auth, "Lịch FSRS"), "Thẻ FSRS");
    const deck = (await api.post(`${V}/notes/${id}/flashcards`).set(ha.auth).send({ count: 5 })).body.data;
    const isNew = { again: 0, hard: 1, good: 2, easy: 8 };
    assert.deepEqual(deck.cards[0].nextDays, isNew);
    assert.deepEqual((await api.get(`${V}/review/flashcards`).set(ha.auth)).body.data.at(-1).nextDays, isNew);
    const rate = (body: object) => api.patch(`${V}/notes/${id}/flashcards/cards/${deck.cards[0].id}`).set(ha.auth).send(body);
    const easy = (await rate({ rating: "easy" })).body.data.cards[0];
    assert.equal(easy.known, true);
    assert.equal(daysUntil({ dueAt: new Date(easy.dueAt) }, new Date()), 8);
    const saved = (await FlashcardDeck.findOne({ note: id }))!.cards[0];
    assert.ok(saved.stability! > 8 && saved.difficulty! >= 1 && saved.reviewedAt);
    const again = (await rate({ rating: "again" })).body.data.cards[0];
    assert.deepEqual([again.known, again.due], [false, true]);
    for (const rating of ["Good", 3, null, ["good"]]) assert.equal((await rate({ rating })).status, 400);
    const reset = (await api.post(`${V}/notes/${id}/flashcards/reset`).set(ha.auth)).body.data.cards[0];
    assert.deepEqual([reset.dueAt, reset.nextDays], [null, isNew]);
  });

  test("ôn thẻ tới hạn từ mọi ghi chú; sửa, thêm, xóa thẻ", async () => {
    const id = await newNote(nam.auth, await newSubject(nam.auth, "Mạng"), "Thẻ của Nam");
    const deck = (await api.post(`${V}/notes/${id}/flashcards`).set(nam.auth).send({ count: 5 })).body.data;
    const due = async () => (await api.get(`${V}/review/flashcards`).set(nam.auth)).body.data;
    assert.equal((await due()).length, 5);
    assert.equal((await due())[0].noteTitle, "Thẻ của Nam");

    const url = `${V}/notes/${id}/flashcards/cards`;
    const card = `${url}/${deck.cards[0].id}`;
    const known = await api.patch(card).set(nam.auth).send({ known: true });
    assert.equal(known.body.data.cards[0].due, false);
    assert.equal((await due()).length, 4);
    assert.equal((await api.get(`${V}/stats`).set(nam.auth)).body.data.totals.dueCards, 4);
    await api.patch(card).set(nam.auth).send({ known: false });
    assert.equal((await due()).length, 5);

    const edited = await api.patch(card).set(nam.auth).send({ front: " TCP? ", back: "Giao thức" });
    assert.equal(edited.body.data.cards[0].front, "TCP?");
    assert.equal((await api.patch(card).set(nam.auth).send({ front: "", back: "x" })).status, 400);
    assert.equal((await api.patch(card).set(ha.auth).send({ known: true })).status, 404);
    const added = await api.post(url).set(nam.auth).send({ front: "Tự thêm", back: "Nội dung" });
    assert.equal(added.body.data.cards.length, 6);
    for (const c of added.body.data.cards.slice(1)) await api.delete(`${url}/${c.id}`).set(nam.auth);
    assert.equal((await api.delete(card).set(nam.auth)).body.data, null);
    assert.equal(await FlashcardDeck.countDocuments({ note: id }), 0);
  });
});

describe("Thi thử", () => {
  test("trộn câu từ nhiều ghi chú, không lộ đáp án, chấm điểm khi nộp", async () => {
    const a = await newNote(ha.auth, mang, "Thi A");
    const b = await newNote(ha.auth, mang, "Thi B");
    const quizA = await newQuiz(ha.auth, a, 3);
    await newQuiz(ha.auth, b, 3);
    await api.patch(`${V}/quizzes/${quizA.id}/questions/${quizA.questions[0].id}`).set(ha.auth).send({ flagged: true });
    const sources = (await api.get(`${V}/exams/sources`).set(ha.auth)).body.data;
    assert.equal(sources.find((s: { noteId: string }) => s.noteId === a).questions, 2); // bỏ câu bị báo sai

    const create = (body: object, auth = ha.auth) => api.post(`${V}/exams`).set(auth).send(body);
    assert.deepEqual(Object.keys((await create({ noteIds: [], count: 0, minutes: 999 })).body.error.details).sort(), ["count", "minutes", "noteIds"]);
    assert.equal((await create({ noteIds: [a], count: 5, minutes: 5 }, nam.auth)).status, 400); // ghi chú của người khác
    const exam = (await create({ noteIds: [a, b], count: 50, minutes: 10 })).body.data;
    assert.equal(exam.questions.length, 5);
    assert.ok(exam.secondsLeft > 590 && exam.secondsLeft <= 600);
    assert.ok(!JSON.stringify(exam).includes("correctKey"));
    assert.ok(!JSON.stringify((await api.get(`${V}/exams/${exam.id}`).set(ha.auth)).body).includes("explanation"));
    assert.equal((await api.get(`${V}/exams/${exam.id}`).set(nam.auth)).status, 404);

    const stored = await Exam.findById(exam.id).lean();
    const answers: Record<string, string> = {};
    stored!.questions.slice(0, 3).forEach((q) => (answers[String(q._id)] = q.correctKey!));
    const send = () => api.post(`${V}/exams/${exam.id}/submit`).set(ha.auth).send({ answers });
    assert.equal((await api.post(`${V}/exams/${exam.id}/submit`).set(ha.auth).send({ answers: { [exam.questions[0].id]: "Z" } })).status, 400);
    const results = await Promise.all([send(), send()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const done = results.find((r) => r.status === 200)!.body.data;
    assert.equal(done.score, 3);
    assert.equal(done.late, false);
    assert.equal(done.questions.filter((q: { selectedKey: string | null }) => q.selectedKey === null).length, 2);

    // Xóa quiz gốc vẫn xem lại được bài thi.
    await api.delete(`${V}/quizzes/${quizA.id}`).set(ha.auth);
    assert.equal((await api.get(`${V}/exams/${exam.id}`).set(ha.auth)).body.data.questions.length, 5);
    assert.equal((await api.get(`${V}/exams`).set(ha.auth)).body.data[0].score, 3);
    assert.equal((await api.delete(`${V}/exams/${exam.id}`).set(ha.auth)).status, 204);
  });

  test("nộp sau khi hết giờ thì ghi là nộp trễ", async () => {
    const note = await newNote(ha.auth, mang, "Thi trễ");
    await newQuiz(ha.auth, note, 1);
    const exam = (await api.post(`${V}/exams`).set(ha.auth).send({ noteIds: [note], count: 1, minutes: 1 })).body.data;
    await Exam.updateOne({ _id: exam.id }, { endsAt: new Date(Date.now() - 60_000) });
    assert.equal((await api.get(`${V}/exams/${exam.id}`).set(ha.auth)).body.data.secondsLeft, 0);
    assert.equal((await api.post(`${V}/exams/${exam.id}/submit`).set(ha.auth).send({})).body.data.late, true);
  });
});

describe("Biểu đồ tiến bộ", () => {
  test("gộp điểm theo ngày và môn", async () => {
    const vy = await register("Vy", "vy@study.vn");
    const subjectId = await newSubject(vy.auth, "Toán");
    const quiz = await newQuiz(vy.auth, await newNote(vy.auth, subjectId, "Bài 1"));
    await submit(vy.auth, quiz.id, [0]);
    await submit(vy.auth, quiz.id);
    const { progress } = (await api.get(`${V}/stats`).set(vy.auth)).body.data;
    assert.deepEqual(progress, [{ date: dayKey(new Date()), subjectId, score: 9, total: 10 }]);
  });
});

describe("Hỏi AI theo môn", () => {
  test("lấy đúng ghi chú liên quan, chỉ tạo lại vector khi ghi chú đổi", async () => {
    const subjectId = await newSubject(ha.auth, "Hỏi theo môn");
    const url = `${V}/subjects/${subjectId}/questions`;
    const ask = (question: string, auth = ha.auth) => api.post(url).set(auth).send({ question });
    assert.equal((await ask("TCP là gì?")).body.error.code, "SUBJECT_EMPTY");
    const tcp = await newNote(ha.auth, subjectId, "Bài TCP");
    await newNote(ha.auth, subjectId, "Bài cây", "Cây nhị phân là cây mà mỗi nút có tối đa hai con, duyệt cây theo ba thứ tự.");
    assert.equal((await ask("TCP là gì?", nam.auth)).status, 404);
    assert.equal((await ask("a")).status, 400);

    ollama.embedded = 0;
    const first = await ask("TCP là gì?");
    assert.equal(first.status, 201);
    assert.deepEqual(first.body.data.sources, [{ noteId: tcp, title: "Bài TCP" }]);
    assert.equal(ollama.embedded, 3); // hai ghi chú và câu hỏi
    await ask("TCP hoạt động thế nào?");
    assert.equal(ollama.embedded, 4); // chỉ còn câu hỏi
    await api.put(`${V}/notes/${tcp}`).set(ha.auth).send({ title: "Bài TCP", content: `${LONG} Thêm TCP.`, subjectId });
    await ask("TCP còn gì nữa?");
    assert.equal(ollama.embedded, 6);

    assert.equal((await api.get(url).set(ha.auth)).body.data.length, 3);
    ollama.mode = "down";
    assert.equal((await ask("TCP lỗi?")).body.error.code, "AI_UNAVAILABLE");
    ollama.mode = "ok";
    await api.delete(url).set(ha.auth);
    assert.equal((await api.get(url).set(ha.auth)).body.data.length, 0);
    await api.delete(`${V}/notes/${tcp}`).set(ha.auth);
    await api.delete(`${V}/notes/trash/${tcp}`).set(ha.auth);
    assert.equal(await NoteIndex.countDocuments({ note: tcp }), 0);
  });

  test("cắt đoạn không mất chữ", () => {
    const text = `${"a".repeat(2500)}\n\nngắn 1\nngắn 2`;
    const chunks = splitChunks(text, 900);
    assert.ok(chunks.every((c) => c.length <= 900));
    assert.equal(chunks.join("").replace(/\n/g, ""), text.replace(/\n/g, ""));
  });
});

const docx = (body: string) => Buffer.from(zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`) }));
const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const slide = (text: string) => strToU8(`<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`);
const pptx = Buffer.from(
  zipSync({
    // Slide 2 được chiếu trước slide 1.
    "ppt/presentation.xml": strToU8('<p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>'),
    "ppt/_rels/presentation.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/><Relationship Id="rId3" Target="slides/slide2.xml"/></Relationships>',
    ),
    "ppt/slides/slide1.xml": slide("Kết luận: TCP tin cậy, UDP nhanh hơn nhưng không đảm bảo thứ tự."),
    "ppt/slides/slide2.xml": slide("Mở đầu: giao thức tầng giao vận gồm TCP và UDP."),
  }),
);

describe("Nhập Word, PowerPoint, PDF scan và việc nền", () => {
  const upload = (file: Buffer, filename: string, auth = ha.auth) =>
    api.post(`${V}/notes/import-pdf`).set(auth).field("subjectId", mang).attach("file", file, { filename });
  async function finish(id: string) {
    for (let i = 0; i < 200; i++) {
      const job = (await api.get(`${V}/notes/import-pdf/${id}`).set(ha.auth)).body.data;
      if (job.status === "done" || job.status === "failed") return job;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("Import timed out");
  }

  test("đọc chữ: ký tự đặc biệt, công thức, khung chữ không bị lặp, đúng thứ tự slide", () => {
    const box = "<mc:AlternateContent><mc:Choice><w:t>khung</w:t></mc:Choice><mc:Fallback><w:t>khung</w:t></mc:Fallback></mc:AlternateContent>";
    const text = readDocx(new Uint8Array(docx(`${paragraph("A &amp; B &lt; C &#7879;")}<w:p>${box}<m:t>x+1</m:t></w:p><w:tbl/>`)));
    assert.equal(text, "A & B < C ệ\nkhungx+1");
    assert.deepEqual(readPptx(new Uint8Array(pptx)).map((s) => s.slice(0, 6)), ["Mở đầu", "Kết lu"]);
  });

  test("tạo ghi chú từ Word và PowerPoint", async () => {
    const word = await finish((await upload(docx(paragraph(LONG)), "Bài giảng.docx")).body.data.id);
    assert.equal(word.status, "done", JSON.stringify(word.error));
    const note = (await api.get(`${V}/notes/${word.noteId}`).set(ha.auth)).body.data;
    assert.match(note.content, /từ file Word "Bài giảng.docx"<\/h2>/);
    const ppt = await finish((await upload(pptx, "bai.pptx")).body.data.id);
    assert.match((await api.get(`${V}/notes/${ppt.noteId}`).set(ha.auth)).body.data.content, /PowerPoint "bai.pptx" \(2 slide\)/);
  });

  test("file giả, file hỏng, file không có chữ", async () => {
    assert.equal((await upload(Buffer.from("không phải zip"), "x.docx")).status, 400);
    assert.equal((await upload(docx(paragraph(LONG)), "x.zip")).status, 400);
    const broken = await finish((await upload(Buffer.from("PK\x03\x04hỏng"), "x.docx")).body.data.id);
    assert.equal(broken.error.code, "DOC_UNREADABLE");
    const wrongKind = await finish((await upload(docx(paragraph(LONG)), "x.pptx")).body.data.id);
    assert.equal(wrongKind.error.code, "DOC_UNREADABLE");
    const empty = await finish((await upload(docx(paragraph("ngắn")), "x.docx")).body.data.id);
    assert.equal(empty.error.code, "DOC_NO_TEXT");
  });

  test("PDF scan: có model đọc ảnh thì nhận dạng chữ, không có thì báo lỗi", async () => {
    const scan = makePdf(2, 0);
    const failed = await finish((await upload(scan, "scan.pdf")).body.data.id);
    assert.equal(failed.error.code, "PDF_NO_TEXT");
    ollama.vision = true;
    const job = await finish((await upload(scan, "scan.pdf")).body.data.id);
    assert.equal(job.status, "done", JSON.stringify(job.error));
  });

  test("danh sách việc nền: chỉ thấy việc của mình, bỏ được việc đã xong", async () => {
    const id = await newNote(ha.auth, mang, "Quiz lớn");
    const started = await api.post(`${V}/notes/${id}/quizzes`).set(ha.auth).send({ count: 12 });
    assert.equal(started.status, 202);
    const list = async (auth = ha.auth) => (await api.get(`${V}/jobs`).set(auth)).body.data as { id: string; status: string; title: string; quizId: string }[];
    let job = (await list()).find((j) => j.id === started.body.data.id)!;
    assert.equal(job.title, "Quiz lớn");
    for (let i = 0; i < 100 && job.status === "running"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 30));
      job = (await list()).find((j) => j.id === started.body.data.id)!;
    }
    assert.equal(job.status, "done");
    assert.ok(job.quizId);
    assert.deepEqual(await list(nam.auth), []);
    await api.delete(`${V}/jobs/${job.id}`).set(nam.auth);
    assert.ok((await list()).some((j) => j.id === job.id));
    assert.equal((await api.delete(`${V}/jobs/${job.id}`).set(ha.auth)).status, 204);
    assert.ok(!(await list()).some((j) => j.id === job.id));
  });
});
