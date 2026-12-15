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

const longContent =
  "Mô hình TCP/IP gồm bốn tầng: ứng dụng, giao vận, internet và truy cập mạng. Mạng máy tính dùng giao thức để truyền dữ liệu.";

async function createSubject(name: string) {
  const res = await api.post(`${V}/subjects`).send({ name, color: "#3B82F6" });
  assert.equal(res.status, 201);
  return res.body.data.id as string;
}

async function createNote(subjectId: string, title = "Mạng máy tính", content = longContent) {
  const res = await api.post(`${V}/notes`).send({ title, content, subjectId });
  assert.equal(res.status, 201);
  return res.body.data;
}

describe("F1 – Quản lý môn học", () => {
  test("tạo, liệt kê, sửa môn học", async () => {
    const id = await createSubject("Toán rời rạc");
    const list = await api.get(`${V}/subjects`);
    assert.ok(list.body.data.some((s: { id: string }) => s.id === id));
    const put = await api.put(`${V}/subjects/${id}`).send({ name: "Toán rời rạc 2", color: "#7045B5" });
    assert.equal(put.status, 200);
    assert.equal(put.body.data.name, "Toán rời rạc 2");
  });

  test("chặn tên trùng không phân biệt hoa thường", async () => {
    await createSubject("Hệ điều hành");
    const res = await api.post(`${V}/subjects`).send({ name: "hệ ĐIỀU hành" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
    assert.ok(res.body.error.details.name);
  });

  test("màu sai định dạng và tên rỗng trả 400", async () => {
    const res = await api.post(`${V}/subjects`).send({ name: "", color: "red" });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.details.name && res.body.error.details.color);
  });

  test("xóa môn còn ghi chú trả 409 SUBJECT_IN_USE, xóa môn trống trả 204", async () => {
    const used = await createSubject("Môn đang dùng");
    await createNote(used);
    const blocked = await api.delete(`${V}/subjects/${used}`);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, "SUBJECT_IN_USE");

    const empty = await createSubject("Môn trống");
    assert.equal((await api.delete(`${V}/subjects/${empty}`)).status, 204);
    assert.equal((await api.delete(`${V}/subjects/${empty}`)).status, 404);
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
    assert.equal(note.subject, undefined);
  });

  test("thiếu tiêu đề trả 400 kèm details", async () => {
    const res = await api.post(`${V}/notes`).send({ content: "abc", subjectId: subjectA });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.details.title);
  });

  test("môn không tồn tại và id sai trả lỗi đúng", async () => {
    const bad = await api.post(`${V}/notes`).send({ title: "x", content: "y", subjectId: "665f0c2a9b1e4a0012ab34cd" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.details.subjectId);
    const missing = await api.get(`${V}/notes/không-phải-id`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.details.resource, "note");
  });

  test("sửa ghi chú đổi được môn", async () => {
    const note = await createNote(subjectA, "Ghi chú đổi môn");
    const res = await api.put(`${V}/notes/${note.id}`).send({ title: "Đã đổi", content: "SQL", subjectId: subjectB });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.subjectId, subjectB);
  });

  test("lọc theo môn, tìm kiếm (kể cả không dấu) và phân trang", async () => {
    for (let i = 1; i <= 3; i++) await createNote(subjectB, `Truy vấn SQL ${i}`, "SELECT và JOIN trong cơ sở dữ liệu.");
    const filtered = await api.get(`${V}/notes`).query({ subjectId: subjectB });
    assert.ok(filtered.body.data.every((n: { subjectId: string }) => n.subjectId === subjectB));

    const paged = await api.get(`${V}/notes`).query({ subjectId: subjectB, limit: 2, page: 2 });
    assert.deepEqual(paged.body.meta, { page: 2, limit: 2, total: 4 });
    assert.equal(paged.body.data.length, 2);

    const upper = await api.get(`${V}/notes`).query({ q: "TRUY VẤN" });
    assert.equal(upper.body.meta.total, 3);
    const noAccent = await api.get(`${V}/notes`).query({ q: "truy van sql" });
    assert.equal(noAccent.body.meta.total, 3);
    const special = await api.get(`${V}/notes`).query({ q: "(.*" });
    assert.equal(special.status, 200);
  });

  test("danh sách sắp xếp theo updatedAt giảm dần, limit tối đa 50", async () => {
    const res = await api.get(`${V}/notes`).query({ limit: 999 });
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
    const first = await api.post(`${V}/notes/${note.id}/summary`);
    assert.equal(first.status, 200);
    assert.equal(first.body.data.model, "mock-model");
    assert.ok(first.body.data.points.length >= 3);
    const second = await api.post(`${V}/notes/${note.id}/summary`);
    const saved = await api.get(`${V}/notes/${note.id}`);
    assert.equal(saved.body.data.aiSummary.generatedAt, second.body.data.generatedAt);
  });

  test("nội dung dưới 50 ký tự trả 422", async () => {
    const note = await createNote(subjectId, "Ngắn", "Quá ngắn");
    const res = await api.post(`${V}/notes/${note.id}/summary`);
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "NOTE_CONTENT_TOO_SHORT");
  });

  test("AI trả sai định dạng: thử lại 1 lần rồi 502; Ollama lỗi: 503", async () => {
    const note = await createNote(subjectId);
    ollama.mode = "invalid";
    ollama.calls.length = 0;
    const invalid = await api.post(`${V}/notes/${note.id}/summary`);
    assert.equal(invalid.status, 502);
    assert.equal(invalid.body.error.code, "AI_INVALID_OUTPUT");
    assert.equal(ollama.calls.length, 2);
    ollama.mode = "down";
    const down = await api.post(`${V}/notes/${note.id}/summary`);
    assert.equal(down.status, 503);
    assert.equal(down.body.error.code, "AI_UNAVAILABLE");
    ollama.mode = "ok";
  });

  test("tạo quiz 5 câu, không lộ đáp án; nộp bài chấm đúng; xóa ghi chú xóa quiz", async () => {
    const note = await createNote(subjectId);
    const created = await api.post(`${V}/notes/${note.id}/quizzes`);
    assert.equal(created.status, 201);
    const quiz = created.body.data;
    assert.equal(quiz.questions.length, 5);
    assert.doesNotMatch(JSON.stringify(quiz), /correctKey|explanation/);
    const fetched = await api.get(`${V}/quizzes/${quiz.id}`);
    assert.doesNotMatch(JSON.stringify(fetched.body), /correctKey|explanation/);

    // Trả lời đúng câu 1 và 5, sai câu 2–4 (lựa chọn đúng có chữ "Đúng").
    const answers = quiz.questions.map((q: Question, i: number) => ({ questionId: q.id, selectedKey: pick(q, i === 0 || i === 4) }));
    const submit = await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    assert.equal(submit.status, 200);
    assert.equal(submit.body.data.score, 2);
    assert.equal(submit.body.data.total, 5);
    assert.deepEqual(submit.body.data.results.map((r: { isCorrect: boolean }) => r.isCorrect), [true, false, false, false, true]);
    assert.ok(submit.body.data.results.every((r: { explanation: string }) => r.explanation));

    // Thiếu câu và trùng câu đều trả 400.
    const missing = await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: answers.slice(1) });
    assert.equal(missing.status, 400);
    const duplicate = await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: [...answers.slice(1), answers[1]] });
    assert.equal(duplicate.status, 400);
    const badKey = await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers: [{ ...answers[0], selectedKey: "E" }, ...answers.slice(1)] });
    assert.equal(badKey.status, 400);

    // Làm lại: thêm attempt; lịch sử theo ghi chú hiển thị đủ.
    await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    const history = await api.get(`${V}/quizzes`).query({ noteId: note.id });
    assert.equal(history.body.data.length, 1);
    assert.equal(history.body.data[0].attempts.length, 2);

    assert.equal((await api.delete(`${V}/notes/${note.id}`)).status, 204);
    assert.equal((await api.get(`${V}/quizzes/${quiz.id}`)).status, 404);
  });

  test("thống kê tổng quan đếm đúng quiz và điểm", async () => {
    const note = await createNote(subjectId);
    const quiz = (await api.post(`${V}/notes/${note.id}/quizzes`)).body.data;
    const answers = quiz.questions.map((q: Question) => ({ questionId: q.id, selectedKey: pick(q, true) }));
    await api.post(`${V}/quizzes/${quiz.id}/submit`).send({ answers });
    const stats = await api.get(`${V}/stats`);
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
      const res = await api.get(`${V}/notes/import-pdf/${jobId}`);
      if (["done", "failed"].includes(res.body.data.status)) return res.body.data;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("job timeout");
  }

  test("PDF 300 trang: AI đọc 6 phần rải đều rồi gộp, tạo ghi chú", async () => {
    ollama.calls.length = 0;
    const res = await api
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", makePdf(300), { filename: "sach.pdf", contentType: "application/pdf" });
    assert.equal(res.status, 202);
    const job = await waitForJob(res.body.data.id);
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.equal(ollama.calls.length, 7); // 6 phần + 1 lần gộp
    assert.ok(ollama.calls.slice(0, 6).every((c) => c.content.length <= 8000));
    assert.match(ollama.calls[5].content, /Page 25\d line/); // phần cuối nằm ở cuối sách

    const note = (await api.get(`${V}/notes/${job.noteId}`)).body.data;
    assert.equal(note.title, "Tài liệu thử");
    assert.match(note.content, /\(300 trang\)/);
    assert.match(note.content, /Phần 6 \(trang 25\d–/);
  });

  test("PDF ngắn chỉ gọi AI 1 lần, dùng tiêu đề người dùng nhập", async () => {
    ollama.calls.length = 0;
    const res = await api
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .field("title", "Tiêu đề của tôi")
      .attach("file", makePdf(2), { filename: "ngan.pdf", contentType: "application/pdf" });
    const job = await waitForJob(res.body.data.id);
    assert.equal(job.status, "done");
    assert.equal(ollama.calls.length, 1);
    assert.equal((await api.get(`${V}/notes/${job.noteId}`)).body.data.title, "Tiêu đề của tôi");
  });

  test("file không phải PDF, thiếu file, PDF không có chữ đều báo lỗi rõ", async () => {
    const fake = await api
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", Buffer.from("not a pdf"), { filename: "x.pdf", contentType: "application/pdf" });
    assert.equal(fake.status, 400);
    assert.ok(fake.body.error.details.file);

    const noFile = await api.post(`${V}/notes/import-pdf`).field("subjectId", subjectId);
    assert.equal(noFile.status, 400);

    const empty = await api
      .post(`${V}/notes/import-pdf`)
      .field("subjectId", subjectId)
      .attach("file", makePdf(3, 0), { filename: "scan.pdf", contentType: "application/pdf" });
    const job = await waitForJob(empty.body.data.id);
    assert.equal(job.status, "failed");
    assert.equal(job.error.code, "PDF_NO_TEXT");
  });

  test("job không tồn tại trả 404", async () => {
    const res = await api.get(`${V}/notes/import-pdf/khong-co`);
    assert.equal(res.status, 404);
  });
});

describe("Giới hạn tốc độ AI", () => {
  test("quá 10 lần gọi AI mỗi phút trả 429 RATE_LIMITED", async () => {
    resetAiRateLimit();
    const subjectId = await createSubject("Rate limit");
    const note = await createNote(subjectId, "Ngắn", "ngắn");
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await api.post(`${V}/notes/${note.id}/summary`)).status;
    assert.equal(last, 429);
  });
});
