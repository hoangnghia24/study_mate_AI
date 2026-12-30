import { Router } from "express";
import { isValidObjectId, type Types } from "mongoose";
import { config } from "../config.js";
import { Note } from "../models/Note.js";
import { Roadmap, type RoadmapDoc } from "../models/Roadmap.js";
import { daysBetween, isDate, PLAN_MAX_DAYS, studyDays } from "../roadmap/plan.js";
import { applyPlan, getRoadmapJob, roadmapsOf, splitParts, startExploreJob, startRoadmapJob } from "../roadmap/roadmapJob.js";
import { searchProvider } from "../sources/webSearch.js";
import { ApiError, assertObjectId, jobNotFound, notFound, validationError } from "../utils/http.js";
import { noteText } from "../utils/noteContent.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { dayKey } from "../utils/schedule.js";

/** Lộ trình ôn AI lập từ ghi chú, phần tìm hiểu thêm trên mạng và lịch ôn theo ngày thi. Mỗi người chỉ thấy lộ trình của mình. */
export const roadmapsRouter = Router();

const MAX_NOTES = 20;
/** Ghi chú ngắn hơn mức này thì không đủ nội dung cho AI (giống tóm tắt và quiz). */
const MIN_NOTE_CHARS = 50;

/** Ghi chú của tôi và ghi chú được chia sẻ với tôi. */
const readable = (me: Types.ObjectId) => ({ $or: [{ owner: me }, { sharedWith: me }] });

type NoteInfo = { _id: Types.ObjectId; title: string };
type TaskDoc = NonNullable<RoadmapDoc["plan"]>["tasks"][number];

/** Các việc trong lịch kèm tên và trạng thái. Việc "study" xong khi chủ đề của nó được đánh dấu đã học. */
function taskJson(roadmap: RoadmapDoc, task: TaskDoc) {
  const stage = task.stage ? roadmap.stages.id(task.stage) : null;
  const topic = task.topic ? stage?.topics.id(task.topic) : null;
  return {
    id: String(task._id),
    date: task.date,
    kind: task.kind,
    minutes: task.minutes,
    title: topic?.title ?? stage?.title ?? null,
    topicId: topic ? String(topic._id) : null,
    stageId: stage ? String(stage._id) : null,
    done: Boolean(task.kind === "study" ? topic?.doneAt : task.doneAt),
  };
}

function summaryJson(roadmap: RoadmapDoc) {
  const topics = roadmap.stages.flatMap((s) => [...s.topics]);
  return {
    id: String(roadmap._id),
    title: roadmap.title,
    createdAt: roadmap.createdAt,
    stages: roadmap.stages.length,
    topics: topics.length,
    done: topics.filter((t) => t.doneAt).length,
    examDate: roadmap.plan?.examDate ?? null,
    daysLeft: roadmap.plan ? daysBetween(dayKey(new Date()), roadmap.plan.examDate) : null,
  };
}

async function roadmapJson(roadmap: RoadmapDoc) {
  // Ghi chú đã bị thu hồi chia sẻ thì không cho thấy tên nữa; phần lộ trình đã lập vẫn giữ.
  const notes = await Note.find({ _id: { $in: roadmap.notes }, ...readable(roadmap.owner) }, { title: 1 }).lean<NoteInfo[]>();
  const titles = new Map(notes.map((n) => [String(n._id), n.title]));
  return {
    ...summaryJson(roadmap),
    today: dayKey(new Date()),
    /** Dịch vụ tìm kiếm đang dùng; null = máy chủ tắt tính năng này. */
    searchProvider: searchProvider(),
    notes: notes.map((n) => ({ id: String(n._id), title: n.title })),
    stages: roadmap.stages.map((s) => ({
      id: String(s._id),
      title: s.title,
      goal: s.goal,
      topics: s.topics.map((t) => ({
        id: String(t._id),
        title: t.title,
        points: t.points,
        minutes: t.minutes,
        done: Boolean(t.doneAt),
        // null nếu ghi chú gốc đã bị xóa hoặc không còn được chia sẻ.
        noteId: titles.has(String(t.note)) ? String(t.note) : null,
        noteTitle: titles.get(String(t.note)) ?? null,
      })),
      web: s.web && {
        searchedAt: s.web.searchedAt,
        sources: s.web.sources.map((w) => ({ title: w.title, url: w.url, points: w.points })),
      },
    })),
    plan: roadmap.plan && {
      examDate: roadmap.plan.examDate,
      weekdays: roadmap.plan.weekdays,
      tasks: roadmap.plan.tasks.map((t) => taskJson(roadmap, t)),
    },
  };
}

/** Lộ trình của tôi. Mọi ghi chú gốc đang ở thùng rác thì lộ trình tạm ẩn, giống quiz. */
async function visibleRoadmaps(owner: Types.ObjectId) {
  const roadmaps = await Roadmap.find({ owner }).sort({ createdAt: -1 });
  const alive = new Set((await Note.find({ _id: { $in: roadmaps.flatMap((r) => r.notes) } }, { _id: 1 }).lean()).map((n) => String(n._id)));
  return roadmaps.filter((r) => r.notes.some((id) => alive.has(String(id))));
}

async function findRoadmap(id: string, owner: Types.ObjectId) {
  assertObjectId(id, "roadmap");
  const roadmap = await Roadmap.findOne({ _id: id, owner });
  if (!roadmap || !(await Note.exists({ _id: { $in: roadmap.notes } }))) throw notFound("roadmap");
  return roadmap;
}

/** Đọc {examDate, weekdays}: phải còn ít nhất một ngày học trước ngày thi. Không gửi weekdays thì học mọi ngày. */
function readExam(body: Record<string, unknown>, errors: Record<string, string>) {
  const { examDate } = body;
  const weekdays = body.weekdays ?? [0, 1, 2, 3, 4, 5, 6];
  const today = dayKey(new Date());
  if (!Array.isArray(weekdays) || !weekdays.length || !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    errors.weekdays = "Hãy chọn ít nhất một ngày học trong tuần.";
  } else if (!isDate(examDate) || examDate <= today) errors.examDate = "Ngày thi phải sau hôm nay.";
  else if (daysBetween(today, examDate) > PLAN_MAX_DAYS) errors.examDate = "Ngày thi phải trong vòng một năm tới.";
  else if (!studyDays(today, examDate, weekdays).length) errors.weekdays = "Không có ngày học nào trước ngày thi. Hãy chọn thêm ngày trong tuần.";
  else return { examDate, weekdays: [...new Set(weekdays as number[])].sort() };
  return null;
}

/* ---------- Danh sách, tạo lộ trình ---------- */

roadmapsRouter.get("/", async (req, res) => {
  // noteIds để giao diện báo trước khi lập lại từ cùng bộ ghi chú.
  res.json({ data: (await visibleRoadmaps(req.user!._id)).map((r) => ({ ...summaryJson(r), noteIds: r.notes.map(String) })) });
});

/** Ghi chú chọn được khi lập lộ trình, kèm số phần AI phải đọc. */
roadmapsRouter.get("/sources", async (req, res) => {
  const me = req.user!._id;
  const notes = await Note.find(readable(me), { title: 1, subject: 1, owner: 1, content: 1 }).sort({ updatedAt: -1 }).lean();
  const data = notes.flatMap((n) => {
    const text = noteText(n.content);
    if (text.trim().length < MIN_NOTE_CHARS) return [];
    return { noteId: String(n._id), title: n.title, subjectId: String(n.owner) === String(me) ? String(n.subject) : null, parts: splitParts(text).length };
  });
  res.json({ data, meta: { maxNotes: MAX_NOTES, maxParts: config.roadmapMaxParts } });
});

/** Việc cần làm hôm nay và việc bị trễ của mọi lộ trình chưa tới ngày thi (trang Tổng quan). */
roadmapsRouter.get("/today", async (req, res) => {
  const today = dayKey(new Date());
  const data = (await visibleRoadmaps(req.user!._id))
    .filter((r) => r.plan && r.plan.examDate >= today)
    .map((r) => {
      const tasks = r.plan!.tasks.map((t) => taskJson(r, t));
      return {
        ...summaryJson(r),
        tasks: tasks.filter((t) => t.date === today),
        late: tasks.filter((t) => t.date < today && !t.done).length,
      };
    })
    .sort((a, b) => a.examDate!.localeCompare(b.examDate!));
  res.json({ data });
});

/**
 * Lập lộ trình: {noteIds, title?, examDate?, weekdays?}. Chạy nền, trả 202 kèm job.
 * Đã có lộ trình từ đúng bộ ghi chú đó thì bản mới thay bản cũ; bỏ trống tên, ngày thi thì giữ như cũ.
 */
roadmapsRouter.post("/", aiRateLimit, async (req, res) => {
  const me = req.user!._id;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const ids = Array.isArray(body.noteIds)
    ? [...new Set(body.noteIds.filter((id): id is string => typeof id === "string" && isValidObjectId(id)))]
    : [];
  if (!ids.length || ids.length > MAX_NOTES) errors.noteIds = `Hãy chọn từ 1 đến ${MAX_NOTES} ghi chú.`;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length > 150) errors.title = "Tên lộ trình tối đa 150 ký tự.";
  const exam = body.examDate ? readExam(body, errors) : null;
  if (Object.keys(errors).length) throw validationError(errors);

  const found = await Note.find({ _id: { $in: ids }, ...readable(me) }, { title: 1, content: 1 }).lean();
  if (found.length < ids.length) throw notFound("note");
  // Giữ thứ tự người dùng chọn.
  const notes = ids
    .map((id) => found.find((n) => String(n._id) === id)!)
    .map((n) => ({ id: String(n._id), title: n.title, text: noteText(n.content).trim() }))
    .filter((n) => n.text.length >= MIN_NOTE_CHARS);
  if (!notes.length) throw new ApiError(422, "NOTE_CONTENT_TOO_SHORT", "Nội dung ghi chú cần ít nhất 50 ký tự để dùng AI.");
  if (notes.reduce((sum, n) => sum + splitParts(n.text).length, 0) > config.roadmapMaxParts) {
    throw validationError({ noteIds: "Các ghi chú đã chọn quá dài để lập trong một lần. Hãy bỏ bớt ghi chú và lập thành nhiều lộ trình." });
  }
  const old = await roadmapsOf(String(me), notes.map((n) => n.id));
  const job = startRoadmapJob({ ownerId: String(me), title: title || old[0]?.title || notes[0].title, notes, exam });
  res.status(202).json({ data: job });
});

/** Tiến độ của cả hai loại việc nền: lập lộ trình và tìm hiểu thêm. */
roadmapsRouter.get("/jobs/:jobId", (req, res) => {
  const job = getRoadmapJob(String(req.params.jobId), String(req.user!._id));
  if (!job) throw jobNotFound();
  res.json({ data: job });
});

/* ---------- Một lộ trình ---------- */

roadmapsRouter.get("/:id", async (req, res) => {
  res.json({ data: await roadmapJson(await findRoadmap(String(req.params.id), req.user!._id)) });
});

roadmapsRouter.delete("/:id", async (req, res) => {
  await (await findRoadmap(String(req.params.id), req.user!._id)).deleteOne();
  res.status(204).end();
});

function readDone(body: unknown) {
  const done = (body as { done?: unknown } | undefined)?.done;
  if (typeof done !== "boolean") throw validationError({ done: "done phải là true hoặc false." });
  return done;
}

/** Đánh dấu một chủ đề đã học hoặc chưa: {done}. */
roadmapsRouter.patch("/:id/topics/:topicId", async (req, res) => {
  const roadmap = await findRoadmap(String(req.params.id), req.user!._id);
  const done = readDone(req.body);
  const topic = roadmap.stages.flatMap((s) => [...s.topics]).find((t) => String(t._id) === req.params.topicId);
  if (!topic) throw notFound("topic");
  if (Boolean(topic.doneAt) !== done) topic.doneAt = done ? new Date() : null;
  await roadmap.save();
  res.json({ data: await roadmapJson(roadmap) });
});

/** Tìm trang web giúp hiểu sâu hơn một chặng. Chạy nền, trả 202 kèm job; kết quả lưu trong chặng để lần sau xem lại ngay. */
roadmapsRouter.post("/:id/stages/:stageId/explore", aiRateLimit, async (req, res) => {
  const me = req.user!._id;
  const roadmap = await findRoadmap(String(req.params.id), me);
  if (!isValidObjectId(req.params.stageId) || !roadmap.stages.id(String(req.params.stageId))) throw notFound("stage");
  if (!searchProvider()) throw new ApiError(422, "WEB_SEARCH_OFF", "Máy chủ đang tắt tính năng tìm trên mạng.");
  res.status(202).json({ data: startExploreJob(String(me), roadmap, String(req.params.stageId)) });
});

/* ---------- Lịch ôn theo ngày thi ---------- */

/** Đặt ngày thi hoặc xếp lại lịch từ hôm nay: {examDate, weekdays?}. Việc đã xong được giữ. */
roadmapsRouter.put("/:id/plan", async (req, res) => {
  const roadmap = await findRoadmap(String(req.params.id), req.user!._id);
  const errors: Record<string, string> = {};
  const exam = readExam((req.body ?? {}) as Record<string, unknown>, errors);
  if (!exam) throw validationError(errors);
  applyPlan(roadmap, exam.examDate, exam.weekdays);
  await roadmap.save();
  res.json({ data: await roadmapJson(roadmap) });
});

roadmapsRouter.delete("/:id/plan", async (req, res) => {
  const roadmap = await findRoadmap(String(req.params.id), req.user!._id);
  roadmap.set("plan", null);
  await roadmap.save();
  res.json({ data: await roadmapJson(roadmap) });
});

/** Đánh dấu một việc trong lịch: {done}. Việc "study" thì đánh dấu luôn chủ đề tương ứng. */
roadmapsRouter.patch("/:id/plan/tasks/:taskId", async (req, res) => {
  const roadmap = await findRoadmap(String(req.params.id), req.user!._id);
  const done = readDone(req.body);
  const task = roadmap.plan?.tasks.find((t) => String(t._id) === req.params.taskId);
  if (!task) throw notFound("task");
  const target = task.kind === "study" ? roadmap.stages.id(task.stage!)?.topics.id(task.topic!) : task;
  if (target && Boolean(target.doneAt) !== done) target.doneAt = done ? new Date() : null;
  await roadmap.save();
  res.json({ data: await roadmapJson(roadmap) });
});
