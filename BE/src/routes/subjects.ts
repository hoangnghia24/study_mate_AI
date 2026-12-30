import { Router } from "express";
import type { Types } from "mongoose";
import { Note } from "../models/Note.js";
import { replyWithAi } from "../ai/aiTask.js";
import { assertTurnActive } from "../ai/queue.js";
import { answerFromNotes } from "../ai/index.js";
import { SubjectQuestion } from "../models/SubjectQuestion.js";
import { aiRateLimit } from "../utils/rateLimit.js";
import { findPassages } from "../utils/subjectIndex.js";
import { Subject } from "../models/Subject.js";
import { ApiError, assertObjectId, notFound, toJson, validationError } from "../utils/http.js";

export const subjectsRouter = Router();

const caseInsensitive = { locale: "vi", strength: 2 };

function readSubjectBody(body: unknown) {
  const { name, color } = (body ?? {}) as { name?: unknown; color?: unknown };
  const errors: Record<string, string> = {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
    errors.name = "Tên môn học bắt buộc, 1–50 ký tự.";
  }
  if (color !== undefined && (typeof color !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(color))) {
    errors.color = "Màu phải có dạng #RRGGBB.";
  }
  if (Object.keys(errors).length) throw validationError(errors);
  return { name: (name as string).trim(), color: color as string | undefined };
}

async function assertUniqueName(owner: Types.ObjectId, name: string, exceptId?: string) {
  const existing = await Subject.findOne({ owner, name }).collation(caseInsensitive);
  if (existing && String(existing._id) !== exceptId) {
    throw validationError({ name: "Tên môn học đã tồn tại." });
  }
}

// Mỗi người dùng chỉ thấy và sửa môn học của mình.
subjectsRouter.get("/", async (req, res) => {
  const subjects = await Subject.find({ owner: req.user!._id }).collation(caseInsensitive).sort({ name: 1 });
  res.json({ data: subjects.map(toJson) });
});

subjectsRouter.post("/", async (req, res) => {
  const input = readSubjectBody(req.body);
  await assertUniqueName(req.user!._id, input.name);
  const subject = await Subject.create({ ...input, owner: req.user!._id });
  res.status(201).json({ data: toJson(subject) });
});

subjectsRouter.put("/:id", async (req, res) => {
  assertObjectId(req.params.id, "subject");
  const input = readSubjectBody(req.body);
  await assertUniqueName(req.user!._id, input.name, req.params.id);
  const subject = await Subject.findOneAndUpdate({ _id: req.params.id, owner: req.user!._id }, input, { returnDocument: "after" });
  if (!subject) throw notFound("subject");
  res.json({ data: toJson(subject) });
});

subjectsRouter.delete("/:id", async (req, res) => {
  assertObjectId(req.params.id, "subject");
  if (await Note.exists({ subject: req.params.id, owner: req.user!._id })) {
    throw new ApiError(409, "SUBJECT_IN_USE", "Không thể xóa môn học đang có ghi chú.");
  }
  if (await Note.exists({ subject: req.params.id, owner: req.user!._id }).setOptions({ withDeleted: true })) {
    throw new ApiError(409, "SUBJECT_IN_TRASH", "Môn này còn ghi chú trong thùng rác. Hãy khôi phục hoặc xóa hẳn các ghi chú đó trước.");
  }
  const subject = await Subject.findOneAndDelete({ _id: req.params.id, owner: req.user!._id });
  if (!subject) throw notFound("subject");
  await SubjectQuestion.deleteMany({ subject: subject._id });
  res.status(204).end();
});

/* ---------- Hỏi AI trên cả môn học ---------- */

const QUESTION_HISTORY = 20;

async function findSubject(id: string, owner: Types.ObjectId) {
  assertObjectId(id, "subject");
  const subject = await Subject.findOne({ _id: id, owner });
  if (!subject) throw notFound("subject");
  return subject;
}

subjectsRouter.get("/:id/questions", async (req, res) => {
  const subject = await findSubject(req.params.id, req.user!._id);
  const items = await SubjectQuestion.find({ owner: req.user!._id, subject: subject._id }).sort({ createdAt: -1 }).limit(QUESTION_HISTORY);
  res.json({ data: items.map(toJson) });
});

/** Hỏi AI một câu dựa trên mọi ghi chú của môn: body {question} 3–500 ký tự. */
subjectsRouter.post("/:id/questions", aiRateLimit, async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 3 || question.length > 500) throw validationError({ question: "Câu hỏi cần 3–500 ký tự." });
  const me = req.user!._id;
  const subject = await findSubject(String(req.params.id), me);
  await replyWithAi(req, res, { kind: "question", title: question, subjectId: String(subject._id) }, async () => {
    const passages = await findPassages(me, String(subject._id), question);
    if (!passages) throw new ApiError(422, "SUBJECT_EMPTY", "Môn này chưa có ghi chú nào có nội dung để hỏi.");

    // Gom các đoạn của cùng một ghi chú lại với nhau.
    const notes = new Map<string, { noteId: string; title: string; text: string }>();
    for (const p of passages) {
      const note = notes.get(p.noteId);
      if (note) note.text += `\n…\n${p.text}`;
      else notes.set(p.noteId, { ...p });
    }
    const list = [...notes.values()];
    const { answer, found, quotes, notes: used, model } = await answerFromNotes(list, question);
    // AI chạy lâu: môn có thể đã bị xóa trong lúc chờ.
    await findSubject(String(subject._id), me);
    assertTurnActive();
    const item = await SubjectQuestion.create({
      owner: me,
      subject: subject._id,
      question,
      answer,
      found,
      quotes: quotes.map((q) => ({ noteId: list[q.note].noteId, text: q.text })),
      model,
      sources: found ? used.map((i) => ({ noteId: list[i].noteId, title: list[i].title })) : [],
    });
    return { status: 201, data: toJson(item) };
  });
});

subjectsRouter.delete("/:id/questions", async (req, res) => {
  const subject = await findSubject(req.params.id, req.user!._id);
  await SubjectQuestion.deleteMany({ owner: req.user!._id, subject: subject._id });
  res.status(204).end();
});
