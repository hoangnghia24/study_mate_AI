/** Test lộ trình ôn: lập lộ trình từ ghi chú, tìm hiểu thêm trên mạng, lịch ôn theo ngày thi. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import supertest from "supertest";
import { ollama, setup } from "./helpers.js";

const V = "/api/v1";
const LONG = "Giao thức TCP là giao thức hướng kết nối của tầng giao vận, dùng bắt tay ba bước để thiết lập kết nối tin cậy. ";

const { app, teardown } = await setup();
const { arrangeStages, repairStages, stagesInOrder, validateTerms, validateTopics, validateWebPoints } = await import("../src/ai/roadmap.js");
const { config } = await import("../src/config.js");
const { Roadmap } = await import("../src/models/Roadmap.js");
const { addDays, buildPlan, isDate, splitEvenly, studyDays } = await import("../src/roadmap/plan.js");
const { groupMissed, inDocumentOrder, missedPassages } = await import("../src/roadmap/coverage.js");
const { pickExcerpt } = await import("../src/roadmap/explore.js");
const { studyMinutes, withoutRepeats } = await import("../src/roadmap/roadmapJob.js");
const { network } = await import("../src/sources/safeFetch.js");
const { searchWeb, titleMatches } = await import("../src/sources/webSearch.js");
const { resetAiRateLimit } = await import("../src/utils/rateLimit.js");
const { dayKey } = await import("../src/utils/schedule.js");
const api = supertest(app);

type Auth = { Authorization: string };
type Topic = { id: string; title: string; points: string[]; done: boolean; noteId: string | null };
type Task = { id: string; date: string; kind: string; title: string | null; topicId: string | null; stageId: string | null; done: boolean; minutes: number };
let ha: Auth, nam: Auth, subjectId: string;

async function register(name: string) {
  const res = await api.post(`${V}/auth/register`).send({ name, email: `${name}@test.vn`, password: randomUUID() });
  return { Authorization: `Bearer ${res.body.data.token}` };
}
before(async () => {
  ha = await register("ha");
  nam = await register("nam");
  subjectId = (await api.post(`${V}/subjects`).set(ha).send({ name: "Mạng", color: "#112233" })).body.data.id;
});
after(teardown);
beforeEach(() => {
  resetAiRateLimit();
  ollama.mode = "ok";
});

const newNote = async (title: string, content = LONG.repeat(3)) =>
  (await api.post(`${V}/notes`).set(ha).send({ title, content, subjectId })).body.data.id as string;
const get = async (id: string, auth = ha) => (await api.get(`${V}/roadmaps/${id}`).set(auth)).body.data;

async function finish(id: string) {
  for (let i = 0; i < 200; i++) {
    const job = (await api.get(`${V}/roadmaps/jobs/${id}`).set(ha)).body.data;
    if (job.status !== "running") return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Roadmap job timed out");
}
async function create(body: object) {
  const res = await api.post(`${V}/roadmaps`).set(ha).send(body);
  assert.equal(res.status, 202, JSON.stringify(res.body));
  const job = await finish(res.body.data.id);
  assert.equal(job.status, "done", JSON.stringify(job.error));
  return get(job.roadmapId);
}
const allTopics = (roadmap: { stages: { topics: Topic[] }[] }) => roadmap.stages.flatMap((s) => s.topics);

/* ---------- Kiểm tra kết quả AI ---------- */

describe("Kết quả AI cho lộ trình", () => {
  test("chủ đề: bỏ mục hỏng, chỉ giữ từ khóa đầu, bỏ phần trong ngoặc", () => {
    const topics = validateTopics({
      topics: [
        { title: "Cổng", points: ["Ý 1"], keyword: "Cổng (port), UDP, TCP", keywordEn: "" },
        { title: "", points: ["x"] },
        { title: "Không có ý", points: [] },
        { title: "Thiếu từ khóa", points: ["Ý 2", 5] },
      ],
    });
    assert.deepEqual(topics, [
      { title: "Cổng", points: ["Ý 1"], keyword: "Cổng", keywordEn: "" },
      { title: "Thiếu từ khóa", points: ["Ý 2"], keyword: "Thiếu từ khóa", keywordEn: "" },
    ]);
    for (const bad of [null, {}, { topics: [] }, { topics: [{ title: "x" }] }]) assert.equal(validateTopics(bad), null);
  });

  test("bỏ ý lặp lại, chủ đề không còn ý mới thì bỏ", () => {
    const seen = new Set<string>();
    const topic = (points: string[]) => ({ title: "T", points, keyword: "", keywordEn: "" });
    assert.deepEqual(withoutRepeats(topic(["UDP nhanh.", "TCP tin cậy."]), seen)?.points, ["UDP nhanh.", "TCP tin cậy."]);
    assert.deepEqual(withoutRepeats(topic(["udp nhanh", "Ý mới"]), seen)?.points, ["Ý mới"]);
    assert.equal(withoutRepeats(topic(["TCP tin cậy"]), seen), null);
  });

  test("tìm đoạn AI đọc sót, xếp chủ đề theo thứ tự trong tài liệu", () => {
    const udp = "UDP không kết nối, header tám byte, hợp với DNS, video trực tiếp và trò chơi trực tuyến. ".repeat(3).trim();
    const reliable = "Go-Back-N gửi lại từ gói bị mất, còn Selective Repeat chỉ gửi đúng gói đó và cần bộ đệm. ".repeat(3).trim();
    const text = `Chương 3\n${udp}\n${reliable}`;
    const topic = (title: string, point: string) => ({ title, points: [point], keyword: "", keywordEn: "" });
    const first = topic("Giao thức UDP", "UDP không kết nối, header tám byte, hợp với DNS và trò chơi trực tuyến.");
    const second = topic("Truyền tin cậy", "Go-Back-N gửi lại từ gói bị mất, Selective Repeat chỉ gửi đúng gói đó.");
    assert.deepEqual(missedPassages(text, [first]), [reliable]);
    assert.deepEqual(missedPassages(text, [first, second]), []);
    assert.deepEqual(inDocumentOrder(text, [second, first]), [first, second]);
    assert.deepEqual(groupMissed([]), []);
    assert.deepEqual(groupMissed(["a", "b"]), ["a", "b"]);
    assert.equal(groupMissed([..."abcdefghij"]).length, 4);
  });

  test("xếp chặng: bỏ số sai và số lặp, chủ đề bị sót nằm sau chủ đề đứng trước nó", () => {
    const raw = { stages: [{ title: "Một", goal: "g", topics: [1, 3, 3] }, { title: "Hai", topics: [4, 1, 9] }, { title: "Rỗng", topics: [1] }] };
    assert.deepEqual(repairStages(raw, 5), [
      { title: "Một", goal: "g", topics: [0, 1, 2] },
      { title: "Hai", goal: "", topics: [3, 4] },
    ]);
    assert.equal(repairStages({ stages: [{ title: "Một", topics: [1] }] }, 5), null);
    assert.equal(repairStages(null, 5), null);
  });

  test("AI xếp chặng hỏng thì giữ thứ tự tài liệu; AI không chạy thì báo lỗi", async () => {
    const titles = ["a", "b", "c", "d"];
    ollama.mode = "invalid";
    assert.deepEqual(await arrangeStages(titles), stagesInOrder(titles));
    ollama.mode = "down";
    await assert.rejects(arrangeStages(titles), { code: "AI_UNAVAILABLE" });
  });

  test("tóm tắt trang web: không liên quan thì rỗng, thiếu ý thì coi là hỏng", () => {
    assert.deepEqual(validateWebPoints({ relevant: false, points: ["x"] }), { points: [] });
    assert.equal(validateWebPoints({ relevant: true, points: [] }), null);
    assert.deepEqual(validateWebPoints({ relevant: true, points: [" a ", ""] }), { points: ["a"] });
  });

  test("thời gian học ước tính nằm trong 10–60 phút", () => {
    assert.deepEqual([100, 2500, 100_000].map(studyMinutes), [10, 15, 60]);
  });
});

/* ---------- Lập lộ trình ---------- */

describe("Lập lộ trình", () => {
  test("từ nhiều ghi chú: đủ chủ đề, mỗi chủ đề dẫn về đúng ghi chú", async () => {
    const [a, b] = [await newNote("Ghi chú A"), await newNote("Ghi chú B")];
    const roadmap = await create({ noteIds: [b, a], title: "Ôn mạng" });
    assert.equal(roadmap.title, "Ôn mạng");
    assert.deepEqual(roadmap.stages.map((s: { title: string }) => s.title), ["Nền tảng", "Nâng cao"]);
    const topics = allTopics(roadmap);
    assert.equal(topics.length, 4);
    assert.deepEqual(topics.map((t) => t.noteId), [b, b, a, a]);
    // Ý nhắc lại chỉ còn ở chủ đề đầu tiên.
    assert.deepEqual(topics.map((t) => t.points.length), [2, 1, 1, 1]);
    assert.equal(roadmap.plan, null);
    const list = (await api.get(`${V}/roadmaps`).set(ha)).body.data;
    assert.deepEqual([list[0].id, list[0].topics, list[0].done, list[0].examDate], [roadmap.id, 4, 0, null]);
  });

  test("đoạn AI đọc sót được đọc lại riêng, chủ đề mới nằm đúng chỗ trong tài liệu", async () => {
    const missed = "Go-Back-N gửi lại từ gói bị mất, còn Selective Repeat chỉ gửi đúng gói đó và cần bộ đệm. ".repeat(4).trim();
    const before = ollama.calls.length;
    const roadmap = await create({ noteIds: [await newNote("Đọc sót", `${LONG.repeat(3).trim()}\n\n${missed}`)] });
    const calls = ollama.calls.slice(before).filter((c) => c.content.startsWith("TÀI LIỆU"));
    assert.equal(calls.length, 2);
    assert.ok(calls[1].content.includes(missed) && !calls[1].content.includes(LONG.trim()));
    const topics = allTopics(roadmap);
    assert.equal(topics.length, 4);
    assert.ok(topics.findIndex((t) => t.points.some((p) => p.startsWith("Go-Back-N"))) > topics.findIndex((t) => t.points.some((p) => p.startsWith("Giao thức TCP"))));
  });

  test("lập lại từ cùng bộ ghi chú: thay lộ trình cũ dù tên khác, giữ ngày thi và chủ đề đã học", async () => {
    const [a, b] = [await newNote("Lặp A"), await newNote("Lặp B")];
    const examDate = addDays(dayKey(new Date()), 10);
    const first = await create({ noteIds: [a, b], title: "Tên cũ", examDate, weekdays: [1, 2, 3, 4, 5] });
    const other = await create({ noteIds: [a], title: "Chỉ A" });
    // Model giả đặt tên chủ đề theo số lượt gọi: đổi tên để lần sau trùng đúng một chủ đề đã học.
    const doc = (await Roadmap.findById(first.id))!;
    const topics = doc.stages.flatMap((s) => [...s.topics]);
    topics[0].title = `CHỦ ĐỀ ${ollama.calls.length + 1}A`;
    topics[0].doneAt = topics[1].doneAt = new Date();
    await doc.save();

    const second = await create({ noteIds: [a, b, a], title: "Tên mới" });
    assert.equal(second.title, "Tên mới");
    assert.deepEqual(allTopics(second).map((t) => t.done), [true, false, false, false]);
    assert.deepEqual([second.plan.examDate, second.plan.weekdays], [examDate, [1, 2, 3, 4, 5]]);
    assert.equal(await Roadmap.findById(first.id), null);
    const third = await create({ noteIds: [b, a] });
    assert.equal(third.title, "Tên mới");
    const list = (await api.get(`${V}/roadmaps`).set(ha)).body.data as { id: string; noteIds: string[] }[];
    assert.deepEqual(list.filter((r) => r.noteIds.includes(a)).map((r) => r.id), [third.id, other.id]);
  });

  test("lập lại mà AI lỗi thì lộ trình cũ còn nguyên; người khác lập từ cùng ghi chú không bị ảnh hưởng", async () => {
    const id = await newNote("Lập lại lỗi");
    const old = await create({ noteIds: [id] });
    const namId = (await api.get(`${V}/auth/me`).set(nam)).body.data.id;
    const his = await Roadmap.create({ owner: namId, title: "Của Nam", notes: [id], stages: [] });
    ollama.mode = "invalid";
    const res = await api.post(`${V}/roadmaps`).set(ha).send({ noteIds: [id] });
    assert.equal((await finish(res.body.data.id)).status, "failed");
    assert.equal((await get(old.id)).id, old.id);
    ollama.mode = "ok";
    await create({ noteIds: [id] });
    assert.equal(await Roadmap.findById(old.id), null);
    assert.ok(await Roadmap.findById(his._id));
  });

  test("đánh dấu chủ đề đã học và bỏ đánh dấu", async () => {
    const roadmap = await create({ noteIds: [await newNote("Đánh dấu")] });
    assert.equal(roadmap.title, "Đánh dấu");
    const url = `${V}/roadmaps/${roadmap.id}/topics/${allTopics(roadmap)[0].id}`;
    assert.equal((await api.patch(url).set(ha).send({ done: true })).body.data.done, 1);
    assert.equal((await api.patch(url).set(ha).send({ done: false })).body.data.done, 0);
    assert.equal((await api.patch(url).set(ha).send({ done: "x" })).status, 400);
    assert.equal((await api.patch(`${V}/roadmaps/${roadmap.id}/topics/sai`).set(ha).send({ done: true })).status, 404);
  });

  test("dữ liệu sai, ghi chú của người khác, ghi chú ngắn, tài liệu quá dài", async () => {
    const id = await newNote("Riêng của Hà");
    const post = (body: object, auth = ha) => api.post(`${V}/roadmaps`).set(auth).send(body);
    assert.equal((await post({ noteIds: [] })).status, 400);
    assert.equal((await post({ noteIds: [id] }, nam)).status, 404);
    assert.equal((await post({ noteIds: [await newNote("Ngắn", "abc")] })).status, 422);
    assert.ok((await post({ noteIds: [id], examDate: "2020-01-01" })).body.error.details.examDate);
    const max = config.roadmapMaxParts;
    config.roadmapMaxParts = 1;
    try {
      assert.ok((await post({ noteIds: [await newNote("Dài", LONG.repeat(80))] })).body.error.details.noteIds);
    } finally {
      config.roadmapMaxParts = max;
    }
    const sources = (await api.get(`${V}/roadmaps/sources`).set(ha)).body;
    assert.ok(sources.data.some((n: { noteId: string; parts: number }) => n.noteId === id && n.parts === 1));
    assert.ok(!sources.data.some((n: { title: string }) => n.title === "Ngắn"));
  });

  test("AI lỗi thì job báo lỗi, không lưu lộ trình dở", async () => {
    ollama.mode = "invalid";
    const before = await Roadmap.countDocuments();
    const res = await api.post(`${V}/roadmaps`).set(ha).send({ noteIds: [await newNote("AI lỗi")] });
    const job = await finish(res.body.data.id);
    assert.equal(job.error.code, "AI_INVALID_OUTPUT");
    assert.equal(await Roadmap.countDocuments(), before);
  });

  test("ghi chú bị xóa hẳn trong lúc AI chạy", async () => {
    const id = await newNote("Xóa giữa chừng");
    ollama.beforeReply = () => api.delete(`${V}/notes/${id}`).set(ha);
    const res = await api.post(`${V}/roadmaps`).set(ha).send({ noteIds: [id] });
    assert.equal((await finish(res.body.data.id)).error.code, "NOTE_DELETED");
  });

  test("người khác không xem, sửa, xóa được; việc nền chỉ hiện với chủ", async () => {
    const roadmap = await create({ noteIds: [await newNote("Quyền")], examDate: addDays(dayKey(new Date()), 10) });
    const url = `${V}/roadmaps/${roadmap.id}`;
    const requests = [
      api.get(url), api.delete(url), api.delete(`${url}/plan`), api.put(`${url}/plan`).send({ examDate: addDays(roadmap.today, 5) }),
      api.patch(`${url}/topics/${allTopics(roadmap)[0].id}`).send({ done: true }),
      api.patch(`${url}/plan/tasks/${roadmap.plan.tasks[0].id}`).send({ done: true }),
      api.post(`${url}/stages/${roadmap.stages[0].id}/explore`),
    ];
    for (const request of requests) assert.equal((await request.set(nam)).status, 404);
    assert.ok((await api.get(`${V}/jobs`).set(ha)).body.data.some((j: { roadmapId: string }) => j.roadmapId === roadmap.id));
    assert.deepEqual((await api.get(`${V}/jobs`).set(nam)).body.data, []);
    assert.equal((await api.delete(url).set(ha)).status, 204);
    assert.equal((await api.get(url).set(ha)).status, 404);
  });

  test("bị thu hồi chia sẻ thì vẫn giữ lộ trình nhưng không còn thấy tên ghi chú", async () => {
    const lan = await register("lan");
    const mine = (await api.post(`${V}/subjects`).set(lan).send({ name: "Lan", color: "#112233" })).body.data.id;
    const note = (await api.post(`${V}/notes`).set(lan).send({ title: "Ghi chú của Lan", content: LONG.repeat(3), subjectId: mine })).body.data.id;
    const haEmail = (await api.get(`${V}/auth/me`).set(ha)).body.data.email;
    const haId = (await api.get(`${V}/auth/me`).set(ha)).body.data.id;
    await api.post(`${V}/notes/${note}/share`).set(lan).send({ email: haEmail });
    const roadmap = await create({ noteIds: [note] });
    assert.equal(roadmap.notes[0].title, "Ghi chú của Lan");
    await api.delete(`${V}/notes/${note}/share/${haId}`).set(lan);
    const after = await get(roadmap.id);
    assert.deepEqual(after.notes, []);
    assert.ok(!JSON.stringify(after.stages).includes(note));
    assert.equal(allTopics(after).length, allTopics(roadmap).length);
  });

  test("ghi chú vào thùng rác thì lộ trình ẩn, khôi phục thì hiện lại, xóa hẳn mọi ghi chú thì xóa luôn", async () => {
    const [a, b] = [await newNote("Một"), await newNote("Hai")];
    const { id } = await create({ noteIds: [a, b] });
    await api.delete(`${V}/notes/${a}`).set(ha);
    assert.equal((await get(id)).notes.length, 1);
    await api.delete(`${V}/notes/${b}`).set(ha);
    assert.equal((await api.get(`${V}/roadmaps/${id}`).set(ha)).status, 404);
    await api.post(`${V}/notes/trash/${a}/restore`).set(ha);
    assert.equal((await get(id)).notes.length, 1);
    await api.delete(`${V}/notes/trash/${b}`).set(ha);
    assert.equal(allTopics(await get(id)).filter((t) => t.noteId === null).length, 2);
    await api.delete(`${V}/notes/${a}`).set(ha);
    await api.delete(`${V}/notes/trash/${a}`).set(ha);
    assert.equal(await Roadmap.findById(id), null);
  });
});

/* ---------- Tìm hiểu thêm trên mạng ---------- */

describe("Tìm hiểu thêm trên mạng", () => {
  const original = network.send;
  let requested: URL[] = [];
  /** Kết quả tìm kiếm giả: tên các bài Wikipedia trả về cho mọi từ khóa. */
  let titles: string[] = [];
  /** Đoạn mở đầu của từng bài; bài không có ở đây thì không nói gì tới TCP. */
  let intros: Record<string, string> = {};
  const page = (title: string) => `<html><head><title>${title}</title></head><body><article><h1>${title}</h1>${`<p>${title}. ${LONG}</p>`.repeat(5)}</article></body></html>`;

  beforeEach(() => {
    requested = [];
    titles = ["Kinh Thuật ngữ", "Giao thức mạng", "Bóng đá"];
    intros = { "Giao thức mạng": "TCP là một giao thức.", "Kinh Thuật ngữ": "http", "Bóng đá": "http" };
    network.send = async (url) => {
      requested.push(url);
      if (url.pathname === "/w/api.php") {
        const pages = titles.map((title, i) => ({ index: i + 1, title, extract: intros[title] ?? "", fullurl: `https://vi.wikipedia.org/wiki/${encodeURIComponent(title)}` }));
        return { status: 200, headers: {}, body: Buffer.from(JSON.stringify({ query: { pages: pages.reverse() } })) };
      }
      return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: Buffer.from(page(decodeURIComponent(url.pathname.split("/").at(-1)!))) };
    };
  });
  afterEach(() => {
    network.send = original;
    config.webSearchOff = false;
    config.searxngUrl = null;
    ollama.noEmbedding = false;
  });

  async function explore(note: string) {
    const roadmap = await create({ noteIds: [await newNote(note)] });
    const url = `${V}/roadmaps/${roadmap.id}/stages/${roadmap.stages[0].id}/explore`;
    const res = await api.post(url).set(ha);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return { job: await finish(res.body.data.id), web: (await get(roadmap.id)).stages[0].web, url };
  }

  test("chỉ đọc trang có nội dung đúng chủ đề (không phải trang trùng chữ trong tên), lưu ý kèm link gốc", async () => {
    const { job, web } = await explore("Tìm Wikipedia");
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.deepEqual(web.sources, [{ title: "Giao thức mạng", url: `https://vi.wikipedia.org/wiki/${encodeURIComponent("Giao thức mạng")}`, points: ["Ví dụ thực tế từ trang web."] }]);
    const searches = requested.filter((u) => u.pathname === "/w/api.php");
    assert.deepEqual([...new Set(searches.map((u) => u.hostname))], ["vi.wikipedia.org", "en.wikipedia.org"]);
    // Chỉ từ khóa, tên chặng và tên chủ đề đi ra ngoài, không có nội dung ghi chú.
    for (const u of searches) assert.match(u.searchParams.get("gsrsearch")!, /^(Nền tảng|(thuật ngữ|term) \d|(Chủ đề|protocol) \d+[AB])$/);
    assert.equal(requested.filter((u) => u.pathname !== "/w/api.php").length, 1);
  });

  test("máy chưa có model embedding thì chọn trang theo tên", async () => {
    ollama.noEmbedding = true;
    const { job, web } = await explore("Không embedding");
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.deepEqual(web.sources.map((s: { title: string }) => s.title), ["Kinh Thuật ngữ"]);
  });

  test("từ khóa AI đặt: thiếu mục nào thì để trống mục đó", () => {
    assert.deepEqual(validateTerms({ terms: [{ term: "Khóa chính (CSDL), khóa ngoại", termEn: "Primary key" }] }, 2), [{ term: "Khóa chính", termEn: "Primary key" }, { term: "", termEn: "" }]);
    for (const bad of [null, {}, { terms: [] }]) assert.equal(validateTerms(bad, 1), null);
  });

  test("trang lạc đề thì không lưu nguồn nào, vẫn ghi là đã tìm", async () => {
    titles = ["LẠC ĐỀ"];
    intros = { "LẠC ĐỀ": "TCP" };
    const { job, web } = await explore("Lạc đề");
    assert.equal(job.status, "done");
    assert.deepEqual(web.sources, []);
  });

  test("lộ trình bị xóa trong lúc tìm hiểu thêm thì job báo lỗi, không báo xong", async () => {
    const roadmap = await create({ noteIds: [await newNote("Xóa lúc tìm")] });
    ollama.beforeReply = () => api.delete(`${V}/roadmaps/${roadmap.id}`).set(ha);
    const res = await api.post(`${V}/roadmaps/${roadmap.id}/stages/${roadmap.stages[0].id}/explore`).set(ha);
    assert.equal((await finish(res.body.data.id)).error.code, "ROADMAP_DELETED");
  });

  test("mất mạng thì báo lỗi rõ ràng, giữ kết quả cũ; tắt tính năng thì trả 422", async () => {
    network.send = async () => Promise.reject(Object.assign(new Error("x"), { code: "ENOTFOUND" }));
    const { job, web, url } = await explore("Mất mạng");
    assert.equal(job.error.code, "WEB_SEARCH_FAILED");
    assert.equal(web, null);
    config.webSearchOff = true;
    assert.equal((await api.post(url).set(ha)).body.error.code, "WEB_SEARCH_OFF");
  });

  test("SearXNG: đọc kết quả JSON, bỏ link lạ; dịch vụ lỗi thì dùng Wikipedia", async () => {
    let status = 200;
    const server = http.createServer((req, res) => {
      res.statusCode = status;
      res.end(JSON.stringify({ results: [{ title: req.url, url: "https://a.vn/x" }, { title: "hỏng", url: "javascript:alert(1)" }, { title: "nội bộ", url: "http://localhost/" }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    config.searxngUrl = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    try {
      const results = await searchWeb("quang hợp", "vi");
      assert.deepEqual(results.map((r) => r.url), ["https://a.vn/x"]);
      assert.match(results[0].title, /^\/search\?q=quang\+h%E1%BB%A3p&language=vi&format=json$/);
      status = 403;
      assert.deepEqual((await searchWeb("giao thức", "vi")).map((r) => r.matches), [false, true, false]);
    } finally {
      server.close();
    }
  });

  test("Wikipedia báo gọi quá nhanh: chờ theo Retry-After rồi thử lại một lần", async () => {
    const send = network.send;
    let calls = 0;
    network.send = async (url, request) => (++calls === 1 ? { status: 429, headers: { "retry-after": "0" }, body: Buffer.from("") } : send(url, request));
    assert.equal((await searchWeb("giao thức", "vi")).length, 3);
    assert.equal(calls, 2);
    network.send = async () => ({ status: 429, headers: { "retry-after": "3600" }, body: Buffer.from("") });
    await assert.rejects(searchWeb("giao thức", "vi"), /429/);
  });

  test("tên trang khớp từ khóa, đoạn trích giữ mở đầu và đoạn liên quan", () => {
    assert.ok(titleMatches("Quang hợp", "quang hợp"));
    assert.ok(titleMatches("TCP congestion control", "Congestion control in TCP"));
    assert.ok(!titleMatches("MQTT", "Giao thức TCP"));
    const text = ["Mở đầu bài viết.", ...Array.from({ length: 20 }, (_, i) => `Đoạn ${i} nói chuyện khác. `.repeat(30)), "Checksum phát hiện lỗi. ".repeat(20)].join("\n");
    const excerpt = pickExcerpt(text, ["checksum"], 2000);
    assert.ok(excerpt.length <= 2000);
    assert.ok(excerpt.startsWith("Mở đầu") && excerpt.includes("Checksum phát hiện lỗi"));
  });
});

/* ---------- Lịch ôn theo ngày thi ---------- */

describe("Lịch ôn theo ngày thi", () => {
  const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
  const now = new Date("2026-12-01T03:00:00Z"); // thứ Ba, 10 giờ sáng giờ Việt Nam
  const stage = (id: string, minutes: number[], doneAt: Date | null = null) => ({ id, topics: minutes.map((m, i) => ({ id: `${id}${i}`, minutes: m, doneAt })) });

  test("chia nhóm liền nhau sao cho nhóm nặng nhất nhẹ nhất", () => {
    assert.deepEqual(splitEvenly([10, 60, 20], 3), [1, 1, 1]);
    assert.deepEqual(splitEvenly([10, 20, 30, 40], 2), [3, 1]);
    assert.deepEqual(splitEvenly([30, 30], 5), [1, 1]);
    assert.deepEqual(splitEvenly([], 3), []);
  });

  test("ngày hợp lệ và ngày học trong tuần", () => {
    assert.ok(isDate("2026-12-31") && !isDate("2026-02-30") && !isDate("31/12/2026") && !isDate(5));
    assert.deepEqual(studyDays("2026-12-01", "2026-12-08", [1, 5]), ["2026-12-04", "2026-12-07"]);
  });

  test("10 ngày: học giữ thứ tự, ôn lại sau vài ngày, 2 ngày cuối tổng ôn, không xếp vào ngày thi", () => {
    const tasks = buildPlan([stage("a", [20, 20]), stage("b", [20, 20])], "2026-12-11", EVERY_DAY, [], now);
    const study = tasks.filter((t) => t.kind === "study");
    assert.deepEqual(study.map((t) => t.topic), ["a0", "a1", "b0", "b1"]);
    assert.deepEqual(study.map((t) => t.date), ["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07"]);
    assert.deepEqual(tasks.filter((t) => t.kind === "review").map((t) => [t.stage, t.date]), [["a", "2026-12-05"]]);
    assert.deepEqual([...new Set(tasks.filter((t) => ["exam", "mistakes", "cards"].includes(t.kind)).map((t) => t.date))], ["2026-12-09", "2026-12-10"]);
    assert.ok(tasks.every((t) => t.date < "2026-12-11"));
  });

  test("mai thi: học hết trong hôm nay và ôn câu sai", () => {
    const tasks = buildPlan([stage("a", [20, 30])], "2026-12-02", EVERY_DAY, [], now);
    assert.deepEqual(tasks.map((t) => [t.kind, t.date]), [["study", "2026-12-01"], ["study", "2026-12-01"], ["mistakes", "2026-12-01"]]);
  });

  test("xếp lại: việc trễ dồn về từ hôm nay, việc đã xong giữ nguyên", () => {
    const stages = [stage("a", [20], now), stage("b", [20, 20])];
    const old = buildPlan([stage("a", [20]), stage("b", [20, 20])], "2026-12-20", EVERY_DAY, [], now);
    const review = old.find((t) => t.kind === "review" && t.stage === "a")!;
    review.doneAt = now;
    const later = new Date("2026-12-10T03:00:00Z");
    const tasks = buildPlan(stages, "2026-12-20", EVERY_DAY, old, later);
    assert.deepEqual(tasks.filter((t) => t.date < "2026-12-10").map((t) => [t.kind, t.stage]), [["study", "a"], ["review", "a"]]);
    assert.deepEqual(tasks.filter((t) => t.kind === "study" && t.stage === "b").map((t) => t.topic), ["b0", "b1"]);
    // Chặng a còn đúng một lần ôn lại nữa.
    assert.equal(tasks.filter((t) => t.kind === "review" && t.stage === "a").length, 2);
  });

  test("API: tạo kèm ngày thi, đánh dấu việc, việc hôm nay, đổi ngày thi, bỏ lịch", async () => {
    const today = dayKey(new Date());
    const roadmap = await create({ noteIds: [await newNote("Thi cuối kỳ")], examDate: addDays(today, 10) });
    const url = `${V}/roadmaps/${roadmap.id}`;
    assert.equal(roadmap.daysLeft, 10);
    const study = roadmap.plan.tasks.find((t: Task) => t.kind === "study");
    assert.equal(study.date, today);

    // Đánh dấu việc học thì chủ đề cũng được đánh dấu.
    const marked = (await api.patch(`${url}/plan/tasks/${study.id}`).set(ha).send({ done: true })).body.data;
    assert.ok(allTopics(marked).find((t) => t.id === study.topicId)!.done);
    const mistakes = roadmap.plan.tasks.find((t: Task) => t.kind === "mistakes");
    const ticked = (await api.patch(`${url}/plan/tasks/${mistakes.id}`).set(ha).send({ done: true })).body.data;
    assert.ok(ticked.plan.tasks.find((t: Task) => t.id === mistakes.id).done);

    const mine = (await api.get(`${V}/roadmaps/today`).set(ha)).body.data.find((r: { id: string }) => r.id === roadmap.id);
    assert.ok(mine.tasks.some((t: Task) => t.id === study.id && t.done));
    assert.equal(mine.late, 0);
    assert.deepEqual((await api.get(`${V}/roadmaps/today`).set(nam)).body.data, []);

    const put = (body: object) => api.put(`${url}/plan`).set(ha).send(body);
    const moved = (await put({ examDate: addDays(today, 20), weekdays: [1, 1, 3] })).body.data.plan;
    assert.deepEqual(moved.weekdays, [1, 3]);
    assert.ok(moved.tasks.some((t: Task) => t.kind === "study" && t.topicId === study.topicId && t.done));
    assert.ok((await put({ examDate: today })).body.error.details.examDate);
    assert.ok((await put({ examDate: addDays(today, 400) })).body.error.details.examDate);
    assert.ok((await put({ examDate: addDays(today, 20), weekdays: [] })).body.error.details.weekdays);
    const tomorrow = addDays(today, 1);
    assert.ok((await put({ examDate: tomorrow, weekdays: [new Date(tomorrow).getUTCDay()] })).body.error.details.weekdays);
    assert.equal((await api.delete(`${url}/plan`).set(ha)).body.data.plan, null);
  });
});
