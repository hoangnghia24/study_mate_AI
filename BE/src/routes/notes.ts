import { Router } from "express";
import { isValidObjectId, type Types } from "mongoose";
import multer from "multer";
import { open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { replyWithAi } from "../ai/aiTask.js";
import { assertTurnActive } from "../ai/queue.js";
import { generateQuiz, QUESTION_TYPES, type QuestionType, QUIZ_BATCH, QUIZ_MAX_QUESTIONS, QUIZ_MIN_QUESTIONS, summarizeNote } from "../ai/index.js";
import { generateMixedQuiz } from "../ai/questionTypes.js";
import { quizFocus } from "../quiz/weakTopics.js";
import { getQuizJob, startQuizJob } from "../quiz/quizJob.js";
import { config } from "../config.js";
import { Note, type NoteSource, SOURCE_KINDS } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { Subject } from "../models/Subject.js";
import { User } from "../models/User.js";
import { type FileKind, getImportJob, type LinkSource, startImportJob } from "../pdf/importJob.js";
import { parseUserUrl } from "../sources/safeFetch.js";
import { isYoutubeHost, youtubeVideoId } from "../sources/youtube.js";
import { cleanNoteHtml, isHtml, NOTE_HTML_MAX, NOTE_TEXT_MAX, noteText, visibleText } from "../utils/noteContent.js";
import { assertNoteStillExists } from "../utils/noteGuards.js";
import { accentInsensitiveRegex } from "../utils/search.js";
import { purgeNotes, TRASH_DAYS } from "../utils/trash.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { ApiError, assertObjectId, jobNotFound, notFound, toJson, validationError } from "../utils/http.js";
import { publicQuiz } from "./quizzes.js";

export const notesRouter = Router();

type NoteDoc = InstanceType<typeof Note>;
type Id = Types.ObjectId | string;

/** Chia sẻ, tóm tắt không phải là sửa nội dung: giữ updatedAt để người đang sửa ghi chú không bị báo xung đột nhầm. */
const KEEP_UPDATED_AT = { timestamps: false };

/** Id của một tham chiếu dù đã populate hay chưa. */
const refId = (value: unknown) => String((value as { _id?: unknown })?._id ?? value);

/** Lấy kèm tên môn, chủ ghi chú và người được chia sẻ để trả về cho frontend. */
const POPULATE = [
  { path: "subject", select: "name color" },
  { path: "owner", select: "name email" },
  { path: "sharedWith", select: "name email" },
];

type Ref = { _id: unknown; name?: string; email?: string; color?: string } | null;

/**
 * Ghi chú → JSON: subjectId + subject {id,name,color} (người được chia sẻ không có môn này trong danh sách),
 * owner {id,name}, isOwner; sharedWith chỉ trả cho chủ ghi chú.
 */
function noteJson(note: { toObject: () => Record<string, unknown> }, userId: string) {
  const { subject, owner, sharedWith, contentText, ...rest } = toJson(note) as Record<string, unknown> & {
    subject: Ref; owner: Ref; sharedWith: Ref[];
  };
  void contentText; // chỉ dùng để tìm kiếm trong DB
  const ownerId = String(owner?._id ?? owner);
  const isOwner = ownerId === userId;
  return {
    ...rest,
    subjectId: String(subject?._id ?? subject),
    subject: subject?.name ? { id: String(subject._id), name: subject.name, color: subject.color } : null,
    owner: { id: ownerId, name: owner?.name ?? "" },
    isOwner,
    sharedWith: isOwner ? sharedWith.map((u) => ({ id: String(u?._id ?? u), name: u?.name ?? "", email: u?.email ?? "" })) : [],
  };
}

async function readNoteBody(body: unknown, userId: Id) {
  const { title, content, subjectId } = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 150) {
    errors.title = "Tiêu đề bắt buộc, 1–150 ký tự.";
  }
  // Nội dung là HTML từ trình soạn thảo (đã lọc thẻ nguy hiểm) hoặc chữ thường (ghi chú cũ, API).
  const html = typeof content === "string" && isHtml(content) ? cleanNoteHtml(content) : content;
  const text = typeof html === "string" ? visibleText(html) : "";
  const hasImage = typeof html === "string" && /<img\s/i.test(html);
  if (typeof html !== "string" || (!text.trim() && !hasImage) || text.length > NOTE_TEXT_MAX) {
    errors.content = "Nội dung bắt buộc, 1–20.000 ký tự.";
  } else if (html.length > NOTE_HTML_MAX) {
    errors.content = "Nội dung quá dài (nhiều định dạng/bảng), hãy tách thành nhiều ghi chú.";
  }
  if (typeof subjectId !== "string" || !(await subjectExists(subjectId, userId))) {
    errors.subjectId = "Môn học không tồn tại.";
  }
  if (Object.keys(errors).length) throw validationError(errors);
  return { title: (title as string).trim(), content: html as string, subject: subjectId as string };
}

/** Tài liệu đã chèn vào ghi chú mới (body.sources, tùy chọn). Chỉ để hiện "Tạo từ ..." nên mục sai dạng thì bỏ qua. */
function readSources(raw: unknown): NoteSource[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 50).flatMap((item) => {
    const { kind, name, url } = (item ?? {}) as Record<string, unknown>;
    if (!SOURCE_KINDS.includes(kind as NoteSource["kind"]) || typeof name !== "string") return [];
    const link = typeof url === "string" && url.length <= 2000 && /^https?:\/\//i.test(url) ? url : null;
    return [{ kind: kind as NoteSource["kind"], name: name.slice(0, 300), url: link }];
  });
}

const subjectExists = (id: string, owner: Id) =>
  Subject.exists({ _id: id, owner }).catch(() => null);

/** Ghi chú mà người dùng được xem: của mình hoặc được chia sẻ. */
export async function findReadableNote(id: string, userId: Id) {
  assertObjectId(id, "note");
  const note = await Note.findOne({ _id: id, $or: [{ owner: userId }, { sharedWith: userId }] });
  if (!note) throw notFound("note");
  await note.populate(POPULATE);
  return note;
}

/** Ghi chú của chính mình (được sửa, xóa, tóm tắt, chia sẻ). */
async function findOwnNote(id: string, userId: Id) {
  const note = await findReadableNote(id, userId);
  if (refId(note.owner) !== String(userId)) {
    throw new ApiError(403, "FORBIDDEN", "Chỉ chủ ghi chú mới được thực hiện thao tác này.");
  }
  return note;
}

export function assertLongEnough(note: NoteDoc) {
  if (noteText(note.content).trim().length < 50) {
    throw new ApiError(422, "NOTE_CONTENT_TOO_SHORT", "Nội dung ghi chú cần ít nhất 50 ký tự để dùng AI.");
  }
}

/** scope=mine (mặc định): ghi chú của tôi; scope=shared: ghi chú người khác chia sẻ cho tôi; scope=trash: thùng rác của tôi. */
notesRouter.get("/", async (req, res) => {
  const { subjectId, q, scope } = req.query;
  const me = req.user!._id;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

  const inTrash = scope === "trash";
  const filter: Record<string, unknown> = scope === "shared" ? { sharedWith: me } : { owner: me };
  if (inTrash) filter.deletedAt = { $ne: null };
  if (typeof subjectId === "string" && subjectId) {
    if (!isValidObjectId(subjectId)) throw validationError({ subjectId: "Môn học không tồn tại." });
    filter.subject = subjectId;
  }
  if (typeof q === "string" && q.trim()) {
    const pattern = accentInsensitiveRegex(q);
    filter.$or = [{ title: pattern }, { contentText: pattern }];
  }

  const [notes, total] = await Promise.all([
    Note.find(filter).setOptions({ withDeleted: inTrash }).sort(inTrash ? { deletedAt: -1 } : { updatedAt: -1 }).skip((page - 1) * limit).limit(limit).populate(POPULATE),
    Note.countDocuments(filter).setOptions({ withDeleted: inTrash }),
  ]);
  res.json({ data: notes.map((n) => noteJson(n, String(me))), meta: { page, limit, total, ...(inTrash && { trashDays: TRASH_DAYS }) } });
});

notesRouter.post("/", async (req, res) => {
  const me = req.user!._id;
  const sources = readSources(req.body?.sources);
  const note = await Note.create({
    ...(await readNoteBody(req.body, me)),
    owner: me,
    fromPdf: sources.length > 0,
    source: sources.length === 1 ? sources[0] : null,
  });
  await note.populate(POPULATE);
  res.status(201).json({ data: noteJson(note, String(me)) });
});

// PDF lưu tạm xuống đĩa (không giữ file nặng trong RAM), job xử lý xong sẽ xóa file.
const pdfUpload = multer({
  storage: multer.diskStorage({ destination: tmpdir() }),
  limits: { fileSize: config.pdfMaxMb * 1024 * 1024, files: 1 },
});

const ZIP_HEAD = Buffer.from("PK\x03\x04", "latin1");
/** Định dạng OLE: file Office đời cũ (.doc, .xls, .ppt) và file Office mới có đặt mật khẩu. */
const OLE_HEAD = Buffer.from("d0cf11e0a1b11ae1", "hex");

/** Nhận loại file theo các byte đầu thay vì chỉ tin đuôi file: PDF có "%PDF-", Word/PowerPoint/Excel là file ZIP ("PK"). */
async function detectKind(path: string, fileName: string): Promise<FileKind | "old-office" | null> {
  const handle = await open(path, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
    const head = buffer.subarray(0, bytesRead);
    if (head.includes("%PDF-")) return "pdf";
    if (head.subarray(0, 8).equals(OLE_HEAD)) return "old-office";
    const extension = /\.(docx|pptx|xlsx)$/i.exec(fileName)?.[1].toLowerCase();
    return extension && head.subarray(0, 4).equals(ZIP_HEAD) ? (extension as FileKind) : null;
  } finally {
    await handle.close();
  }
}

/**
 * Đọc phần chung của hai API nhập tài liệu. mode=extract (web dùng): không cần subjectId, job trả `content`
 * để người học xem, sửa rồi tự lưu thay vì tạo ghi chú ngay. targetNoteId = ghi chú đang sửa (nếu có).
 */
async function readImportOptions(body: unknown, userId: Id, errors: Record<string, string>) {
  const { subjectId, title, mode, targetNoteId } = (body ?? {}) as Record<string, unknown>;
  const extractOnly = mode === "extract";
  if (!extractOnly && (typeof subjectId !== "string" || !(await subjectExists(subjectId, userId)))) {
    errors.subjectId = "Môn học không tồn tại.";
  }
  return {
    ownerId: String(userId),
    subjectId: extractOnly ? undefined : (subjectId as string),
    targetNoteId: extractOnly && isValidObjectId(targetNoteId) ? String(targetNoteId) : undefined,
    title: typeof title === "string" ? title.trim() : undefined,
  };
}

/**
 * Tạo ghi chú từ PDF (kể cả file rất nặng, file scan), Word, PowerPoint, Excel: nhận file rồi xử lý nền.
 * multipart/form-data: file (.pdf, .docx, .pptx, .xlsx), subjectId, title (tùy chọn), mode (tùy chọn).
 * Trả 202 kèm job; frontend hỏi GET /notes/import-pdf/:jobId để biết tiến độ và noteId/content.
 */
notesRouter.post("/import-pdf", aiRateLimit, pdfUpload.single("file"), async (req, res) => {
  const file = req.file;
  const fileName = file ? Buffer.from(file.originalname, "latin1").toString("utf8") : "";
  try {
    const errors: Record<string, string> = {};
    const kind = file ? await detectKind(file.path, fileName) : null;
    if (!file) errors.file = "Hãy chọn một file PDF, Word, PowerPoint hoặc Excel.";
    else if (kind === "old-office") errors.file = "File Office đời cũ (.doc, .ppt, .xls) hoặc có mật khẩu chưa đọc được. Hãy mở file, bỏ mật khẩu và lưu lại dạng .docx, .pptx hoặc .xlsx.";
    else if (!kind) errors.file = "Chỉ hỗ trợ file PDF, Word (.docx), PowerPoint (.pptx) và Excel (.xlsx).";
    const options = await readImportOptions(req.body, req.user!._id, errors);
    if (Object.keys(errors).length) throw validationError(errors);

    const job = startImportJob({ ...options, source: { kind: kind as FileKind, filePath: file!.path, fileName } });
    res.status(202).json({ data: job });
  } catch (error) {
    if (file) await rm(file.path, { force: true });
    throw error;
  }
});

/** Tạo ghi chú từ link video YouTube (đọc phụ đề) hoặc trang web: body {url, subjectId, title?, mode?}. Tiến độ như nhập file. */
notesRouter.post("/import-url", aiRateLimit, async (req, res) => {
  const errors: Record<string, string> = {};
  const input = (req.body as { url?: unknown } | undefined)?.url;
  const url = typeof input === "string" ? parseUserUrl(input) : null;
  let source: LinkSource | null = null;
  if (!url) errors.url = "Hãy dán một link hợp lệ, ví dụ https://vi.wikipedia.org/wiki/TCP.";
  else if (isYoutubeHost(url.hostname)) {
    const videoId = youtubeVideoId(url);
    if (videoId) source = { kind: "youtube", videoId, url };
    else errors.url = "Hãy dán link của một video YouTube cụ thể (không phải kênh hay danh sách phát).";
  } else source = { kind: "web", url };
  const options = await readImportOptions(req.body, req.user!._id, errors);
  if (!source || Object.keys(errors).length) throw validationError(errors);

  res.status(202).json({ data: startImportJob({ ...options, source }) });
});

notesRouter.get("/import-pdf/:jobId", (req, res) => {
  const job = getImportJob(String(req.params.jobId), String(req.user!._id));
  if (!job) throw jobNotFound();
  res.json({ data: job });
});

notesRouter.get("/:id", async (req, res) => {
  const me = req.user!._id;
  res.json({ data: noteJson(await findReadableNote(String(req.params.id), me), String(me)) });
});

/** Body có `updatedAt` (lúc mở ghi chú để sửa) thì báo 409 nếu ghi chú đã được lưu ở nơi khác sau thời điểm đó. */
notesRouter.put("/:id", async (req, res) => {
  const me = req.user!._id;
  const note = await findOwnNote(String(req.params.id), me);
  const openedAt = req.body?.updatedAt;
  if (openedAt !== undefined && openedAt !== note.updatedAt.toISOString()) {
    throw new ApiError(409, "NOTE_CONFLICT", "Ghi chú đã được sửa ở tab hoặc thiết bị khác sau khi bạn mở.");
  }
  note.set(await readNoteBody(req.body, me));
  await note.save();
  await note.populate(POPULATE);
  res.json({ data: noteJson(note, String(me)) });
});

/* ---------- Thùng rác ---------- */

/** Dọn sạch thùng rác của tôi. */
notesRouter.delete("/trash", async (req, res) => {
  await purgeNotes({ owner: req.user!._id, deletedAt: { $ne: null } });
  res.status(204).end();
});

/** Xóa hẳn một ghi chú đang ở thùng rác (kèm quiz, thẻ, hỏi đáp, ảnh). */
notesRouter.delete("/trash/:id", async (req, res) => {
  const id = String(req.params.id);
  assertObjectId(id, "note");
  if (!(await purgeNotes({ _id: id, owner: req.user!._id, deletedAt: { $ne: null } }))) throw notFound("note");
  res.status(204).end();
});

/** Khôi phục ghi chú cùng quiz, thẻ, hỏi đáp và danh sách chia sẻ như trước khi xóa. */
notesRouter.post("/trash/:id/restore", async (req, res) => {
  const me = req.user!._id;
  const id = String(req.params.id);
  assertObjectId(id, "note");
  const result = await Note.updateOne({ _id: id, owner: me, deletedAt: { $ne: null } }, { deletedAt: null }, KEEP_UPDATED_AT)
    .setOptions({ withDeleted: true });
  if (!result.matchedCount) throw notFound("note");
  res.json({ data: noteJson(await findReadableNote(id, me), String(me)) });
});

/** Xóa = bỏ vào thùng rác, sau TRASH_DAYS ngày mới bị xóa hẳn. */
notesRouter.delete("/:id", async (req, res) => {
  const note = await findOwnNote(String(req.params.id), req.user!._id);
  await Note.updateOne({ _id: note._id }, { deletedAt: new Date() }, KEEP_UPDATED_AT);
  res.status(204).end();
});

/** Chia sẻ (chỉ xem) cho tài khoản khác theo email. */
notesRouter.post("/:id/share", async (req, res) => {
  const me = req.user!._id;
  const note = await findOwnNote(String(req.params.id), me);
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const target = email ? await User.findOne({ email }) : null;
  if (!target) throw validationError({ email: "Không tìm thấy tài khoản với email này." });
  if (String(target._id) === String(me)) throw validationError({ email: "Không thể chia sẻ cho chính bạn." });
  await Note.updateOne({ _id: note._id }, { $addToSet: { sharedWith: target._id } }, KEEP_UPDATED_AT);
  res.json({ data: noteJson(await findReadableNote(String(note._id), me), String(me)) });
});

/** Chủ ghi chú bỏ chia sẻ với một người, hoặc người được chia sẻ tự rời khỏi ghi chú. */
notesRouter.delete("/:id/share/:userId", async (req, res) => {
  const me = String(req.user!._id);
  const note = await findReadableNote(String(req.params.id), me);
  const userId = String(req.params.userId);
  if (refId(note.owner) !== me && userId !== me) {
    throw new ApiError(403, "FORBIDDEN", "Chỉ chủ ghi chú mới được thực hiện thao tác này.");
  }
  assertObjectId(userId, "user");
  await Note.updateOne({ _id: note._id }, { $pull: { sharedWith: userId } }, KEEP_UPDATED_AT);
  res.status(204).end();
});

notesRouter.post("/:id/summary", aiRateLimit, async (req, res) => {
  const note = await findOwnNote(String(req.params.id), req.user!._id);
  assertLongEnough(note);
  // Lấy giờ trước khi gọi AI: ghi chú được sửa trong lúc chờ hoặc lúc AI đang viết thì bản tóm tắt vẫn tính là cũ.
  const generatedAt = new Date();
  await replyWithAi(req, res, { kind: "summary", title: note.title, noteId: String(note._id) }, async () => {
    const { points, model } = await summarizeNote(noteText(note.content));
    const aiSummary = { points, model, generatedAt };
    await assertNoteStillExists(note._id);
    assertTurnActive();
    await Note.updateOne({ _id: note._id }, { aiSummary }, KEEP_UPDATED_AT);
    return { status: 200, data: aiSummary };
  });
});

/** Tiến độ tạo quiz lớn (chỉ người tạo xem được). */
notesRouter.get("/quiz-jobs/:jobId", async (req, res) => {
  const job = getQuizJob(String(req.params.jobId), String(req.user!._id));
  if (!job) throw jobNotFound();
  res.json({ data: job });
});

/** Dạng câu hỏi người học chọn, bỏ trùng; không gửi thì chỉ có trắc nghiệm. */
function parseTypes(raw: unknown): QuestionType[] {
  if (raw === undefined) return ["choice"];
  const types = Array.isArray(raw) ? QUESTION_TYPES.filter((t) => raw.includes(t)) : [];
  if (!types.length || !(raw as unknown[]).every((t) => QUESTION_TYPES.includes(t as QuestionType))) {
    throw validationError({ types: "Hãy chọn ít nhất một dạng câu hỏi hợp lệ." });
  }
  return types;
}

/**
 * Tạo quiz: body {count, types, topics}. count = số câu (mặc định 5, tối đa QUIZ_MAX_QUESTIONS); types = các dạng câu hỏi;
 * topics = chỉ hỏi về các chủ đề này (quiz theo phần yếu). Người được chia sẻ cũng tạo được.
 */
notesRouter.post("/:id/quizzes", aiRateLimit, async (req, res) => {
  const raw = req.body?.count ?? 5;
  const count = Number(raw);
  if (!Number.isInteger(count) || count < QUIZ_MIN_QUESTIONS || count > QUIZ_MAX_QUESTIONS) {
    throw validationError({ count: `Số câu hỏi phải từ ${QUIZ_MIN_QUESTIONS} đến ${QUIZ_MAX_QUESTIONS}.` });
  }
  const types = parseTypes(req.body?.types);
  const note = await findReadableNote(String(req.params.id), req.user!._id);
  assertLongEnough(note);
  const focus = await quizFocus(req.user!._id, note._id, req.body?.topics);
  const content = noteText(note.content);
  // Quiz lớn hoặc nhiều dạng câu mất vài phút: chạy nền, trả 202 kèm job để frontend hỏi tiến độ (giống nhập PDF).
  if (count > QUIZ_BATCH || types.length > 1) {
    const job = startQuizJob({ ownerId: String(req.user!._id), noteId: String(note._id), noteTitle: note.title, content, count, types, focus });
    res.status(202).json({ data: job });
    return;
  }
  await replyWithAi(req, res, { kind: "shortQuiz", title: note.title, noteId: String(note._id) }, async () => {
    const { questions, model } =
      types[0] === "choice" ? await generateQuiz(content, count, undefined, false, focus) : await generateMixedQuiz(content, count, types, focus);
    await assertNoteStillExists(note._id);
    assertTurnActive();
    const quiz = await Quiz.create({ note: note._id, owner: req.user!._id, questions, model, focusTopics: focus.topics });
    return { status: 201, data: publicQuiz(quiz) };
  });
});
