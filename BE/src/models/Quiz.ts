import { model, Schema } from "mongoose";

const questionSchema = new Schema({
  question: { type: String, required: true },
  options: [{ _id: false, key: String, text: String }],
  correctKey: { type: String, enum: ["A", "B", "C", "D"], required: true },
  explanation: { type: String, default: "" },
});

const attemptSchema = new Schema(
  {
    score: Number,
    total: Number,
    answers: [{ _id: false, questionId: String, selectedKey: String }],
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
