/**
 * Tìm đoạn ghi chú liên quan tới câu hỏi trong cả một môn (dùng cho "Hỏi AI theo môn").
 * Mỗi ghi chú được cắt thành đoạn, mỗi đoạn có một vector ngữ nghĩa; câu hỏi gần đoạn nào nhất thì lấy đoạn đó.
 */
import { createHash } from "node:crypto";
import type { Types } from "mongoose";
import { embed } from "../ai/index.js";
import { config } from "../config.js";
import { Note } from "../models/Note.js";
import { NoteIndex } from "../models/NoteIndex.js";
import { noteText } from "./noteContent.js";

const CHUNK_CHARS = 900;
/** Số đoạn gần câu hỏi nhất được gửi cho AI. */
const TOP_CHUNKS = 10;

/** Cắt theo dòng, gộp các dòng ngắn liền nhau; dòng quá dài thì cắt nhỏ. */
export function splitChunks(text: string, size = CHUNK_CHARS) {
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    for (let i = 0; i < line.length; i += size) {
      const piece = line.slice(i, i + size);
      if (current && current.length + piece.length + 1 > size) {
        chunks.push(current);
        current = "";
      }
      current = current ? `${current}\n${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function cosine(a: number[], b: number[]) {
  let dot = 0, lengthA = 0, lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    lengthA += a[i] ** 2;
    lengthB += b[i] ** 2;
  }
  return dot / (Math.sqrt(lengthA * lengthB) || 1);
}

export type Passage = { noteId: string; title: string; text: string };

/** Các đoạn liên quan nhất, hoặc null nếu môn chưa có ghi chú nào có chữ. */
export async function findPassages(owner: Types.ObjectId, subject: string, question: string): Promise<Passage[] | null> {
  const notes = await Note.find({ owner, subject }, { title: 1, content: 1 }).lean();
  const saved = await NoteIndex.find({ note: { $in: notes.map((n) => n._id) } }).lean();
  const savedByNote = new Map(saved.map((s) => [String(s.note), s]));

  const all: (Passage & { vector: number[] })[] = [];
  for (const note of notes) {
    const noteId = String(note._id);
    const hash = createHash("sha1").update(`${config.ollamaEmbedModel}\n${note.title}\n${note.content}`).digest("hex");
    let chunks = savedByNote.get(noteId)?.chunks as { text: string; vector: number[] }[] | undefined;
    // Ghi chú mới hoặc vừa sửa: tạo lại vector. Lưu từng ghi chú để lần hỏi sau không phải làm lại.
    if (savedByNote.get(noteId)?.hash !== hash) {
      const texts = splitChunks(noteText(note.content));
      const vectors = texts.length ? await embed(texts.map((t) => `${note.title}\n${t}`)) : [];
      chunks = texts.map((text, i) => ({ text, vector: vectors[i] }));
      await NoteIndex.updateOne({ note: note._id }, { hash, chunks }, { upsert: true });
    }
    for (const c of chunks ?? []) all.push({ noteId, title: note.title, text: c.text, vector: c.vector });
  }
  if (!all.length) return null;

  const [query] = await embed([`Instruct: Given a question, retrieve passages that answer it\nQuery: ${question}`]);
  return all
    .map((p) => ({ ...p, score: cosine(query, p.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_CHUNKS)
    .map(({ noteId, title, text }) => ({ noteId, title, text }));
}
