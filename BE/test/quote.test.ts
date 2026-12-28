/** Câu trích nguồn: code tự dò câu AI trích trong ghi chú, câu không có thật thì không được hiện như trích dẫn. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, describe, test } from "node:test";
import supertest from "supertest";
import { locateQuote } from "../src/ai/quote.js";
import { noteText } from "../src/utils/noteContent.js";
import { ollama, setup } from "./helpers.js";

const NOTE = `Tầng giao vận có hai giao thức chính.
- TCP là giao thức hướng kết nối: hai bên phải bắt tay ba bước trước khi gửi dữ liệu.
1. UDP không thiết lập kết nối và không gửi lại gói bị mất.
Máy chủ HTTPS lắng nghe ở cổng 443, còn HTTP dùng cổng 80.`;

describe("locateQuote", () => {
  test("chép đúng, hoặc chỉ khác hoa thường, dấu câu, khoảng trắng: trả về chữ thật trong ghi chú", () => {
    const real = "UDP không thiết lập kết nối và không gửi lại gói bị mất.";
    for (const quote of [real, `"${real}"`, "- udp  không thiết lập kết nối, và không gửi lại gói bị mất", `1. ${real}`, real.normalize("NFD")]) {
      assert.equal(locateQuote(NOTE, quote), real, quote);
    }
  });
  test("một phần của câu", () => assert.equal(locateQuote(NOTE, "bắt tay ba bước trước khi"), "bắt tay ba bước trước khi"));
  test("lệch vài chữ: vẫn trả về câu thật, không phải chữ của AI", () =>
    assert.equal(
      locateQuote(NOTE, "TCP là một giao thức hướng kết nối, hai bên phải bắt tay ba bước trước khi gửi các dữ liệu"),
      "TCP là giao thức hướng kết nối: hai bên phải bắt tay ba bước trước khi gửi dữ liệu.",
    ));
  test("sai số hoặc thêm bớt từ phủ định là đổi nghĩa: không nhận", () => {
    assert.equal(locateQuote(NOTE, "Máy chủ HTTPS lắng nghe ở cổng 8443, còn HTTP dùng cổng 80."), null);
    assert.equal(locateQuote(NOTE, "UDP thiết lập kết nối và không gửi lại gói bị mất."), null);
  });
  test("không cắt giữa từ: cổng 44 không phải cổng 443", () => assert.equal(locateQuote(NOTE, "Máy chủ HTTPS lắng nghe ở cổng 44"), null));
  test("câu bịa, quá ngắn hoặc không phải chữ", () => {
    for (const bad of ["IPv6 dùng địa chỉ dài 128 bit nên không bao giờ hết.", "TCP", "giao thức", "", "...", null, undefined, 5, ["TCP"]]) {
      assert.equal(locateQuote(NOTE, bad), null, String(bad));
    }
  });
  test("ghi chú HTML: qua thẻ in đậm và hàng trong bảng", () => {
    const text = noteText(
      "<p><strong>Khóa chính</strong> xác định duy nhất mỗi hàng.</p>" +
        "<table><tbody><tr><th><p>Dịch vụ</p></th><th><p>Cổng</p></th></tr><tr><td><p>Thư điện tử SMTP</p></td><td><p>25</p></td></tr><tr><td><p>DNS</p></td><td><p>53 UDP</p></td></tr></tbody></table>",
    );
    assert.equal(locateQuote(text, "Khóa chính xác định duy nhất mỗi hàng."), "Khóa chính xác định duy nhất mỗi hàng.");
    assert.equal(locateQuote(text, "Thư điện tử SMTP | 25"), "Thư điện tử SMTP 25");
    assert.equal(locateQuote(text, "DNS | 53 UDP"), "DNS 53 UDP");
  });
  test("công thức toán ở đầu hoặc cuối câu trích giữ đủ dấu $", () => {
    const math = "Nghiệm là $x = \\frac{-b}{2a}$. Chu vi hình tròn bằng $2\\pi r$ với $r$ là bán kính.";
    assert.equal(locateQuote(math, "Nghiệm là $x = \\frac{-b}{2a}$"), "Nghiệm là $x = \\frac{-b}{2a}$.");
    assert.equal(locateQuote(math, "$2\\pi r$ với $r$ là bán kính"), "$2\\pi r$ với $r$ là bán kính.");
    assert.equal(locateQuote(math, "Chu vi hình tròn bằng"), "Chu vi hình tròn bằng");
  });
  test("câu rất dài được cắt bớt ở ranh giới từ", () => {
    const long = Array.from({ length: 200 }, (_, i) => `từ${i}`).join(" ");
    const quote = locateQuote(long, long)!;
    assert.ok(quote.length <= 400 && long.startsWith(`${quote} `));
  });
});

const V = "/api/v1";
let api: ReturnType<typeof supertest>;
let teardown: () => Promise<void>;
let auth: { Authorization: string };
let subjectId: string;
let noteId: string;

before(async () => {
  const { app, teardown: stop } = await setup();
  teardown = stop;
  api = supertest(app);
  const { body } = await api.post(`${V}/auth/register`).send({ name: "Trích", email: "trich@test.vn", password: randomUUID() });
  auth = { Authorization: `Bearer ${body.data.token}` };
  subjectId = (await api.post(`${V}/subjects`).set(auth).send({ name: "Mạng", color: "#2E5E52" })).body.data.id;
  noteId = (await api.post(`${V}/notes`).set(auth).send({ title: "Giao vận", content: NOTE, subjectId })).body.data.id;
});
after(() => teardown());
afterEach(() => {
  ollama.quote = null;
  ollama.mode = "ok";
  ollama.beforeReply = null;
});

const FIRST_LINE = "Tầng giao vận có hai giao thức chính.";
const newQuiz = async (count: number) => (await api.post(`${V}/notes/${noteId}/quizzes`).set(auth).send({ count })).body.data;
const details = async (id: string) => (await api.get(`${V}/quizzes/${id}/questions`).set(auth)).body.data.questions;

describe("Câu trích trong quiz", () => {
  test("không lộ trước khi nộp; có ở kết quả, xem lại, ôn câu sai và thi thử", async () => {
    const quiz = await newQuiz(3);
    assert.ok(!JSON.stringify(quiz).includes("quote"));
    const full = await details(quiz.id);
    assert.deepEqual(full.map((q: { quote: string }) => q.quote), Array(3).fill(FIRST_LINE));

    const wrong = "ABCD".replace(full[0].correctKey, "")[0];
    const answers = full.map((q: { id: string; correctKey: string }, i: number) => ({ questionId: q.id, selectedKey: i ? q.correctKey : wrong }));
    const result = (await api.post(`${V}/quizzes/${quiz.id}/submit`).set(auth).send({ answers })).body.data;
    assert.equal(result.results[0].quote, FIRST_LINE);
    assert.equal((await api.get(`${V}/quizzes/${quiz.id}/attempts/0`).set(auth)).body.data.results[1].quote, FIRST_LINE);

    assert.ok(!JSON.stringify((await api.get(`${V}/review/mistakes`).set(auth)).body).includes("quote"));
    const review = await api.post(`${V}/review/mistakes/${full[0].id}`).set(auth).send({ selectedKey: full[0].correctKey });
    assert.equal(review.body.data.quote, FIRST_LINE);

    const exam = (await api.post(`${V}/exams`).set(auth).send({ noteIds: [noteId], count: 2, minutes: 5 })).body.data;
    assert.ok(!JSON.stringify(exam).includes("quote"));
    const done = (await api.post(`${V}/exams/${exam.id}/submit`).set(auth).send({ answers: {} })).body.data;
    assert.equal(done.questions[0].quote, FIRST_LINE);
    assert.equal(done.questions[0].noteId, noteId);
  });

  test("câu trích bịa: gọi AI thêm một lượt để thay câu đó", async () => {
    let asked = 0;
    ollama.quote = () => (++asked <= 2 ? "Câu này AI tự bịa ra, không có trong bài." : FIRST_LINE);
    const calls = ollama.calls.length;
    const quiz = await newQuiz(5);
    assert.equal(ollama.calls.length - calls, 2);
    assert.equal(quiz.questions.length, 5);
    assert.ok((await details(quiz.id)).every((q: { quote: string | null }) => q.quote === FIRST_LINE));
  });

  test("AI luôn bịa câu trích: chỉ gọi thêm một lượt, vẫn đủ câu và đánh dấu null", async () => {
    ollama.quote = () => "Câu này AI tự bịa ra, không có trong bài.";
    const calls = ollama.calls.length;
    const quiz = await newQuiz(5);
    assert.equal(ollama.calls.length - calls, 2);
    const full = await details(quiz.id);
    assert.deepEqual(full.map((q: { quote: null }) => q.quote), Array(5).fill(null));

    // Người học tự sửa câu thì không còn cảnh báo thiếu câu trích.
    const { question, options, correctKey, explanation } = full[0];
    const body = { question, correctKey, explanation, options: Object.fromEntries(options.map((o: { key: string; text: string }) => [o.key, o.text])) };
    const saved = await api.patch(`${V}/quizzes/${quiz.id}/questions/${full[0].id}`).set(auth).send(body);
    assert.equal(saved.status, 200);
    assert.ok(!("quote" in saved.body.data));
    assert.ok(!("quote" in (await details(quiz.id))[0]));
  });

  test("lượt gọi thêm bị lỗi: vẫn trả quiz đang có", async () => {
    ollama.quote = () => {
      ollama.mode = "down";
      return "Câu này AI tự bịa ra, không có trong bài.";
    };
    assert.equal((await newQuiz(3)).questions.length, 3);
  });
});

describe("Câu trích trong hỏi đáp", () => {
  const ask = async (path: string, question = "TCP là gì?") => (await api.post(`${V}${path}/questions`).set(auth).send({ question })).body.data;

  test("hỏi về ghi chú: lưu câu có thật, bỏ câu bịa; câu ngoài lề không có trích dẫn", async () => {
    assert.deepEqual((await ask(`/notes/${noteId}`)).quotes, [{ noteId, text: FIRST_LINE }]);
    ollama.quote = () => "Câu này AI tự bịa ra, không có trong bài.";
    assert.deepEqual((await ask(`/notes/${noteId}`)).quotes, []);
    assert.deepEqual((await ask(`/notes/${noteId}`, "Chuyện ngoài lề?")).quotes, []);
    assert.equal((await api.get(`${V}/notes/${noteId}/questions`).set(auth)).body.data[2].quotes[0].text, FIRST_LINE);
  });

  test("hỏi theo môn: câu trích trỏ đúng ghi chú, kể cả ghi chú AI quên kể tên", async () => {
    const other = (await api.post(`${V}/notes`).set(auth).send({ title: "Cây", content: "Cây nhị phân là cây mà mỗi nút có tối đa hai con, duyệt theo ba thứ tự.", subjectId })).body.data.id;
    ollama.quote = () => "Cây nhị phân là cây mà mỗi nút có tối đa hai con";
    const item = await ask(`/subjects/${subjectId}`);
    assert.deepEqual(item.quotes, [{ noteId: other, text: "Cây nhị phân là cây mà mỗi nút có tối đa hai con" }]);
    assert.deepEqual(item.sources.map((s: { title: string }) => s.title).sort(), ["Cây", "Giao vận"]);
  });

  test("câu hỏi cũ không có trường quotes thì không trả mảng rỗng", async () => {
    const { NoteQuestion } = await import("../src/models/NoteQuestion.js");
    const { insertedId } = await NoteQuestion.collection.insertOne({ note: "x", question: "cũ", answer: "cũ" } as never);
    assert.ok(!("quotes" in (await NoteQuestion.findById(insertedId))!.toObject()));
    await NoteQuestion.collection.deleteOne({ _id: insertedId });
  });
});
