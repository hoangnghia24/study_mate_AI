import { model, Schema } from "mongoose";

/** Câu hỏi người học hỏi AI về một ghi chú, kèm câu trả lời (mỗi người chỉ thấy câu hỏi của mình). */
const noteQuestionSchema = new Schema(
  {
    note: { type: Schema.Types.ObjectId, ref: "Note", required: true },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    question: { type: String, required: true, maxlength: 500 },
    answer: { type: String, required: true },
    // false nếu ghi chú không có thông tin để trả lời.
    found: { type: Boolean, default: true },
    // Các câu trong ghi chú mà câu trả lời dựa vào. Không có trường: câu hỏi cũ, trước khi có tính năng này.
    quotes: { type: [{ _id: false, noteId: String, text: String }], default: undefined },
    model: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

noteQuestionSchema.index({ note: 1, owner: 1, createdAt: -1 });

export const NoteQuestion = model("NoteQuestion", noteQuestionSchema);
