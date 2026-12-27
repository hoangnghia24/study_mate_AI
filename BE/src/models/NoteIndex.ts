import { model, Schema } from "mongoose";

/** Ghi chú cắt thành đoạn kèm vector ngữ nghĩa, để "Hỏi AI theo môn" tìm đoạn liên quan. Tự tạo lại khi ghi chú đổi. */
const noteIndexSchema = new Schema({
  note: { type: Schema.Types.ObjectId, ref: "Note", required: true, unique: true },
  // Mã băm của model + tiêu đề + nội dung: khác thì phải tạo lại.
  hash: { type: String, required: true },
  chunks: [{ _id: false, text: String, vector: [Number] }],
});

export const NoteIndex = model("NoteIndex", noteIndexSchema);
