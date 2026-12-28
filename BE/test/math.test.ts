/** Test công thức toán: nhận ra $...$, lưu và lọc trong ghi chú, gửi AI, sửa LaTeX trong JSON của AI. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { ollama, setup } from "./helpers.js";

const ctx = await setup();
const { cleanNoteHtml, noteText, visibleText } = await import("../src/utils/noteContent.js");
const { mathRule, parseAiJson } = await import("../src/utils/mathText.js");
const { resetAiRateLimit } = await import("../src/utils/rateLimit.js");
const { htmlText } = await import("../../FE/src/lib/noteHtml.js");
const { mathSource, splitMath, stripMath } = await import("../../FE/src/lib/mathText.js");

const api = request(ctx.app);
const V = "/api/v1";
after(() => ctx.teardown());
beforeEach(() => {
  resetAiRateLimit();
  ollama.mode = "ok";
});

const reg = await api.post(`${V}/auth/register`).send({ name: "Lý", email: "ly@math.vn", password: randomUUID() });
const auth = { Authorization: `Bearer ${reg.body.data.token}` };
const subjectId = (await api.post(`${V}/subjects`).set(auth).send({ name: "Toán" })).body.data.id;

const mathHtml =
  '<p>Nghiệm: <span data-math="inline">$x_1 &lt; \\frac{-b}{2a}$</span> khi a khác 0.</p>' +
  '<p data-math="block">$$\\begin{pmatrix} a &amp; b \\\\ c &amp; d \\end{pmatrix}$$</p>';

describe("Công thức trong ghi chú", () => {
  test("lưu và đọc lại nguyên vẹn, bỏ data-math lạ", async () => {
    const res = await api.post(`${V}/notes`).set(auth).send({ title: "Công thức", content: mathHtml, subjectId });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.content, mathHtml);
    assert.doesNotMatch(cleanNoteHtml('<p data-math="x" data-latex="y"><span data-math="block">a</span></p>'), /"x"|"y"|"block"/);
  });

  test("ghi chú chỉ có công thức không bị coi là rỗng; bộ đếm web và backend giống nhau", async () => {
    const content = '<p data-math="block">$$E=mc^2$$</p>';
    assert.equal((await api.post(`${V}/notes`).set(auth).send({ title: "Một công thức", content, subjectId })).status, 201);
    assert.equal(visibleText(mathHtml), htmlText(mathHtml));
    assert.match(visibleText(mathHtml), /\$x_1 < \\frac\{-b\}\{2a\}\$/);
  });

  test("AI nhận LaTeX và lời dặn cách viết; ghi chú không có công thức thì không thêm lời dặn", async () => {
    const note = (await api.post(`${V}/notes`).set(auth).send({ title: "Gửi AI", content: mathHtml, subjectId })).body.data;
    assert.equal((await api.post(`${V}/notes/${note.id}/summary`).set(auth)).status, 200);
    const sent = ollama.calls.at(-1)!;
    assert.match(sent.content, /\$x_1 < \\frac\{-b\}\{2a\}\$/);
    assert.match(sent.content, /a & b \\\\ c & d/);
    assert.match(sent.system, /LaTeX/);
    assert.equal(mathRule("Vé giá 5$ một người."), "");
    assert.equal(noteText("a $x$ b"), "a $x$ b");
  });
});

describe("Tách $...$ trong chữ", () => {
  const found = (text: string) => splitMath(text).filter((p) => typeof p !== "string").map((p) => p.latex);

  test("nhận $, $$, \\( \\) và \\[ \\]", () => {
    assert.deepEqual(splitMath("Cho $x^2$ và $$y$$."), ["Cho ", { latex: "x^2", display: false }, " và ", { latex: "y", display: true }, "."]);
    assert.deepEqual(found("\\(a+b\\) rồi \\[c\\]"), ["a+b", "c"]);
    assert.deepEqual(found("Góc $\\alpha + β$, $a × b$, $\\text{diện tích} = S$"), ["\\alpha + β", "a × b", "\\text{diện tích} = S"]);
  });

  test("không nhầm số tiền và câu văn có dấu $", () => {
    for (const text of ["Giá $5, còn $7", "$5-$7", "từ 5$-10$", "100$/tháng và 200$", "Biến $HOME và $PATH", "$tổng tiền là 5$", "\\$x$"]) {
      assert.deepEqual(found(text), [], text);
    }
  });

  test("stripMath ngược với mathSource", () => {
    for (const display of [true, false]) assert.equal(stripMath(mathSource("\\text{$a$}", display)), "\\text{$a$}");
  });
});

describe("LaTeX trong JSON của AI", () => {
  test("dấu \\ viết đúng thì giữ nguyên", () => {
    const value = { points: ["$\\frac{a}{b} \\neq \\theta$", "Dòng 1\nDòng 2\tcột"], n: 1, ok: true, none: null };
    assert.deepEqual(parseAiJson(JSON.stringify(value)), value);
  });

  test("quên nhân đôi dấu \\ thì khôi phục", () => {
    assert.deepEqual(parseAiJson(String.raw`{"a": "$\sum_{i} \frac{\theta}{\beta} \neq \rho \cdot \nu$ và \(\underline{x}\)"}`), {
      a: String.raw`$\sum_{i} \frac{\theta}{\beta} \neq \rho \cdot \nu$ và \(\underline{x}\)`,
    });
  });

  test("nhân đôi dấu \\ hai lần thì bỏ bớt, trừ ma trận", () => {
    assert.deepEqual(parseAiJson(String.raw`{"a": "$f'(x)=\\\\lim_{h \\\\to 0}\\\\left(\\frac{u}{v}\\right)$"}`), {
      a: String.raw`$f'(x)=\lim_{h \to 0}\left(\frac{u}{v}\right)$`,
    });
    const matrix = { a: String.raw`$$\begin{cases}x\\yz\end{cases}$$` };
    assert.deepEqual(parseAiJson(JSON.stringify(matrix)), matrix);
  });

  test("ngoài công thức thì xuống dòng và tab vẫn là xuống dòng và tab; JSON hỏng vẫn báo lỗi", () => {
    assert.deepEqual(parseAiJson(String.raw`{"a": "một\neq\tthai $x$"}`), { a: "một\neq\tthai $x$" });
    assert.throws(() => parseAiJson('{"a": '));
  });
});
