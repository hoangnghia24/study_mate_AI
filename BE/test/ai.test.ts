/** Unit test validator đầu ra AI (AI-05): dữ liệu lỗi cố ý phải bị loại. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { languageRule, shuffleOptions, splitForQuiz, validateAnswer, validateFlashcards, validateKeyPoints, validatePartPoints, validateQuiz, validateSummary } from "../src/ai/index.js";

const question = (i: number, overrides: Record<string, unknown> = {}) => ({
  question: `Câu ${i}?`,
  options: ["A", "B", "C", "D"].map((key) => ({ key, text: `Đáp án ${key}` })),
  correctKey: "B",
  explanation: "Vì vậy.",
  ...overrides,
});
const quiz = (questions: unknown[]) => ({ questions });
const five = () => [1, 2, 3, 4, 5].map((i) => question(i));

describe("validateQuiz", () => {
  test("hợp lệ: 5 câu, 4 lựa chọn A–D", () => assert.ok(validateQuiz(quiz(five()))));
  test("không phải JSON object", () => assert.equal(validateQuiz(null), null));
  test("thiếu câu (4 câu)", () => assert.equal(validateQuiz(quiz(five().slice(1))), null));
  test("thừa câu (6 câu): lấy 5 câu đầu", () => assert.equal(validateQuiz(quiz([...five(), question(6)]))?.length, 5));
  test("chọn số câu: 3 câu hợp lệ khi count = 3, thiếu khi count = 10", () => {
    assert.equal(validateQuiz(quiz(five().slice(0, 3)), 3)?.length, 3);
    assert.equal(validateQuiz(quiz(five()), 10), null);
  });
  test("chỉ 3 lựa chọn", () => {
    const qs = five();
    qs[0] = question(1, { options: qs[0].options.slice(0, 3) });
    assert.equal(validateQuiz(quiz(qs)), null);
  });
  test("key sai thứ tự / không phải A–D", () => {
    const qs = five();
    qs[2] = question(3, { options: ["A", "B", "D", "E"].map((key) => ({ key, text: "x" })) });
    assert.equal(validateQuiz(quiz(qs)), null);
  });
  test("correctKey ngoài A–D", () => {
    const qs = five();
    qs[1] = question(2, { correctKey: "E" });
    assert.equal(validateQuiz(quiz(qs)), null);
  });
  test("câu hỏi trùng (không phân biệt hoa thường)", () => {
    const qs = five();
    qs[4] = question(1, { question: "CÂU 1?" });
    assert.equal(validateQuiz(quiz(qs)), null);
  });
  test("câu hỏi hoặc giải thích rỗng", () => {
    const qs = five();
    qs[0] = question(1, { question: "   " });
    assert.equal(validateQuiz(quiz(qs)), null);
    const qs2 = five();
    qs2[0] = question(1, { explanation: "" });
    assert.equal(validateQuiz(quiz(qs2)), null);
  });
  test("lựa chọn có text rỗng", () => {
    const qs = five();
    qs[3] = question(4, { options: ["A", "B", "C", "D"].map((key) => ({ key, text: key === "C" ? "" : "x" })) });
    assert.equal(validateQuiz(quiz(qs)), null);
  });
});

describe("validateSummary", () => {
  test("hợp lệ và được cắt khoảng trắng", () => assert.deepEqual(validateSummary({ points: [" a ", "b", "c"] }), ["a", "b", "c"]));
  test("ít hơn 3 ý", () => assert.equal(validateSummary({ points: ["a", "b"] }), null));
  test("nhiều hơn 7 ý", () => assert.equal(validateSummary({ points: Array(8).fill("a") }), null));
  test("ý rỗng hoặc không phải chuỗi", () => {
    assert.equal(validateSummary({ points: ["a", "", "c"] }), null);
    assert.equal(validateSummary({ points: ["a", 1, "c"] }), null);
  });
  test("thiếu trường points", () => assert.equal(validateSummary({ summary: "x" }), null));
});

describe("validateKeyPoints / validatePartPoints (PDF)", () => {
  test("hợp lệ", () => {
    assert.ok(validateKeyPoints({ title: "T", points: ["a", "b", "c"] }));
    assert.ok(validatePartPoints({ points: ["a", "b"] }));
  });
  test("thiếu tiêu đề", () => assert.equal(validateKeyPoints({ points: ["a", "b", "c"] }), null));
  test("tiêu đề dài bị cắt còn 150 ký tự", () =>
    assert.equal(validateKeyPoints({ title: "x".repeat(300), points: ["a", "b", "c"] })?.title.length, 150));
  test("phần PDF chỉ có 1 ý", () => assert.equal(validatePartPoints({ points: ["a"] }), null));
});

describe("Chỉnh prompt sau AI-06", () => {
  test("đoán ngôn ngữ ghi chú", () => {
    assert.match(languageRule("Quang hợp diễn ra ở lục lạp của tế bào thực vật."), /tiếng Việt/);
    assert.match(languageRule("A hash table stores key-value pairs in buckets."), /English/);
  });

  test("xáo lựa chọn vẫn giữ đúng đáp án", () => {
    const q = question(1, { correctKey: "B" });
    const correctText = q.options[1].text;
    for (let i = 0; i < 20; i++) {
      const s = shuffleOptions(q);
      assert.deepEqual(s.options.map((o) => o.key), ["A", "B", "C", "D"]);
      assert.equal(s.options.find((o) => o.key === s.correctKey)!.text, correctText);
    }
  });
});

describe("splitForQuiz (quiz lớn hỏi lần lượt từng đoạn của ghi chú dài)", () => {
  test("ghi chú ngắn giữ nguyên 1 đoạn", () => {
    assert.deepEqual(splitForQuiz("Một ghi chú ngắn.", 10), ["Một ghi chú ngắn."]);
  });
  test("ghi chú dài chia theo dòng, không mất chữ nào", () => {
    const content = Array.from({ length: 40 }, (_, i) => `Dòng ${i} `.repeat(30)).join("\n");
    const parts = splitForQuiz(content, 10);
    assert.ok(parts.length > 1 && parts.length <= 10);
    assert.equal(parts.join("\n"), content);
  });
});

describe("validateFlashcards / validateAnswer (tính năng mới)", () => {
  const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ front: `Thẻ ${i}`, back: `Nghĩa ${i}` }));
  test("bộ thẻ hợp lệ, thừa thì cắt bớt", () => {
    assert.equal(validateFlashcards({ cards: cards(12) }, 10)?.length, 10);
  });
  test("thiếu thẻ, mặt rỗng hoặc trùng mặt trước thì loại", () => {
    assert.equal(validateFlashcards({ cards: cards(4) }, 5), null);
    assert.equal(validateFlashcards({ cards: [...cards(4), { front: " ", back: "x" }] }, 5), null);
    assert.equal(validateFlashcards({ cards: [...cards(4), { front: "THẺ 0", back: "x" }] }, 5), null);
    assert.equal(validateFlashcards(null, 5), null);
  });
  test("câu trả lời cần answer là chữ và found là boolean", () => {
    assert.deepEqual(validateAnswer({ answer: " Có. ", found: true }), { answer: "Có.", found: true });
    assert.equal(validateAnswer({ answer: "", found: true }), null);
    assert.equal(validateAnswer({ answer: "Có", found: "yes" }), null);
  });
});
