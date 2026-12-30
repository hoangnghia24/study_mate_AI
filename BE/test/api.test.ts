/** Test tích hợp API (BE-13): F1 môn học, F2 ghi chú, F3–F5 AI và quiz, nhập PDF. */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import request from "supertest";
import { resetAiRateLimit } from "../src/utils/rateLimit.js";
import { makePdf, ollama, setup } from "./helpers.js";

const ctx = await setup();
const api = request(ctx.app);
const V = "/api/v1";
after(() => ctx.teardown());

/** Gọi API kèm token đăng nhập. */
function as(token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) => api.get(url).set(auth),
    post: (url: string) => api.post(url).set(auth),
    put: (url: string) => api.put(url).set(auth),
    patch: (url: string) => api.patch(url).set(auth),
    delete: (url: string) => api.delete(url).set(auth),
  };
}

async function register(name: string, email: string, password = "meo-an-ca-7") {
  const res = await api.post(`${V}/auth/register`).send({ name, email, password });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data as { token: string; user: { id: string; role: string } };
}

// Đăng ký trên web luôn là người học; tài khoản quản trị tạo thẳng trong DB (như npm run create-admin).
// Import sau setup() để config đọc đúng địa chỉ Ollama giả.
const { User } = await import("../src/models/User.js");
const { hashPassword } = await import("../src/utils/auth.js");
await User.create({ name: "Quản trị", email: "admin@test.vn", passwordHash: await hashPassword("admin123"), role: "admin" });
const adminLogin = await api.post(`${V}/auth/login`).send({ email: "admin@test.vn", password: "admin123" });
const adminAccount = adminLogin.body.data as { token: string; user: { id: string; role: string } };
const anAccount = await register("An", "an@test.vn");
const admin = as(adminAccount.token);
const user = as(anAccount.token);

const longContent =
  "Mô hình TCP/IP gồm bốn tầng: ứng dụng, giao vận, internet và truy cập mạng. Mạng máy tính dùng giao thức để truyền dữ liệu.";

async function createSubject(name: string) {
  const res = await user.post(`${V}/subjects`).send({ name, color: "#3B82F6" });
  assert.equal(res.status, 201);
  return res.body.data.id as string;
}

async function createNote(subjectId: string, title = "Mạng máy tính", content = longContent) {
  const res = await user.post(`${V}/notes`).send({ title, content, subjectId });
  assert.equal(res.status, 201);
  return res.body.data;
}

describe("F1 – Quản lý môn học", () => {
  test("tạo, liệt kê, sửa môn học", async () => {
    const id = await createSubject("Toán rời rạc");
    const list = await user.get(`${V}/subjects`);
    assert.ok(list.body.data.some((s: { id: string }) => s.id === id));
    const put = await user.put(`${V}/subjects/${id}`).send({ name: "Toán rời rạc 2", color: "#7045B5" });
    assert.equal(put.status, 200);
    assert.equal(put.body.data.name, "Toán rời rạc 2");
  });

  test("chặn tên trùng không phân biệt hoa thường", async () => {
    await createSubject("Hệ điều hành");
    const res = await user.post(`${V}/subjects`).send({ name: "hệ ĐIỀU hành" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
    assert.ok(res.body.error.details.name);
  });

  test("màu sai định dạng và tên rỗng trả 400", async () => {
    const res = await user.post(`${V}/subjects`).send({ name: "", color: "red" });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.details.name && res.body.error.details.color);
  });

  test("xóa môn còn ghi chú trả 409 SUBJECT_IN_USE, xóa môn trống trả 204", async () => {
    const used = await createSubject("Môn đang dùng");
    await createNote(used);
    const blocked = await user.delete(`${V}/subjects/${used}`);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, "SUBJECT_IN_USE");

    const empty = await createSubject("Môn trống");
    assert.equal((await user.delete(`${V}/subjects/${empty}`)).status, 204);
    assert.equal((await user.delete(`${V}/subjects/${empty}`)).status, 404);
  });
});

describe("F2 – Ghi chú, lọc và tìm kiếm", () => {
  let subjectA: string;
  let subjectB: string;
  before(async () => {
    subjectA = await createSubject("Mạng máy tính");
    subjectB = await createSubject("Cơ sở dữ liệu");
  });

  test("tạo ghi chú trả đúng hợp đồng (subjectId, aiSummary null)", async () => {
    const note = await createNote(subjectA);
    assert.match(note.id, /^[0-9a-f]{24}$/);
    assert.equal(note.subjectId, subjectA);
    assert.equal(note.aiSummary, null);
    assert.equal(note.subject.id, subjectA);
    assert.equal(note.isOwner, true);
  });

  test("thiếu tiêu đề trả 400 kèm details", async () => {
    const res = await user.post(`${V}/notes`).send({ content: "abc", subjectId: subjectA });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.details.title);
  });

  test("môn không tồn tại và id sai trả lỗi đúng", async () => {
    const bad = await user.post(`${V}/notes`).send({ title: "x", content: "y", subjectId: "665f0c2a9b1e4a0012ab34cd" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.details.subjectId);
    const missing = await user.get(`${V}/notes/không-phải-id`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.details.resource, "note");
  });

  test("sửa ghi chú đổi được môn", async () => {
    const note = await createNote(subjectA, "Ghi chú đổi môn");
    const res = await user.put(`${V}/notes/${note.id}`).send({ title: "Đã đổi", content: "SQL", subjectId: subjectB });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.subjectId, subjectB);
  });

  test("lọc theo môn, tìm kiếm (kể cả không dấu) và phân trang", async () => {
    for (let i = 1; i <= 3; i++) await createNote(subjectB, `Truy vấn SQL ${i}`, "SELECT và JOIN trong cơ sở dữ liệu.");
    const filtered = await user.get(`${V}/notes`).query({ subjectId: subjectB });
    assert.ok(filtered.body.data.every((n: { subjectId: string }) => n.subjectId === subjectB));

    const paged = await user.get(`${V}/notes`).query({ subjectId: subjectB, limit: 2, page: 2 });
    assert.deepEqual(paged.body.meta, { page: 2, limit: 2, total: 4 });
    assert.equal(paged.body.data.length, 2);

    const upper = await user.get(`${V}/notes`).query({ q: "TRUY VẤN" });
    assert.equal(upper.body.meta.total, 3);
    const noAccent = await user.get(`${V}/notes`).query({ q: "truy van sql" });
    assert.equal(noAccent.body.meta.total, 3);
    const special = await user.get(`${V}/notes`).query({ q: "(.*" });
    assert.equal(special.status, 200);
  });

  test("danh sách sắp xếp theo updatedAt giảm dần, limit tối đa 50", async () => {
    const res = await user.get(`${V}/notes`).query({ limit: 999 });
    assert.equal(res.body.meta.limit, 50);
    const times = res.body.data.map((n: { updatedAt: string }) => Date.parse(n.updatedAt));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });
});

describe("F3–F5 – Tóm tắt, quiz và chấm điểm", () => {
  let subjectId: string;
  before(async () => {
    subjectId = await createSubject("Kiểm thử AI");
  });

  test("tóm tắt lưu vào ghi chú, gọi lại thì ghi đè", async () => {
    const note = await createNote(subjectId);
    const first = await user.post(`${V}/notes/${note.id}/summary`);
    assert.equal(first.status, 200);
    assert.equal(first.body.data.model, "mock-model");
    assert.ok(first.body.data.points.length >= 3);
    const second = await user.post(`${V}/notes/${note.id}/summary`);
    const saved = await user.get(`${V}/notes/${note.id}`);
    assert.equal(saved.body.data.aiSummary.generatedAt, second.body.data.generatedAt);
  });

  test("nội dung dưới 50 ký tự trả 422", async () => {
    const note = await createNote(subjectId, "Ngắn", "Quá ngắn");
    const res = await user.post(`${V}/notes/${note.id}/summary`);
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "NOTE_CONTENT_TOO_SHORT");
  });

  test("AI trả sai định dạng: thử lại 1 lần rồi 502; Ollama lỗi: 503", async () => {
    const note = await createNote(subjectId);
    ollama.mode = "invalid";
    ollama.calls.length = 0;
    const invalid = await user.post(`${V}/notes/${note.id}/summary`);
    assert.equal(invalid.status, 502);
    assert.equal(invalid.body.error.code, "AI_INVALID_OUTPUT");
    assert.equal(ollama.calls.length, 2);
    ollama.mode = "down";
    const down = await user.post(`${V}/notes/${note.id}/summary`);
    assert.equal(down.status, 503);
    assert.equal(down.body.error.code, "AI_UNAVAILABLE");
    ollama.mode = "ok";
  });

  test("tạo quiz 5 câu, không lộ đáp án; nộp bài chấm đúng; xóa ghi chú xóa quiz", async () => {
    const note = await createNote(subjectId);
    const created = await user.post(`${V}/notes/${note.id}/quizzes`);
    assert.equal(created.status, 201);
    const quiz = created.body.data;
    assert.equal(quiz.questions.length, 5);
    assert.doesNotMatch(JSON.stringify(quiz), /correctKey|explanation/);
    const fetched = await user.get(`${V}/quizzes/${quiz.id}`);
    assert.doesNotMatch(JSON.stringify(fetched.body), /correctKey|explanation/);

    // Trả lời đúng câu 1 và 5, sai câu 2–4 (lựa chọn đúng có chữ "Đúng").
    const answers = quiz.questions.map((q: Question, i: number) => ({ questionId: q.id, selectedKey: pick(q, i === 0 || i === 4) }));
    const submit = await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    assert.equal(submit.status, 200);
    assert.equal(submit.body.data.score, 2);
    assert.equal(submit.body.data.total, 5);
    assert.deepEqual(submit.body.data.results.map((r: { isCorrect: boolean }) => r.isCorrect), [true, false, false, false, true]);
    assert.ok(submit.body.data.results.every((r: { explanation: string }) => r.explanation));

    // Thiếu câu và trùng câu đều trả 400.
    const missing = await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: answers.slice(1) });
    assert.equal(missing.status, 400);
    const duplicate = await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: [...answers.slice(1), answers[1]] });
    assert.equal(duplicate.status, 400);
    const badKey = await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: [{ ...answers[0], selectedKey: "E" }, ...answers.slice(1)] });
    assert.equal(badKey.status, 400);

    // Làm lại: thêm attempt; lịch sử theo ghi chú hiển thị đủ.
    await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    const history = await user.get(`${V}/quizzes`).query({ noteId: note.id });
    assert.equal(history.body.data.length, 1);
    assert.equal(history.body.data[0].attempts.length, 2);

    assert.equal((await user.delete(`${V}/notes/${note.id}`)).status, 204);
    assert.equal((await user.get(`${V}/quizzes/${quiz.id}`)).status, 404);
  });

  test("thống kê tổng quan đếm đúng quiz và điểm", async () => {
    const note = await createNote(subjectId);
    const quiz = (await user.post(`${V}/notes/${note.id}/quizzes`)).body.data;
    const answers = quiz.questions.map((q: Question) => ({ questionId: q.id, selectedKey: pick(q, true) }));
    await user.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    const stats = await user.get(`${V}/stats`);
    assert.equal(stats.status, 200);
    const row = stats.body.data.bySubject.find((s: { subjectId: string }) => s.subjectId === subjectId);
    assert.equal(row.quizzes, 1);
    assert.equal(row.averageScore, 100);
    assert.equal(stats.body.data.recentAttempts[0].quizId, quiz.id);
  });
});

type Question = { id: string; options: { key: string; text: string }[] };
/** Chọn key của lựa chọn đúng (right = true) hoặc một lựa chọn sai. */
const pick = (q: Question, right: boolean) => q.options.find((o) => o.text.startsWith("Đúng") === right)!.key;

describe("Nhập PDF nặng", () => {
  let subjectId: string;
  before(async () => {
    resetAiRateLimit();
    subjectId = await createSubject("Tài liệu PDF");
  });

  async function waitForJob(jobId: string) {
    for (let i = 0; i < 100; i++) {
      const res = await user.get(`${V}/notes/import-pdf/${jobId}`);
      if (["done", "failed"].includes(res.body.data.status)) return res.body.data;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("job timeout");
  }

  async function importPdf(pages: number, fileName: string) {
    ollama.calls.length = 0;
    const res = await user
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", makePdf(pages), { filename: fileName, contentType: "application/pdf" });
    assert.equal(res.status, 202);
    const job = await waitForJob(res.body.data.id);
    assert.equal(job.status, "done", JSON.stringify(job.error));
    const note = (await user.get(`${V}/notes/${job.noteId}`)).body.data;
    const partCalls = ollama.calls.filter((c) => c.system.includes("Đây là phần"));
    return { note, partCalls };
  }

  test("PDF 100 trang: AI đọc hết mọi trang, gộp theo chương rồi tổng hợp", async () => {
    const { note, partCalls } = await importPdf(100, "giao-trinh.pdf");
    assert.ok(partCalls.length > 8 && partCalls.length < 40);
    assert.ok(partCalls.every((c) => c.content.length <= 12000));
    const allText = partCalls.map((c) => c.content).join("\n");
    for (let page = 1; page <= 100; page++) assert.match(allText, new RegExp(`Page ${page} line 0:`));
    // Có bước gộp chương (vì > 8 phần) và 1 bước tổng hợp cuối.
    assert.ok(ollama.calls.some((c) => c.system.includes("một chương")));
    assert.equal(note.title, "Tài liệu thử");
    assert.equal(note.fromPdf, true);
    assert.match(note.content, /\(100 trang\)/);
    assert.match(note.content, /<h3>Phần \d \(trang \d+–100\)<\/h3>/);
    assert.doesNotMatch(note.content, /Tài liệu rất dài/);
  });

  test("PDF 300 trang (quá dài): AI đọc 40 phần rải đều tới cuối sách", async () => {
    const { note, partCalls } = await importPdf(300, "sach.pdf");
    assert.equal(partCalls.length, 40);
    assert.match(partCalls[39].content, /Page 29\d line/); // phần cuối nằm ở cuối sách
    assert.match(note.content, /\(300 trang\)/);
    assert.match(note.content, /Tài liệu rất dài/);
  });

  test("PDF ngắn chỉ gọi AI 1 lần, dùng tiêu đề người dùng nhập", async () => {
    ollama.calls.length = 0;
    const res = await user
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .field("title", "Tiêu đề của tôi")
      .attach("file", makePdf(2), { filename: "ngan.pdf", contentType: "application/pdf" });
    const job = await waitForJob(res.body.data.id);
    assert.equal(job.status, "done");
    assert.equal(ollama.calls.length, 1);
    assert.equal((await user.get(`${V}/notes/${job.noteId}`)).body.data.title, "Tiêu đề của tôi");
  });

  test("file không phải PDF, thiếu file, PDF không có chữ đều báo lỗi rõ", async () => {
    const fake = await user
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", Buffer.from("not a pdf"), { filename: "x.pdf", contentType: "application/pdf" });
    assert.equal(fake.status, 400);
    assert.ok(fake.body.error.details.file);

    const noFile = await user.post(`${V}/notes/import-pdf`).field("subjectId", subjectId);
    assert.equal(noFile.status, 400);

    const empty = await user
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", makePdf(3, 0), { filename: "scan.pdf", contentType: "application/pdf" });
    const job = await waitForJob(empty.body.data.id);
    assert.equal(job.status, "failed");
    assert.equal(job.error.code, "PDF_NO_TEXT");
  });

  test("mode=extract (khi sửa ghi chú): trả nội dung, không tạo ghi chú mới, không cần môn học", async () => {
    const total = async () => (await user.get(`${V}/notes`)).body.meta.total;
    const before = await total();
    const res = await user
      .post(`${V}/notes/import-pdf`)
      .field("mode", "extract")
      .attach("file", makePdf(2), { filename: "them.pdf", contentType: "application/pdf" });
    assert.equal(res.status, 202);
    const job = await waitForJob(res.body.data.id);
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.equal(job.noteId, null);
    assert.match(job.content, /Ý chính rút ra từ file PDF "them.pdf" \(2 trang\)/);
    assert.equal(await total(), before);
  });

  test("chèn nhiều tài liệu một lượt, xem lại rồi mới lưu: ghi chú giữ nguồn tài liệu", async () => {
    resetAiRateLimit();
    const send = (name: string) =>
      user.post(`${V}/notes/import-pdf`).field("mode", "extract").attach("file", makePdf(2), { filename: name, contentType: "application/pdf" });
    const ids = [];
    for (const name of ["mot.pdf", "hai.pdf", "ba.pdf", "bon.pdf", "nam.pdf"]) {
      const res = await send(name);
      assert.equal(res.status, 202, name);
      ids.push(res.body.data.id);
    }
    const done = [];
    for (const id of ids) done.push(await waitForJob(id));
    assert.ok(done.every((job) => job.status === "done" && job.noteId === null && job.title === "Tài liệu thử"));
    assert.deepEqual(done[1].source, { kind: "pdf", name: "hai.pdf", url: null });
    const listed = (await user.get(`${V}/jobs`)).body.data.find((job: { id: string }) => job.id === ids[0]);
    assert.equal(listed.mode, "extract");
    assert.equal(listed.targetNoteId, null);

    const save = async (sources: unknown) =>
      (await user.post(`${V}/notes`).send({ title: "Đã sửa", content: "<p>Nội dung người học đã sửa.</p>", subjectId, sources })).body.data;
    const one = await save([done[0].source]);
    assert.equal(one.content, "<p>Nội dung người học đã sửa.</p>");
    assert.equal(one.fromPdf, true);
    assert.deepEqual(one.source, { kind: "pdf", name: "mot.pdf", url: null });
    const many = await save(done.map((job) => job.source));
    assert.equal(many.fromPdf, true);
    assert.equal(many.source, null);
    const forged = await save([{ kind: "exe", name: "x" }, null, { kind: "web", name: "Trang", url: "javascript:alert(1)" }]);
    assert.deepEqual(forged.source, { kind: "web", name: "Trang", url: null });
    assert.equal((await save(undefined)).fromPdf, false);
  });

  test("bỏ tài liệu đang đọc hoặc đang chờ: AI dừng, tài liệu sau vẫn chạy", async () => {
    resetAiRateLimit();
    const send = async (pages: number, name: string) =>
      (await user.post(`${V}/notes/import-pdf`).field("mode", "extract").attach("file", makePdf(pages), { filename: name, contentType: "application/pdf" })).body.data.id;
    // Lúc AI đang trả lời cho file thứ nhất: bỏ file thứ hai (đang chờ) rồi bỏ file thứ nhất.
    let first = "";
    let second = "";
    let calls = 0;
    const removed = new Promise<void>((resolve) => {
      ollama.beforeReply = async () => {
        while (!second) await new Promise((r) => setTimeout(r, 10));
        // Bỏ file đang chờ trước: bỏ file đang đọc thì file kế tiếp tới lượt ngay. Cũng vì vậy nên đếm trước khi bỏ.
        calls = ollama.calls.length;
        assert.equal((await user.delete(`${V}/jobs/${second}`)).status, 204);
        assert.equal((await user.delete(`${V}/jobs/${first}`)).status, 204);
        resolve();
      };
    });
    first = await send(60, "bo-1.pdf");
    second = await send(2, "bo-2.pdf");
    const third = await send(2, "giu.pdf");
    await removed;
    assert.equal((await waitForJob(third)).status, "done");
    assert.equal((await user.get(`${V}/notes/import-pdf/${first}`)).status, 404);
    assert.equal(ollama.calls.length - calls, 1, "chỉ còn file thứ ba được gửi cho AI");
  });

  test("job không tồn tại trả 404", async () => {
    const res = await user.get(`${V}/notes/import-pdf/khong-co`);
    assert.equal(res.status, 404);
  });

  test("người khác không xem được tiến độ job của tôi", async () => {
    const res = await user
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", makePdf(2), { filename: "rieng.pdf", contentType: "application/pdf" });
    const other = as((await register("Khách PDF", "pdf@test.vn")).token);
    assert.equal((await other.get(`${V}/notes/import-pdf/${res.body.data.id}`)).status, 404);
    await waitForJob(res.body.data.id);
  });
});

describe("Giới hạn tốc độ AI", () => {
  test("quá 10 lần gọi AI mỗi phút trả 429 RATE_LIMITED", async () => {
    resetAiRateLimit();
    const subjectId = await createSubject("Rate limit");
    const note = await createNote(subjectId, "Ngắn", "ngắn");
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await user.post(`${V}/notes/${note.id}/summary`)).status;
    assert.equal(last, 429);
  });
});

describe("Đăng ký, đăng nhập và phân quyền", () => {
  test("đăng ký luôn tạo người học, kể cả khi chưa có tài khoản nào khác; admin đăng nhập được", () => {
    assert.equal(adminAccount.user.role, "admin");
    assert.equal(anAccount.user.role, "user");
  });

  test("gửi role admin khi đăng ký cũng không thành admin", async () => {
    const res = await api.post(`${V}/auth/register`).send({ name: "Gian", email: "gian@test.vn", password: "meo-an-ca-7", role: "admin" });
    assert.equal(res.body.data.user.role, "user");
  });

  test("đăng ký sai dữ liệu hoặc trùng email trả 400", async () => {
    const bad = await api.post(`${V}/auth/register`).send({ name: "", email: "abc", password: "1" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.details.name && bad.body.error.details.email && bad.body.error.details.password);
    const dup = await api.post(`${V}/auth/register`).send({ name: "An 2", email: "AN@test.vn", password: "meo-an-ca-7" });
    assert.equal(dup.status, 400);
    assert.ok(dup.body.error.details.email);
  });

  test("đăng nhập đúng trả token, sai mật khẩu trả 401", async () => {
    const ok = await api.post(`${V}/auth/login`).send({ email: "an@test.vn", password: "meo-an-ca-7" });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.token);
    assert.equal((await as(ok.body.data.token).get(`${V}/auth/me`)).body.data.email, "an@test.vn");
    const wrong = await api.post(`${V}/auth/login`).send({ email: "an@test.vn", password: "sai-mat-khau" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, "INVALID_CREDENTIALS");
  });

  test("chưa đăng nhập hoặc token sai trả 401", async () => {
    assert.equal((await api.get(`${V}/notes`)).status, 401);
    assert.equal((await as("token-gia").get(`${V}/notes`)).status, 401);
  });

  test("admin vẫn dùng ghi chú như người học; người học không vào trang admin", async () => {
    assert.equal((await admin.get(`${V}/notes`)).status, 200);
    const subject = await admin.post(`${V}/subjects`).send({ name: "Môn của admin" });
    assert.equal(subject.status, 201);
    const note = await admin.post(`${V}/notes`).send({ title: "Ghi chú admin", content: "Nội dung", subjectId: subject.body.data.id });
    assert.equal(note.status, 201);
    // Ghi chú của admin vẫn riêng tư: người học không thấy.
    assert.equal((await user.get(`${V}/notes/${note.body.data.id}`)).status, 404);
    assert.equal((await user.get(`${V}/admin/stats`)).status, 403);
    assert.equal((await user.get(`${V}/admin/users`)).status, 403);
  });
});

describe("Ghi chú riêng và chia sẻ", () => {
  let binh: ReturnType<typeof as>;
  let binhId: string;
  let noteId: string;
  before(async () => {
    const account = await register("Bình", "binh@test.vn");
    binh = as(account.token);
    binhId = account.user.id;
    const subjectId = await createSubject("Môn của An");
    noteId = (await createNote(subjectId, "Ghi chú riêng của An")).id;
  });

  test("người khác không thấy, không sửa được ghi chú và môn học của tôi", async () => {
    const list = await binh.get(`${V}/notes`);
    assert.equal(list.body.meta.total, 0);
    assert.equal((await binh.get(`${V}/subjects`)).body.data.length, 0);
    assert.equal((await binh.get(`${V}/notes/${noteId}`)).status, 404);
    assert.equal((await binh.delete(`${V}/notes/${noteId}`)).status, 404);
  });

  test("mỗi người có môn học trùng tên được", async () => {
    const res = await binh.post(`${V}/subjects`).send({ name: "Môn của An" });
    assert.equal(res.status, 201);
  });

  test("chia sẻ theo email: người nhận xem được, làm quiz được nhưng không sửa/xóa", async () => {
    const shared = await user.post(`${V}/notes/${noteId}/share`).send({ email: "BINH@test.vn" });
    assert.equal(shared.status, 200);
    assert.deepEqual(shared.body.data.sharedWith.map((u: { email: string }) => u.email), ["binh@test.vn"]);

    const list = await binh.get(`${V}/notes`).query({ scope: "shared" });
    assert.equal(list.body.meta.total, 1);
    const note = list.body.data[0];
    assert.equal(note.isOwner, false);
    assert.equal(note.owner.name, "An");
    assert.equal(note.subject.name, "Môn của An");
    assert.deepEqual(note.sharedWith, []);

    assert.equal((await binh.put(`${V}/notes/${noteId}`).send({ title: "x", content: "y", subjectId: note.subjectId })).status, 403);
    assert.equal((await binh.delete(`${V}/notes/${noteId}`)).status, 403);
    assert.equal((await binh.post(`${V}/notes/${noteId}/summary`)).status, 403);
    assert.equal((await binh.post(`${V}/notes/${noteId}/share`).send({ email: "an@test.vn" })).status, 403);

    // Quiz của Bình chỉ Bình thấy.
    const quiz = await binh.post(`${V}/notes/${noteId}/quizzes`).send({ count: 3 });
    assert.equal(quiz.status, 201);
    assert.equal((await user.get(`${V}/quizzes/${quiz.body.data.id}`)).status, 404);
    assert.equal((await user.get(`${V}/quizzes`).query({ noteId })).body.data.length, 0);
    assert.equal((await binh.get(`${V}/quizzes`).query({ noteId })).body.data.length, 1);
  });

  test("email không tồn tại hoặc chia sẻ cho chính mình bị từ chối", async () => {
    for (const email of ["khong-co@test.vn", "an@test.vn"]) {
      const res = await user.post(`${V}/notes/${noteId}/share`).send({ email });
      assert.equal(res.status, 400, email);
      assert.ok(res.body.error.details.email);
    }
  });

  test("bỏ chia sẻ: người nhận không xem được nữa", async () => {
    assert.equal((await user.delete(`${V}/notes/${noteId}/share/${binhId}`)).status, 204);
    assert.equal((await binh.get(`${V}/notes/${noteId}`)).status, 404);
  });
});

describe("Chọn số câu quiz", () => {
  let noteId: string;
  before(async () => {
    resetAiRateLimit();
    noteId = (await createNote(await createSubject("Quiz nhiều câu"))).id;
  });

  /** Quiz trên 10 câu chạy nền: POST trả 202 kèm job, hỏi tiến độ tới khi xong rồi lấy quiz. */
  async function createBigQuiz(count: number) {
    const started = await user.post(`${V}/notes/${noteId}/quizzes`).send({ count });
    assert.equal(started.status, 202);
    assert.equal(started.body.data.status, "running");
    let job = started.body.data;
    while (job.status === "running") {
      await new Promise((r) => setTimeout(r, 20));
      job = (await user.get(`${V}/notes/quiz-jobs/${job.id}`)).body.data;
    }
    assert.equal(job.status, "done");
    assert.equal(job.progress, 100);
    // Người khác không xem được tiến độ job.
    assert.equal((await admin.get(`${V}/notes/quiz-jobs/${job.id}`)).status, 404);
    return (await user.get(`${V}/quizzes/${job.quizId}`)).body.data;
  }

  test("tạo quiz 100 câu (10 lượt AI, chạy nền)", async () => {
    ollama.calls.length = 0;
    const quiz = await createBigQuiz(100);
    assert.equal(new Set(quiz.questions.map((q: { question: string }) => q.question)).size, 100);
    assert.equal(ollama.calls.length, 10);
  });

  test("tạo quiz 3 câu và 25 câu (chia nhiều lượt AI, không trùng câu)", async () => {
    const small = await user.post(`${V}/notes/${noteId}/quizzes`).send({ count: 3 });
    assert.equal(small.body.data.questions.length, 3);

    ollama.calls.length = 0;
    const big = await createBigQuiz(25);
    const questions = big.questions.map((q: { question: string }) => q.question);
    assert.equal(questions.length, 25);
    assert.equal(new Set(questions).size, 25);
    assert.equal(ollama.calls.length, 3); // 10 + 10 + 5
    assert.match(ollama.calls[1].content, /KHÔNG được hỏi lại/);
  });

  test("ghi chú hết ý (AI hỏi lặp): dừng sớm, lưu quiz với số câu đã có", async () => {
    ollama.mode = "repeat";
    ollama.calls.length = 0;
    let job = (await user.post(`${V}/notes/${noteId}/quizzes`).send({ count: 30 })).body.data;
    while (job.status === "running") {
      await new Promise((r) => setTimeout(r, 20));
      job = (await user.get(`${V}/notes/quiz-jobs/${job.id}`)).body.data;
    }
    ollama.mode = "ok";
    assert.equal(job.status, "done");
    assert.equal(job.created, 10);
    assert.match(job.message, /chỉ đủ ý cho 10 câu/);
    assert.equal(ollama.calls.length, 3); // lượt 1 có 10 câu, 2 lượt sau toàn câu trùng thì dừng
    const quiz = (await user.get(`${V}/quizzes/${job.quizId}`)).body.data;
    assert.equal(quiz.questions.length, 10);
  });

  test("không gửi count thì mặc định 5 câu; count sai trả 400", async () => {
    const def = await user.post(`${V}/notes/${noteId}/quizzes`);
    assert.equal(def.body.data.questions.length, 5);
    for (const count of [0, 101, 2.5, "abc"]) {
      const res = await user.post(`${V}/notes/${noteId}/quizzes`).send({ count });
      assert.equal(res.status, 400, String(count));
      assert.ok(res.body.error.details.count);
    }
  });
});

describe("Admin: thống kê và quản lý tài khoản", () => {
  test("thống kê toàn trang đếm tài khoản, ghi chú, quiz", async () => {
    const res = await admin.get(`${V}/admin/stats`);
    assert.equal(res.status, 200);
    const { totals, daily, topUsers } = res.body.data;
    assert.ok(totals.users >= 3);
    assert.equal(totals.admins, 1);
    assert.ok(totals.notes > 0 && totals.quizzes > 0 && totals.pdfNotes > 0);
    assert.equal(daily.length, 14);
    assert.ok(daily.at(-1).notes > 0);
    assert.equal(topUsers[0].name, "An");
  });

  test("tìm, khóa, mở khóa, đổi quyền, xóa tài khoản", async () => {
    const target = await register("Cường", "cuong@test.vn");
    const cuong = as(target.token);
    const subjectId = (await cuong.post(`${V}/subjects`).send({ name: "Môn Cường" })).body.data.id;
    await cuong.post(`${V}/notes`).send({ title: "Của Cường", content: "Nội dung", subjectId });

    const found = await admin.get(`${V}/admin/users`).query({ q: "cuong" });
    assert.equal(found.body.data.length, 1);
    assert.equal(found.body.data[0].notes, 1);

    await admin.patch(`${V}/admin/users/${target.user.id}`).send({ locked: true });
    assert.equal((await cuong.get(`${V}/notes`)).body.error.code, "ACCOUNT_LOCKED");
    const login = await api.post(`${V}/auth/login`).send({ email: "cuong@test.vn", password: "meo-an-ca-7" });
    assert.equal(login.status, 403);
    await admin.patch(`${V}/admin/users/${target.user.id}`).send({ locked: false });
    assert.equal((await cuong.get(`${V}/notes`)).status, 200);

    const promoted = await admin.patch(`${V}/admin/users/${target.user.id}`).send({ role: "admin" });
    assert.equal(promoted.body.data.role, "admin");
    assert.equal((await cuong.get(`${V}/admin/stats`)).status, 200);
    // Được cấp quyền quản trị vẫn thấy ghi chú cũ của mình.
    assert.equal((await cuong.get(`${V}/notes`)).body.meta.total, 1);

    assert.equal((await admin.patch(`${V}/admin/users/${adminAccount.user.id}`).send({ locked: true })).status, 400);
    assert.equal((await admin.delete(`${V}/admin/users/${target.user.id}`)).status, 204);
    assert.equal((await cuong.get(`${V}/auth/me`)).status, 401);
    assert.equal((await admin.get(`${V}/admin/users`).query({ q: "cuong" })).body.data.length, 0);
  });
});
