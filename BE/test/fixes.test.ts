/** Test hồi quy cho các lỗi tìm thấy trong đợt kiểm thử web ngày 2026-12-23 (docs/kiem-thu). */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { makePdf, ollama, setup } from "./helpers.js";

const ctx = await setup();
const { IMAGE_DIR } = await import("../src/routes/files.js");
const { FlashcardDeck } = await import("../src/models/FlashcardDeck.js");
const { fillMissingContentText, Note } = await import("../src/models/Note.js");
const { NoteQuestion } = await import("../src/models/NoteQuestion.js");
const { Quiz } = await import("../src/models/Quiz.js");
const { User } = await import("../src/models/User.js");
const { hashPassword } = await import("../src/utils/auth.js");
const { visibleText } = await import("../src/utils/noteContent.js");
const { resetAiRateLimit, resetLoginLimit } = await import("../src/utils/rateLimit.js");
// Bộ đếm ký tự trên web: phải cho cùng kết quả với backend.
const { htmlText } = await import("../../FE/src/lib/noteHtml.js");
const { mathHtml, mathPreview } = await import("../../FE/src/lib/math.js");

const api = request(ctx.app);
const V = "/api/v1";
after(() => ctx.teardown());
beforeEach(() => {
  resetAiRateLimit();
  resetLoginLimit();
  ollama.mode = "ok";
  ollama.beforeReply = null;
});

const LONG =
  "Mô hình TCP/IP gồm bốn tầng: ứng dụng, giao vận, internet và truy cập mạng. Mạng máy tính dùng giao thức để truyền dữ liệu.";
const reg = await api.post(`${V}/auth/register`).send({ name: "Hà", email: "ha@fix.vn", password: "meo-an-ca-7" });
const auth = { Authorization: `Bearer ${reg.body.data.token}` };
const newSubject = async (name: string) => (await api.post(`${V}/subjects`).set(auth).send({ name })).body.data.id as string;
const subjectId = await newSubject("Mạng");
const newNote = async (title: string, content = LONG) => {
  const res = await api.post(`${V}/notes`).set(auth).send({ title, content, subjectId });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
};
const search = async (q: string) =>
  (await api.get(`${V}/notes`).query({ q }).set(auth)).body.data.map((n: { title: string }) => n.title) as string[];

describe("BUG-01: giới hạn 20.000 ký tự khớp với bộ đếm trên web", () => {
  test("ghi chú nhiều đoạn, đúng 20.000 ký tự theo bộ đếm thì lưu được, thêm 1 ký tự thì không", async () => {
    const html = "<p>1234</p>".repeat(4000) + "<p>x</p>"; // 4000 × (4 chữ + xuống dòng) + 1 = 20.001
    assert.equal(htmlText(html).length, 20001);
    assert.equal((await api.post(`${V}/notes`).set(auth).send({ title: "Dài", content: html, subjectId })).status, 400);
    const fits = html.replace("<p>1234</p>", "<p>123</p>");
    assert.equal(htmlText(fits).length, 20000);
    await newNote("Vừa đủ", fits);
  });

  test("backend và web đếm giống nhau với bảng, danh sách, ký tự đặc biệt", () => {
    for (const html of [
      "<h2>A &amp; B</h2><ul><li><p>một</p></li><li><p>hai</p></li></ul><p></p><p></p><p>&lt;b&gt;</p>",
      "<table><tbody><tr><th><p>Tầng</p></th><td><p>a&nbsp;b</p></td></tr></tbody></table><p>x<br />y</p>",
      "chữ thường < 5 & > 3\n\n\n\nhết",
    ]) {
      assert.equal(visibleText(html), htmlText(html));
    }
  });
});

describe("BUG-04: tìm kiếm trên chữ, không tìm trong mã HTML", () => {
  test("tên thẻ không khớp; ký tự & và cụm từ bị ngắt bởi định dạng thì khớp", async () => {
    await newNote("Định dạng", '<p><strong>R&amp;D</strong> là <span style="color:#a3323a">nghiên cứu</span></p><p>và phát triển</p>');
    assert.deepEqual(await search("strong"), []);
    assert.deepEqual(await search("a3323a"), []);
    assert.deepEqual(await search("R&D"), ["Định dạng"]);
    assert.deepEqual(await search("nghien cuu va phat"), ["Định dạng"]);
  });

  test("sửa nội dung thì tìm theo chữ mới; không trả contentText cho frontend", async () => {
    const note = await newNote("Sửa", "<p>quang hợp</p>");
    assert.equal("contentText" in note, false);
    const res = await api.put(`${V}/notes/${note.id}`).set(auth).send({ title: "Sửa", content: "<p>hô hấp tế bào</p>", subjectId });
    assert.equal("contentText" in res.body.data, false);
    assert.deepEqual(await search("quang hợp"), []);
    assert.deepEqual(await search("ho hap"), ["Sửa"]);
  });

  test("ghi chú cũ chưa có contentText được điền lúc khởi động, không đổi updatedAt", async () => {
    const note = await newNote("Cũ", "<p>điện toán đám mây</p>");
    await Note.updateOne({ _id: note.id }, { $unset: { contentText: 1 } }, { timestamps: false });
    assert.deepEqual(await search("dien toan"), []);
    await fillMissingContentText();
    assert.deepEqual(await search("dien toan"), ["Cũ"]);
    assert.equal((await api.get(`${V}/notes/${note.id}`).set(auth)).body.data.updatedAt, note.updatedAt);
  });
});

describe("BUG-06: giới hạn đăng nhập sai", () => {
  const login = (email: string, password: string, ip = "203.0.113.1") =>
    api.post(`${V}/auth/login`).set("X-Forwarded-For", ip).send({ email, password });

  test("sai 5 lần thì khóa tạm, kể cả khi gửi cùng lúc; mạng khác không bị ảnh hưởng", async () => {
    const statuses = (await Promise.all(Array.from({ length: 12 }, () => login("ha@fix.vn", "sai")))).map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 401).length, 5);
    assert.equal(statuses.filter((s) => s === 429).length, 7);
    const blocked = await login("HA@fix.vn ", "meo-an-ca-7");
    assert.equal(blocked.body.error.code, "TOO_MANY_LOGINS");
    assert.match(blocked.body.error.message, /sau 15 phút/);
    assert.equal((await login("ha@fix.vn", "meo-an-ca-7", "203.0.113.2")).status, 200);
  });

  test("đăng nhập đúng thì đếm lại từ đầu", async () => {
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) assert.equal((await login("ha@fix.vn", "sai")).status, 401);
      assert.equal((await login("ha@fix.vn", "meo-an-ca-7")).status, 200);
    }
  });

  test("một địa chỉ dò nhiều email: chặn sau 50 lần sai", async () => {
    for (let i = 0; i < 50; i++) assert.equal((await login(`ai${i}@fix.vn`, "sai")).status, 401);
    assert.equal((await login("moi@fix.vn", "sai")).status, 429);
  });
});

describe("BUG-07: hai tab cùng sửa một ghi chú", () => {
  test("lưu bản cũ báo 409; không gửi updatedAt thì vẫn ghi đè", async () => {
    const note = await newNote("Gốc");
    const put = (title: string, updatedAt?: string) =>
      api.put(`${V}/notes/${note.id}`).set(auth).send({ title, content: LONG, subjectId, updatedAt });
    assert.equal((await put("Tab 1", note.updatedAt)).status, 200);
    const conflict = await put("Tab 2", note.updatedAt);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, "NOTE_CONFLICT");
    assert.equal((await api.get(`${V}/notes/${note.id}`).set(auth)).body.data.title, "Tab 1");
    assert.equal((await put("Tab 2")).status, 200);
  });

  test("tóm tắt và chia sẻ không bị tính là sửa ghi chú", async () => {
    await api.post(`${V}/auth/register`).send({ name: "Bạn", email: "ban@fix.vn", password: "meo-an-ca-7" });
    const note = await newNote("Chia sẻ");
    assert.equal((await api.post(`${V}/notes/${note.id}/summary`).set(auth)).status, 200);
    assert.equal((await api.post(`${V}/notes/${note.id}/share`).set(auth).send({ email: "ban@fix.vn" })).status, 200);
    const now = (await api.get(`${V}/notes/${note.id}`).set(auth)).body.data;
    assert.equal(now.updatedAt, note.updatedAt);
    assert.equal(now.aiSummary.points.length, 3);
    assert.equal(now.sharedWith.length, 1);
  });
});

describe("BUG-08: request sai trả 4xx thay vì 500", () => {
  test("subjectId sai dạng, body quá 1 MB, URL sai mã hóa", async () => {
    assert.equal((await api.get(`${V}/notes?subjectId=abc`).set(auth)).status, 400);
    const big = await api.post(`${V}/notes`).set(auth).send({ title: "x", content: "x".repeat(1_100_000), subjectId });
    assert.equal(big.status, 413);
    assert.equal(big.body.error.code, "PAYLOAD_TOO_LARGE");
    const uri = await api.get(`${V}/notes/%E0%A4%A`).set(auth);
    assert.equal(uri.status, 400);
    assert.equal(uri.body.error.code, "BAD_REQUEST");
  });
});

describe("BUG-09: xóa ghi chú trong lúc AI đang chạy", () => {
  for (const [name, path, body] of [
    ["tóm tắt", "summary", {}],
    ["quiz", "quizzes", { count: 5 }],
    ["thẻ ghi nhớ", "flashcards", {}],
    ["hỏi đáp", "questions", { question: "TCP có mấy tầng?" }],
  ] as const) {
    test(`${name}: báo lỗi, không lưu dữ liệu mồ côi`, async () => {
      const note = await newNote("Sắp xóa");
      ollama.beforeReply = () => api.delete(`${V}/notes/${note.id}`).set(auth);
      const res = await api.post(`${V}/notes/${note.id}/${path}`).set(auth).send(body);
      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, "NOTE_DELETED");
      for (const orphans of [Quiz.exists({ note: note.id }), FlashcardDeck.exists({ note: note.id }), NoteQuestion.exists({ note: note.id })]) {
        assert.equal(await orphans, null);
      }
    });
  }

  test("quiz lớn chạy nền: job báo thất bại", async () => {
    const note = await newNote("Sắp xóa");
    ollama.beforeReply = () => api.delete(`${V}/notes/${note.id}`).set(auth);
    let job = (await api.post(`${V}/notes/${note.id}/quizzes`).set(auth).send({ count: 12 })).body.data;
    while (job.status === "running") job = (await api.get(`${V}/notes/quiz-jobs/${job.id}`).set(auth)).body.data;
    assert.equal(job.error.code, "NOTE_DELETED");
    assert.equal(await Quiz.exists({ note: note.id }), null);
  });
});

test("BUG-10: xóa môn học trong lúc đọc PDF thì job báo lỗi, không tạo ghi chú mất môn", async () => {
  const temp = await newSubject("Sắp xóa");
  ollama.beforeReply = () => api.delete(`${V}/subjects/${temp}`).set(auth);
  let job = (
    await api.post(`${V}/notes/import-pdf`).set(auth).field("subjectId", temp).attach("file", makePdf(1), { filename: "a.pdf", contentType: "application/pdf" })
  ).body.data;
  while (!["done", "failed"].includes(job.status)) job = (await api.get(`${V}/notes/import-pdf/${job.id}`).set(auth)).body.data;
  assert.equal(job.error?.code, "SUBJECT_DELETED");
  assert.equal(await Note.exists({ subject: temp }), null);
});

describe("BUG-11: xóa hẳn ghi chú thì xóa luôn ảnh không còn dùng", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const upload = async (headers: { Authorization: string }) =>
    (await api.post(`${V}/files/images`).set(headers).attach("file", png, "a.png")).body.data.url as string;
  const onDisk = (url: string) => existsSync(join(IMAGE_DIR, url.split("/").pop()!));

  test("ảnh dùng chung giữ lại tới khi ghi chú cuối cùng bị xóa hẳn", async () => {
    const url = await upload(auth);
    const a = await newNote("A", `<p>a</p><img src="${url}">`);
    const b = await newNote("B", `<p>b</p><img src="${url}">`);
    const remove = async (id: string) => {
      await api.delete(`${V}/notes/${id}`).set(auth);
      assert.equal(onDisk(url), true); // còn ở thùng rác thì ảnh phải còn để khôi phục
      await api.delete(`${V}/notes/trash/${id}`).set(auth);
    };
    await remove(a.id);
    assert.equal(onDisk(url), true);
    await remove(b.id);
    assert.equal(onDisk(url), false);
    assert.equal((await api.get(`${V}${url}`)).status, 404);
  });

  test("admin xóa tài khoản thì ảnh của người đó cũng bị xóa", async () => {
    await User.create({ name: "QT", email: "qt@fix.vn", passwordHash: await hashPassword("meo-an-ca-7"), role: "admin" });
    const admin = { Authorization: `Bearer ${(await api.post(`${V}/auth/login`).send({ email: "qt@fix.vn", password: "meo-an-ca-7" })).body.data.token}` };
    const other = (await api.post(`${V}/auth/register`).send({ name: "Tạm", email: "tam@fix.vn", password: "meo-an-ca-7" })).body.data;
    const headers = { Authorization: `Bearer ${other.token}` };
    const subject = (await api.post(`${V}/subjects`).set(headers).send({ name: "S" })).body.data.id;
    const url = await upload(headers);
    await api.post(`${V}/notes`).set(headers).send({ title: "Ảnh", content: `<p>x</p><img src="${url}">`, subjectId: subject });
    assert.equal(onDisk(url), true);
    assert.equal((await api.delete(`${V}/admin/users/${other.user.id}`).set(admin)).status, 204);
    assert.equal(onDisk(url), false);
  });
});

test("BUG-12: job không còn (server khởi động lại) báo rõ cần tạo lại", async () => {
  for (const path of ["quiz-jobs", "import-pdf"]) {
    const res = await api.get(`${V}/notes/${path}/da-mat`).set(auth);
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "JOB_NOT_FOUND");
    assert.match(res.body.error.message, /gián đoạn.*tạo lại/);
  }
});

/* ---------- Đợt kiểm thử web ngày 2026-12-29 ---------- */

test("hình xem trước công thức không ném lỗi khi ô trống nằm trong \\text{}", () => {
  assert.throws(() => mathHtml("\\text{\\square}", false));
  for (const latex of ["\\text{}", "x + \\text{}", "\\mathrm{}", "\\frac{}{}"]) assert.match(mathPreview(latex, false), /class="katex"/, latex);
  assert.match(mathPreview("\\frac{}{2}", false), /□/);
});

test("chủ bỏ chia sẻ: người nhận không còn thấy tên ghi chú ở Ôn câu sai và Tổng quan, điểm cũ vẫn tính", async () => {
  const guest = (await api.post(`${V}/auth/register`).send({ name: "Khách", email: "khach@fix.vn", password: "meo-an-ca-7" })).body.data;
  const guestAuth = { Authorization: `Bearer ${guest.token}` };
  const note = await newNote("Tên riêng tư");
  await api.post(`${V}/notes/${note.id}/share`).set(auth).send({ email: "khach@fix.vn" }).expect(200);
  const quiz = await Quiz.create({
    note: note.id,
    owner: guest.user.id,
    model: "m",
    questions: [{ question: "Hỏi?", options: ["A", "B", "C", "D"].map((key) => ({ key, text: key })), correctKey: "A", explanation: "" }],
  });
  await api.post(`${V}/quizzes/${quiz.id}/submit`).set(guestAuth).send({ answers: [{ questionId: String(quiz.questions[0]._id), selectedKey: "B" }] }).expect(200);
  const see = async () => ({
    mistakes: (await api.get(`${V}/review/mistakes`).set(guestAuth)).body.data,
    stats: (await api.get(`${V}/stats`).set(guestAuth)).body.data,
  });
  const before = await see();
  assert.equal(before.mistakes[0].noteTitle, "Tên riêng tư");
  assert.equal(before.stats.recentAttempts[0].noteTitle, "Tên riêng tư");

  await api.delete(`${V}/notes/${note.id}/share/${guest.user.id}`).set(auth);
  const after = await see();
  assert.deepEqual(after.mistakes, []);
  assert.equal(after.stats.totals.mistakes, 0);
  assert.equal(after.stats.totals.attempts, 1);
  assert.equal(after.stats.recentAttempts[0].noteTitle, null);
  assert.equal(after.stats.recentAttempts[0].noteId, null);
  assert.equal(JSON.stringify(after).includes("Tên riêng tư"), false);
});

test("sửa ghi chú trong lúc AI đang tóm tắt thì bản tóm tắt được tính là cũ", async () => {
  const note = await newNote("Đang sửa");
  ollama.beforeReply = () => api.put(`${V}/notes/${note.id}`).set(auth).send({ title: "Đang sửa", content: `${LONG} Thêm một ý.`, subjectId });
  await api.post(`${V}/notes/${note.id}/summary`).set(auth).expect(200);
  const saved = (await api.get(`${V}/notes/${note.id}`).set(auth)).body.data;
  assert.ok(saved.updatedAt > saved.aiSummary.generatedAt);
});

test("danh sách tài khoản chia trang, không lặp và không sót", async () => {
  await User.create({ name: "QT hai", email: "qt2@fix.vn", passwordHash: await hashPassword("meo-an-ca-7"), role: "admin" });
  const admin = { Authorization: `Bearer ${(await api.post(`${V}/auth/login`).send({ email: "qt2@fix.vn", password: "meo-an-ca-7" })).body.data.token}` };
  const createdAt = new Date();
  await User.insertMany(Array.from({ length: 25 }, (_, i) => ({ name: `Trang ${i}`, email: `trang${i}@fix.vn`, passwordHash: "x", createdAt })));
  const page = async (n: number) => (await api.get(`${V}/admin/users`).query({ q: "trang", page: n, limit: 10 }).set(admin)).body;
  const pages = [await page(1), await page(2), await page(3)];
  assert.deepEqual(pages.map((p) => p.data.length), [10, 10, 5]);
  assert.deepEqual(pages[0].meta, { page: 1, limit: 10, total: 25 });
  assert.equal(new Set(pages.flatMap((p) => p.data.map((u: { id: string }) => u.id))).size, 25);
});
