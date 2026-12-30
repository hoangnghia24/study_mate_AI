/** Test hàng đợi AI chung: mỗi lúc một việc, đúng thứ tự, hủy được, không bị kẹt. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import supertest from "supertest";
import { FACT_LINES, ollama, setup } from "./helpers.js";

const V = "/api/v1";
const { app, teardown } = await setup();
const { callOllama } = await import("../src/ai/index.js");
const { assertQueueRoom, assertTurnActive, cancelTurn, inAiTurn, MAX_TURNS_PER_USER, turnsAhead } = await import("../src/ai/queue.js");
const { gradeAnswers } = await import("../src/quiz/grade.js");
const { Quiz } = await import("../src/models/Quiz.js");
const { resetAiRateLimit } = await import("../src/utils/rateLimit.js");
const api = supertest(app);

after(teardown);

/** Một việc chỉ xong khi test gọi `release`. */
function gate() {
  let release!: () => void;
  const opened = new Promise<void>((resolve) => (release = resolve));
  return { opened, release };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const never = () => new Promise<void>(() => {});

describe("inAiTurn", () => {
  test("mỗi lúc một việc, đúng thứ tự gửi, việc lỗi không chặn việc sau", async () => {
    const log: string[] = [];
    let active = 0;
    const work = (name: string, fail = false) => inAiTurn({ id: name, ownerId: "u" }, async () => {
      assert.equal(++active, 1);
      log.push(name);
      await tick();
      active--;
      if (fail) throw new Error("hỏng");
      return name;
    });
    const all = [work("a"), work("b", true), work("c")];
    assert.deepEqual(["a", "b", "c", "không có"].map(turnsAhead), [0, 1, 2, 0]);
    const results = await Promise.allSettled(all);
    assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
    assert.deepEqual(log, ["a", "b", "c"]);
  });

  test("việc xen lên đầu hàng chờ nhưng không ngắt việc đang chạy", async () => {
    const log: string[] = [];
    const running = gate();
    const all = [
      inAiTurn({ ownerId: "u" }, async () => { await running.opened; log.push("đang chạy"); }),
      inAiTurn({ ownerId: "u" }, async () => void log.push("chờ")),
      inAiTurn({ ownerId: "u", first: true }, async () => void log.push("chấm 1")),
      inAiTurn({ ownerId: "u", first: true }, async () => void log.push("chấm 2")),
    ];
    running.release();
    await Promise.all(all);
    assert.deepEqual(log, ["đang chạy", "chấm 1", "chấm 2", "chờ"]);
  });

  test("hủy việc đang chạy bị đứng: việc sau chạy ngay, phần chạy sót không lưu và không gọi AI được nữa", async () => {
    const stuck = gate();
    let leftover: Promise<unknown> | undefined;
    const first = inAiTurn({ id: "x", ownerId: "u" }, () => (leftover = (async () => {
      await stuck.opened;
      assert.throws(assertTurnActive, { code: "AI_CANCELLED" });
      ollama.calls.length = 0;
      await assert.rejects(callOllama("", "", {}), { code: "AI_CANCELLED" });
      assert.equal(ollama.calls.length, 0);
    })()));
    const waiting = inAiTurn({ id: "y", ownerId: "u" }, never);
    const last = inAiTurn({ ownerId: "u" }, async () => "chạy");
    cancelTurn("y");
    cancelTurn("x");
    await assert.rejects(first, { code: "AI_CANCELLED" });
    await assert.rejects(waiting, { code: "AI_CANCELLED" });
    assert.equal(await last, "chạy");
    stuck.release();
    await leftover;
  });

  test("việc đứng yên quá 10 phút bị dừng để nhường lượt", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const stuck = inAiTurn({ ownerId: "u" }, never);
      const next = inAiTurn({ ownerId: "u" }, async () => "tới lượt");
      const failed = assert.rejects(stuck, { code: "AI_STALLED" });
      mock.timers.tick(10 * 60_000);
      await failed;
      assert.equal(await next, "tới lượt");
    } finally {
      mock.timers.reset();
    }
  });

  test("mỗi người có tối đa 20 việc, người khác vẫn thêm được", async () => {
    const running = gate();
    const all = Array.from({ length: MAX_TURNS_PER_USER }, () => inAiTurn({ ownerId: "đông" }, () => running.opened));
    assert.throws(() => assertQueueRoom("đông"), { code: "AI_QUEUE_FULL", status: 429 });
    assertQueueRoom("khác");
    running.release();
    await Promise.all(all);
    assertQueueRoom("đông");
  });

  test("chấm bài: chờ quá 90 giây thì trả bài chưa chấm", async () => {
    const question = { type: "short", question: "Vì sao?", options: [], acceptedAnswers: ["Vì cần thiết lập kết nối trước."] };
    const items = [{ question, answer: { text: "để thiết lập đường truyền" } }];
    const running = gate();
    mock.timers.enable({ apis: ["setTimeout"] });
    let busy: Promise<void>;
    try {
      busy = inAiTurn({ ownerId: "u" }, () => running.opened);
      const graded = gradeAnswers(items);
      mock.timers.tick(90_000);
      assert.equal((await graded)[0].gradedBy, "none");
    } finally {
      mock.timers.reset();
    }
    running.release();
    await busy;
    assert.equal((await gradeAnswers(items))[0].gradedBy, "ai");
  });
});

describe("Hàng đợi qua API", () => {
  type Auth = { Authorization: string };
  let ha: Auth, nam: Auth, noteId: string;
  const register = async (name: string): Promise<Auth> => {
    const res = await api.post(`${V}/auth/register`).send({ name, email: `${name}@queue.vn`, password: randomUUID() });
    return { Authorization: `Bearer ${res.body.data.token}` };
  };
  before(async () => {
    [ha, nam] = [await register("ha"), await register("nam")];
    const subjectId = (await api.post(`${V}/subjects`).set(ha).send({ name: "Mạng", color: "#112233" })).body.data.id;
    noteId = (await api.post(`${V}/notes`).set(ha).send({ title: "TCP", content: FACT_LINES.join("\n"), subjectId })).body.data.id;
  });
  beforeEach(resetAiRateLimit);

  const post = (path: string, body: object = {}) => api.post(`${V}/notes/${noteId}/${path}`).set(ha).send(body);
  const jobs = async (auth = ha) => (await api.get(`${V}/jobs`).set(auth)).body.data as { id: string; kind: string; status: string; ahead: number; message: string; quizId: string | null }[];
  async function result(id: string) {
    for (let i = 0; i < 200; i++) {
      const res = await api.get(`${V}/jobs/tasks/${id}`).set(ha);
      if (res.status !== 202) return res;
      await tick();
    }
    throw new Error("Task timed out");
  }

  test("gửi nhiều việc cùng lúc: chờ lần lượt, thấy vị trí, lấy được kết quả", async () => {
    const hold = gate();
    ollama.beforeReply = () => hold.opened;
    ollama.calls.length = 0;
    const quizzes = [];
    for (let i = 0; i < 5; i++) {
      const res = await post("quizzes", { count: 11 });
      assert.equal(res.status, 202); // trước đây việc thứ tư bị từ chối
      quizzes.push(res.body.data);
    }
    assert.deepEqual(quizzes.map((q) => q.ahead), [0, 1, 2, 3, 4]);

    const summary = await post("summary");
    assert.equal(summary.status, 202);
    const { aiTask } = summary.body.data;
    assert.equal(aiTask.ahead, 5);
    assert.match(aiTask.message, /còn 5 việc AI phía trước/);
    // Bấm lại lần nữa thì không thêm việc trùng.
    assert.equal((await post("summary")).body.data.aiTask.id, aiTask.id);
    const cards = (await post("flashcards", { count: 5 })).body.data.aiTask;
    assert.equal(cards.ahead, 6);

    const list = await jobs();
    assert.equal(list.length, 7);
    assert.equal(list.find((j) => j.id === aiTask.id)?.kind, "summary");
    assert.equal((await jobs(nam)).length, 0);
    assert.equal((await api.get(`${V}/jobs/tasks/${aiTask.id}`).set(nam)).status, 404);
    assert.equal(ollama.calls.length, 1, "chỉ việc đầu được gửi tới Ollama");

    hold.release();
    const done = await result(aiTask.id);
    assert.equal(done.status, 200);
    assert.equal(done.body.data.points.length, 3);
    const deck = await result(cards.id);
    assert.equal(deck.status, 201);
    assert.equal(deck.body.data.cards.length, 5);
    assert.ok((await jobs()).every((j) => j.status === "done" && j.ahead === 0));
  });

  test("hủy việc đang chạy và việc đang chờ: không lưu, việc sau tới lượt ngay", async () => {
    const saved = await Quiz.countDocuments();
    ollama.beforeReply = never; // Ollama bị treo
    const stuck = (await post("quizzes", { count: 11 })).body.data;
    const dropped = (await post("quizzes", { count: 12 })).body.data;
    const question = (await post("questions", { question: "TCP là gì?" })).body.data.aiTask;
    await tick();
    // Người khác không hủy được.
    await api.delete(`${V}/jobs/${stuck.id}`).set(nam);
    assert.equal((await jobs()).find((j) => j.id === stuck.id)?.status, "running");
    for (const id of [dropped.id, stuck.id]) assert.equal((await api.delete(`${V}/jobs/${id}`).set(ha)).status, 204);
    assert.equal((await result(question.id)).status, 201);
    assert.equal((await api.get(`${V}/notes/quiz-jobs/${stuck.id}`).set(ha)).status, 404);
    assert.equal(await Quiz.countDocuments(), saved);
  });

  test("việc đang chờ mà AI lỗi: báo đúng lỗi, hàng đợi vẫn chạy tiếp", async () => {
    const hold = gate();
    ollama.beforeReply = () => hold.opened;
    await post("quizzes", { count: 11 });
    const summary = (await post("summary")).body.data.aiTask;
    await tick();
    ollama.mode = "down";
    hold.release();
    const failed = await result(summary.id);
    assert.equal(failed.status, 503);
    assert.equal(failed.body.error.code, "AI_UNAVAILABLE");
    ollama.mode = "ok";
    assert.equal((await post("summary")).status, 200);
  });
});
