import { Router } from "express";
import type { Types } from "mongoose";
import { Note } from "../models/Note.js";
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
  const subject = await Subject.findOneAndDelete({ _id: req.params.id, owner: req.user!._id });
  if (!subject) throw notFound("subject");
  res.status(204).end();
});
