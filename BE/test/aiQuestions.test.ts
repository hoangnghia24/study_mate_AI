/** Test lọc câu hỏi hỏng do AI tạo: lựa chọn trùng nhau, giải thích nhắc sai chữ cái, đáp án điền từ sai. */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import { FACT_LINES, ollama, setup } from "./helpers.js";

const ctx = await setup();
const { generateQuiz } = await import("../src/ai/index.js");
const { cleanChoice, hasSameOptions, nameOptions } = await import("../src/ai/choiceText.js");
const { isSameAnswer } = await import("../src/ai/fillAnswer.js");
after(() => ctx.teardown());
beforeEach(() => {
  ollama.mode = "ok";
  ollama.editChoice = null;
  ollama.calls.length = 0;
});

const options = (...texts: string[]) => texts.map((text, i) => ({ key: "ABCD"[i], text }));
const PORTS = options("80", "443", "53", "22");
const choice = (explanation: string, opts = PORTS, correctKey = "B") => cleanChoice({ options: opts, correctKey, explanation });

describe("Lựa chọn trùng nhau", () => {
  test("chỉ khác hoa thường, khoảng trắng, dấu chấm cuối là trùng", () => {
    assert.ok(hasSameOptions(["Tầng mạng", "tầng  mạng.", "Tầng vật lý", "Tầng ứng dụng"]));
    assert.equal(choice("Vì vậy.", options("UDP", "TCP", "udp ", "HTTP")), null);
  });
  test("ký hiệu khác nhau thì không phải trùng", () => {
    assert.ok(!hasSameOptions(["$x^2$", "$x_2$", "$x2$", "$-x^2$"]));
    assert.ok(!hasSameOptions(["C", "C++", "C#", "Java"]));
  });
  test("lựa chọn trỏ tới chữ cái khác thì bỏ, vì thứ tự sẽ bị xáo", () => {
    for (const text of ["Cả A và B", "Cả hai đáp án A và C", "Both A and B", "A và B"]) assert.equal(choice("Vì vậy.", options("80", "443", "53", text)), null, text);
    assert.ok(choice("Vì vậy.", options("Cả hai giao thức", "Chỉ TCP", "Both protocols", "ARP và DNS")));
  });
  test("bỏ nhãn chữ cái chép kèm trong lựa chọn", () => {
    assert.deepEqual(choice("Vì vậy.", options("A. 80", "B. 443", "C. 53", "D. 22"))!.options, PORTS);
    assert.equal(choice("Vì vậy.", options("A. Smith", "443", "53", "22"))!.options[0].text, "A. Smith");
  });
});

describe("Chữ cái đáp án trong lời giải thích", () => {
  test("đổi thành nội dung lựa chọn", () => {
    const cases: [string, string][] = [
      ["Đáp án đúng là B vì HTTPS dùng cổng này.", "Đáp án đúng là “443” vì HTTPS dùng cổng này."],
      ["Đáp án B có mã hóa.", "Đáp án “443” có mã hóa."],
      ["HTTPS có mã hóa (đáp án B).", "HTTPS có mã hóa (đáp án “443”)."],
      ["Phương án A, C và D sai.", "Phương án “80”, “53” và “22” sai."],
      ["B đúng vì có mã hóa. A sai vì là HTTP.", "“443” đúng vì có mã hóa. “80” sai vì là HTTP."],
      ["The correct answer is (B).", "The correct answer is “443”."],
      ["Option A is wrong because it is HTTP.", "Option “80” is wrong because it is HTTP."],
    ];
    for (const [before, after] of cases) assert.equal(choice(before)?.explanation, after);
  });
  test("không đụng tới chữ cái là nội dung bài", () => {
    for (const text of ["Vitamin C tan trong nước.", "Answer: A router forwards packets.", "Lựa chọn C++ vì nhanh.", "Đáp án Bắc Cực.", "Cây B đúng thứ tự khóa.", "Đáp án B-tree."]) {
      assert.equal(nameOptions(text, PORTS), text);
    }
    const blood = options("A", "B", "AB", "O");
    assert.equal(choice("Đáp án A là nhóm máu có kháng nguyên A.", blood, "A")!.explanation, "Đáp án A là nhóm máu có kháng nguyên A.");
  });
  test("giải thích nói đáp án khác với correctKey thì bỏ câu", () => {
    for (const text of ["Đáp án đúng là C.", "C là đáp án đúng.", "C đúng vì thế.", "The correct answer is C."]) assert.equal(choice(text), null, text);
    assert.ok(choice("Đáp án sai là C."));
  });
});

describe("Cách viết khác của đáp án điền từ", () => {
  const NOTE = "TCP dùng bắt tay ba bước. UDP là giao thức phi kết nối. Hệ quản trị cơ sở dữ liệu (DBMS) lưu dữ liệu. TCP là giao thức hướng kết nối.";
  const same = (a: string, b: string) => isSameAnswer(a, b, NOTE);
  test("nhận tên viết tắt, tên tiếng Anh, cách viết số", () => {
    assert.ok(same("bắt tay ba bước", "bắt tay 3 bước"));
    assert.ok(same("bắt tay ba bước", "three-way handshake"));
    assert.ok(same("hướng kết nối", "connection-oriented"));
    assert.ok(same("TCP", "Transmission Control Protocol"));
    assert.ok(same("cơ sở dữ liệu", "CSDL"));
    assert.ok(same("Hệ quản trị cơ sở dữ liệu", "DBMS"));
  });
  test("bỏ đáp án sai số, khái niệm khác, cùng ngôn ngữ mà khác chữ", () => {
    assert.ok(!same("bắt tay ba bước", "Bắt tay 4 bước"));
    assert.ok(!same("bắt tay ba bước", "four-way handshake"));
    assert.ok(!same("TCP", "UDP"));
    assert.ok(!same("hướng kết nối", "UDP"));
    assert.ok(!same("hướng kết nối", "phi kết nối"));
    assert.ok(!same("80", "443"));
    assert.ok(!same("80", " . "));
  });
});

describe("Tạo quiz khi AI trả câu hỏng", () => {
  const content = FACT_LINES.slice(0, 20).join("\n");
  const spoil = (q: { options: { key: string; text: string }[] }) => ({ ...q, options: q.options.map((o) => ({ ...o, text: "Giống nhau" })) }) as never;

  test("bỏ câu có lựa chọn trùng nhau và xin câu bù", async () => {
    ollama.editChoice = (q, i) => (ollama.calls.length === 1 && i < 2 ? spoil(q) : q);
    const { questions } = await generateQuiz(content, 5);
    assert.equal(questions.length, 5);
    assert.equal(ollama.calls.length, 2);
    for (const q of questions) assert.ok(!hasSameOptions(q.options.map((o) => o.text)));
  });
  test("vẫn thiếu câu tốt thì trả quiz ngắn hơn, còn quá ít thì báo lỗi", async () => {
    ollama.editChoice = (q, i) => (ollama.calls.length === 1 && i < 3 ? q : spoil(q));
    await assert.rejects(generateQuiz(content, 10), { code: "AI_INVALID_OUTPUT" });
    ollama.calls.length = 0;
    // Lượt bù hỏng cả lượt: vẫn giữ 3 câu tốt của lượt đầu.
    assert.equal((await generateQuiz(content, 5)).questions.length, 3);
  });
  test("lời giải thích đúng với thứ tự sau khi xáo", async () => {
    ollama.editChoice = (q) => ({ ...q, explanation: `Đáp án đúng là ${q.correctKey}.` });
    for (const q of (await generateQuiz(content, 10)).questions) {
      const right = q.options.find((o) => o.key === q.correctKey)!.text;
      assert.equal(q.explanation, `Đáp án đúng là “${right}”.`);
    }
  });
});
