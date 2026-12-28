import { FlashcardDeck } from "../models/FlashcardDeck.js";
import { Note } from "../models/Note.js";
import { NoteIndex } from "../models/NoteIndex.js";
import { NoteQuestion } from "../models/NoteQuestion.js";
import { Quiz } from "../models/Quiz.js";
import { Roadmap } from "../models/Roadmap.js";
import { deleteUnusedImages } from "./noteImages.js";

/** Ghi chú nằm trong thùng rác quá số ngày này thì bị xóa hẳn. */
export const TRASH_DAYS = 30;

/** Xóa hẳn các ghi chú (kể cả đang ở thùng rác) cùng quiz, thẻ, hỏi đáp, lộ trình và ảnh. Trả về số ghi chú đã xóa. */
export async function purgeNotes(filter: Record<string, unknown>) {
  const notes = await Note.find(filter, { content: 1 }, { withDeleted: true }).lean();
  if (!notes.length) return 0;
  const byNote = { note: { $in: notes.map((n) => n._id) } };
  await Promise.all([
    Quiz.deleteMany(byNote),
    FlashcardDeck.deleteMany(byNote),
    NoteQuestion.deleteMany(byNote),
    NoteIndex.deleteMany(byNote),
  ]);
  // Lộ trình có thể gồm nhiều ghi chú: chỉ xóa khi không còn ghi chú nào.
  await Roadmap.updateMany({ notes: byNote.note }, { $pull: { notes: byNote.note } }, { timestamps: false });
  await Roadmap.deleteMany({ notes: { $size: 0 } });
  await Note.deleteMany({ _id: byNote.note });
  await deleteUnusedImages(notes.map((n) => n.content));
  return notes.length;
}

export const purgeOldTrash = () =>
  purgeNotes({ deletedAt: { $lt: new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000) } });
