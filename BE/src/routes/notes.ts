import { Router } from "express";
import { generateQuiz, summarizeNote } from "../ai/index.js";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { Subject } from "../models/Subject.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { ApiError, assertObjectId, notFound, toJson, validationError } from "../utils/http.js";
import { publicQuiz } from "./quizzes.js";

export const notesRouter = Router();

type NoteDoc = InstanceType<typeof Note>;

/** subject (Mongo) → subjectId (API). */
function noteJson(note: NoteDoc) {
  const { subject, ...rest } = toJson(note);
  return { ...rest, subjectId: String(subject) };
}

async function readNoteBody(body: unknown) {
  const { title, content, subjectId } = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 150) {
    errors.title = "Tiêu đề bắt buộc, 1–150 ký tự.";
  }
  if (typeof content !== "string" || !content.trim() || content.length > 20000) {
    errors.content = "Nội dung bắt buộc, 1–20.000 ký tự.";
  }
  if (typeof subjectId !== "string" || !(await Subject.exists({ _id: subjectId }).catch(() => null))) {
    errors.subjectId = "Môn học không tồn tại.";
  }
  if (Object.keys(errors).length) throw validationError(errors);
  return { title: (title as string).trim(), content: content as string, subject: subjectId as string };
}

async function findNote(id: string) {
  assertObjectId(id, "note");
  const note = await Note.findById(id);
  if (!note) throw notFound("note");
  return note;
}

function assertLongEnough(note: NoteDoc) {
  if (note.content.trim().length < 50) {
    throw new ApiError(422, "NOTE_CONTENT_TOO_SHORT", "Nội dung ghi chú cần ít nhất 50 ký tự để dùng AI.");
  }
}

notesRouter.get("/", async (req, res) => {
  const { subjectId, q } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

  const filter: Record<string, unknown> = {};
  if (typeof subjectId === "string" && subjectId) filter.subject = subjectId;
  if (typeof q === "string" && q.trim()) {
    const pattern = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ title: pattern }, { content: pattern }];
  }

  const [notes, total] = await Promise.all([
    Note.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit),
    Note.countDocuments(filter),
  ]);
  res.json({ data: notes.map(noteJson), meta: { page, limit, total } });
});

notesRouter.post("/", async (req, res) => {
  const note = await Note.create(await readNoteBody(req.body));
  res.status(201).json({ data: noteJson(note) });
});

notesRouter.get("/:id", async (req, res) => {
  res.json({ data: noteJson(await findNote(String(req.params.id))) });
});

notesRouter.put("/:id", async (req, res) => {
  const note = await findNote(String(req.params.id));
  note.set(await readNoteBody(req.body));
  await note.save();
  res.json({ data: noteJson(note) });
});

notesRouter.delete("/:id", async (req, res) => {
  const note = await findNote(String(req.params.id));
  await Quiz.deleteMany({ note: note._id });
  await note.deleteOne();
  res.status(204).end();
});

notesRouter.post("/:id/summary", aiRateLimit, async (req, res) => {
  const note = await findNote(String(req.params.id));
  assertLongEnough(note);
  const { points, model } = await summarizeNote(note.content);
  const aiSummary = { points, model, generatedAt: new Date() };
  note.set({ aiSummary });
  await note.save();
  res.json({ data: aiSummary });
});

notesRouter.post("/:id/quizzes", aiRateLimit, async (req, res) => {
  const note = await findNote(String(req.params.id));
  assertLongEnough(note);
  const { questions, model } = await generateQuiz(note.content);
  const quiz = await Quiz.create({ note: note._id, questions, model });
  res.status(201).json({ data: publicQuiz(quiz) });
});
