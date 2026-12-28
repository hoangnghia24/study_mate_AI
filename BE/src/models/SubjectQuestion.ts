import { model, Schema } from "mongoose";

/** Câu hỏi người học hỏi AI trên cả một môn, kèm câu trả lời và các ghi chú được dùng làm nguồn. */
const subjectQuestionSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    subject: { type: Schema.Types.ObjectId, ref: "Subject", required: true },
    question: { type: String, required: true, maxlength: 500 },
    answer: { type: String, required: true },
    found: { type: Boolean, default: true },
    // Các câu trong ghi chú mà câu trả lời dựa vào. Không có trường: câu hỏi cũ, trước khi có tính năng này.
    quotes: { type: [{ _id: false, noteId: String, text: String }], default: undefined },
    sources: [{ _id: false, noteId: String, title: String }],
    model: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

subjectQuestionSchema.index({ owner: 1, subject: 1, createdAt: -1 });

export const SubjectQuestion = model("SubjectQuestion", subjectQuestionSchema);
