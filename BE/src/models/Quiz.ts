import { model, Schema } from "mongoose";

const questionSchema = new Schema({
  question: { type: String, required: true },
  options: [{ _id: false, key: String, text: String }],
  correctKey: { type: String, enum: ["A", "B", "C", "D"], required: true },
  explanation: { type: String, default: "" },
  // Câu trong ghi chú chứa đáp án. null: AI không trích được câu có thật; không có trường: câu tạo trước khi có tính năng này.
  quote: { type: String },
  // Lần cuối người học trả lời đúng câu này ở trang "Ôn câu sai" (câu sai sau thời điểm này lại hiện ra).
  masteredAt: { type: Date, default: null },
  // Người học báo câu này sai: không đưa vào "Ôn câu sai" và thi thử.
  flagged: { type: Boolean, default: false },
  // Lần cuối người học sửa câu này.
  editedAt: { type: Date, default: null },
});

const attemptSchema = new Schema(
  {
    score: Number,
    total: Number,
    answers: [{ _id: false, questionId: String, selectedKey: String, isCorrect: Boolean }],
    submittedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const quizSchema = new Schema(
  {
    note: { type: Schema.Types.ObjectId, ref: "Note", required: true, index: true },
    // Người tạo quiz (chủ ghi chú hoặc người được chia sẻ); mỗi người chỉ thấy quiz của mình.
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    questions: [questionSchema],
    attempts: [attemptSchema],
    model: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Quiz = model("Quiz", quizSchema);
