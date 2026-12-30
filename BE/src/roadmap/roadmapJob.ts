/**
 * Việc nền của lộ trình ôn (nhiều lượt gọi AI, mất vài phút với model local): lập lộ trình từ ghi chú và
 * tìm hiểu thêm trên mạng cho một chặng. Trả job ngay, frontend hỏi tiến độ tới khi xong, giống tạo quiz lớn.
 */
import { randomUUID } from "node:crypto";
import { AiError } from "../ai/index.js";
import { assertQueueRoom, assertTurnActive, cancelTurn, inAiTurn, withQueue } from "../ai/queue.js";
import { arrangeStages, extractTopics, type TopicDraft } from "../ai/roadmap.js";
import { config } from "../config.js";
import { Note } from "../models/Note.js";
import { Roadmap, type RoadmapDoc } from "../models/Roadmap.js";
import { ApiError } from "../utils/http.js";
import { splitChunks } from "../utils/subjectIndex.js";
import { groupMissed, inDocumentOrder, missedPassages, PASSAGE_CHARS } from "./coverage.js";
import { exploreStage } from "./explore.js";
import { buildPlan } from "./plan.js";

/** Giữ kết quả job 1 giờ rồi xóa khỏi bộ nhớ. */
const KEEP_MS = 60 * 60 * 1000;
/** Số ký tự mỗi phần gửi cho AI: đủ ngắn để model 3B không bỏ sót chủ đề. */
export const PART_CHARS = 6000;

export type RoadmapJob = {
  id: string;
  kind: "roadmap" | "explore";
  title: string;
  createdAt: string;
  status: "running" | "done" | "failed";
  message: string;
  /** 0–100. */
  progress: number;
  /** Có ngay với việc tìm hiểu thêm; với việc lập lộ trình thì có khi xong. */
  roadmapId: string | null;
  stageId: string | null;
  error: { code: string; message: string } | null;
};

const jobs = new Map<string, { ownerId: string; job: RoadmapJob }>();

export function getRoadmapJob(id: string, ownerId: string) {
  const entry = jobs.get(id);
  return entry?.ownerId === ownerId ? withQueue(entry.job) : null;
}

export const listRoadmapJobs = (ownerId: string) => [...jobs.values()].filter((e) => e.ownerId === ownerId).map((e) => withQueue(e.job));

/** Bỏ khỏi danh sách; đang chờ hoặc đang chạy thì hủy. */
export function removeRoadmapJob(id: string, ownerId: string) {
  if (!getRoadmapJob(id, ownerId)) return;
  jobs.delete(id);
  cancelTurn(id);
}

type Step = (progress: number, message: string) => void;

/** Tạo job rồi chạy `run` ở nền khi tới lượt trong hàng đợi AI; `run` trả về id lộ trình. */
function startJob(
  ownerId: string,
  info: Pick<RoadmapJob, "kind" | "title" | "message"> & Partial<Pick<RoadmapJob, "roadmapId" | "stageId">>,
  run: (step: Step) => Promise<{ roadmapId: string; message: string }>,
): RoadmapJob {
  assertQueueRoom(ownerId);
  const job: RoadmapJob = {
    id: randomUUID(), createdAt: new Date().toISOString(), status: "running", progress: 0, roadmapId: null, stageId: null, error: null, ...info,
  };
  jobs.set(job.id, { ownerId, job });
  void inAiTurn({ id: job.id, ownerId }, () => run((progress, message) => Object.assign(job, { progress, message })))
    .then((result) => Object.assign(job, { status: "done", progress: 100, ...result }))
    .catch((error: unknown) => {
      const known = error instanceof AiError || error instanceof ApiError;
      if (!known) console.error("Roadmap job failed:", error);
      job.error = known ? { code: error.code, message: error.message } : { code: "INTERNAL_ERROR", message: "Có lỗi khi lập lộ trình, hãy thử lại." };
      Object.assign(job, { status: "failed", message: job.error.message });
    })
    .finally(() => setTimeout(() => jobs.delete(job.id), KEEP_MS).unref());
  return withQueue(job);
}

/* ---------- Lập lộ trình ---------- */

export const splitParts = (text: string) => splitChunks(text, PART_CHARS);

/** Đọc kỹ khoảng 250 ký tự mỗi phút, cộng 5 phút tự nhớ lại; làm tròn 5 phút, trong khoảng 10–60 phút. */
export const studyMinutes = (chars: number) => Math.min(60, Math.max(10, Math.round((chars / 250 + 5) / 5) * 5));

export type RoadmapInput = {
  ownerId: string;
  title: string;
  notes: { id: string; title: string; text: string }[];
  exam: { examDate: string; weekdays: number[] } | null;
};

/** Thêm chủ đề mới vào danh sách, bỏ các ý đã có ở chủ đề trước (model nhỏ hay nhắc lại). Trả null nếu không còn ý nào mới. */
export function withoutRepeats(topic: TopicDraft, seen: Set<string>): TopicDraft | null {
  const points = topic.points.filter((p) => {
    const key = p.toLowerCase().replace(/[.\s]+/g, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return points.length ? { ...topic, points } : null;
}

/** Đọc một phần tài liệu, rồi cho AI đọc lại một lần các đoạn bị bỏ sót (đọc riêng từng cụm ngắn thì model nhỏ ít sót hơn). */
export async function readPart(noteTitle: string, text: string) {
  const topics = await extractTopics(noteTitle, text);
  for (const passage of groupMissed(missedPassages(text, topics))) {
    try {
      topics.push(...(await extractTopics(noteTitle, passage, Math.ceil(passage.length / PASSAGE_CHARS))));
    } catch (error) {
      // Đọc lại mà hỏng thì vẫn dùng được kết quả lần đầu.
      if (!(error instanceof AiError && error.code === "AI_INVALID_OUTPUT")) throw error;
    }
  }
  return inDocumentOrder(text, topics);
}

type Draft = TopicDraft & { note: string; minutes: number };

/** Các lộ trình đã lập từ đúng bộ ghi chú này (không kể thứ tự), mới nhất trước. */
export const roadmapsOf = (ownerId: string, noteIds: string[]) =>
  Roadmap.find({ owner: ownerId, notes: { $size: noteIds.length, $all: noteIds } }).sort({ createdAt: -1 });

const topicKey = (topic: { note: unknown; title: string }) => `${String(topic.note)} ${topic.title.trim().toLowerCase()}`;

export const startRoadmapJob = (input: RoadmapInput) =>
  startJob(input.ownerId, { kind: "roadmap", title: input.title, message: "AI đang đọc tài liệu..." }, async (step) => {
    const parts = input.notes.flatMap((note) => splitParts(note.text).map((text) => ({ note, text })));
    const topics = new Map<string, Draft>();
    const seen = new Set<string>();
    for (const [i, { note, text }] of parts.entries()) {
      step(Math.round((85 * i) / parts.length), `AI đang đọc tài liệu (phần ${i + 1}/${parts.length})...`);
      const found = (await readPart(note.title, text)).flatMap((t) => withoutRepeats(t, seen) ?? []);
      for (const topic of found) {
        const key = topic.title.toLowerCase();
        const minutes = studyMinutes(text.length / found.length);
        const same = topics.get(key);
        // Hai phần cùng nói về một chủ đề thì gộp lại.
        if (same) {
          same.points = [...same.points, ...topic.points].slice(0, 6);
          same.minutes = Math.min(60, same.minutes + minutes);
        } else topics.set(key, { ...topic, note: note.id, minutes });
      }
    }
    step(88, "AI đang xếp các chủ đề thành chặng...");
    const list = [...topics.values()];
    const stages = await arrangeStages(list.map((t) => t.title));

    // AI chạy lâu: ghi chú có thể đã bị xóa trong lúc chờ.
    const left = await Note.find({ _id: { $in: input.notes.map((n) => n.id) } }, { _id: 1 }).lean();
    if (!left.length) throw new ApiError(404, "NOTE_DELETED", "Ghi chú đã bị xóa trong lúc AI đang xử lý.");
    // Cùng bộ ghi chú thì lộ trình mới thay lộ trình cũ. Đọc lúc này để giữ cả chủ đề vừa được đánh dấu trong lúc AI chạy.
    const old = await roadmapsOf(input.ownerId, input.notes.map((n) => n.id));
    const learned = new Map(old.flatMap((r) => r.stages.flatMap((s) => s.topics.flatMap((t) => (t.doneAt ? [[topicKey(t), t.doneAt] as const] : [])))));
    const roadmap = new Roadmap({
      owner: input.ownerId,
      title: input.title,
      notes: left.map((n) => n._id),
      stages: stages.map((s) => ({ ...s, topics: s.topics.map((n) => ({ ...list[n], doneAt: learned.get(topicKey(list[n])) ?? null })) })),
      model: config.ollamaModel,
    });
    // Không chọn ngày thi mới thì giữ ngày thi cũ, nếu chưa qua.
    const exam = input.exam ?? old.find((r) => r.plan)?.plan;
    if (exam) applyPlan(roadmap, exam.examDate, [...exam.weekdays]);
    assertTurnActive();
    await roadmap.save();
    // Xóa sau khi lưu xong: AI lỗi giữa chừng thì lộ trình cũ vẫn còn.
    await Roadmap.deleteMany({ _id: { $in: old.map((r) => r._id) } });
    return { roadmapId: String(roadmap._id), message: `Đã lập xong ${stages.length} chặng, ${list.length} chủ đề.` };
  });

const idOf = (value: unknown) => (value ? String(value) : null);

/** Xếp (hoặc xếp lại) lịch ôn theo ngày thi vào lộ trình, chưa lưu. Trả false nếu không còn ngày học nào trước ngày thi. */
export function applyPlan(roadmap: RoadmapDoc, examDate: string, weekdays: number[]) {
  const stages = roadmap.stages.map((s) => ({
    id: String(s._id),
    topics: s.topics.map((t) => ({ id: String(t._id), minutes: t.minutes, doneAt: t.doneAt ?? null })),
  }));
  const previous = (roadmap.plan?.tasks ?? []).map((t) => ({
    date: t.date, kind: t.kind, topic: idOf(t.topic), stage: idOf(t.stage), minutes: t.minutes, doneAt: t.doneAt ?? null,
  }));
  const tasks = buildPlan(stages, examDate, weekdays, previous);
  if (!tasks.length) return false;
  roadmap.set("plan", { examDate, weekdays, tasks });
  return true;
}

/* ---------- Tìm hiểu thêm trên mạng ---------- */

export function startExploreJob(ownerId: string, roadmap: RoadmapDoc, stageId: string) {
  const running = listRoadmapJobs(ownerId).find((j) => j.stageId === stageId && j.status === "running");
  if (running) return running;
  const stage = roadmap.stages.id(stageId)!;
  const roadmapId = String(roadmap._id);
  return startJob(ownerId, { kind: "explore", title: stage.title, message: "Đang tìm trang liên quan...", roadmapId, stageId }, async (step) => {
    const web = await exploreStage(stage.toObject(), step);
    assertTurnActive();
    // Chỉ ghi đúng phần này, để không đè lên chủ đề người học vừa đánh dấu trong lúc chờ.
    const saved = await Roadmap.updateOne({ _id: roadmapId, "stages._id": stageId }, { $set: { "stages.$.web": web } });
    if (!saved.matchedCount) throw new ApiError(404, "ROADMAP_DELETED", "Lộ trình đã bị xóa trong lúc AI đang tìm hiểu thêm.");
    const message = web.sources.length ? `Đã tóm tắt ${web.sources.length} trang.` : "Không tìm thấy trang nào phù hợp.";
    return { roadmapId, message };
  });
}
