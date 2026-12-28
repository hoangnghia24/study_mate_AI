import { model, Schema } from "mongoose";
import { QUESTION_TYPES } from "../ai/index.js";
import { isTextType, typedAnswerFields } from "../quiz/answerFields.js";

const questionSchema = new Schema({
  // choice: 4 lựa chọn; truefalse: A = Đúng, B = Sai; fill: điền từ; short: trả lời ngắn (AI chấm).
  type: { type: String, enum: QUESTION_TYPES, default: "choice" },
  // Phần kiến thức của câu, AI gắn khi tạo; rỗng = chưa phân loại (câu tạo trước khi có trường này).
  topic: { type: String, default: "" },
  question: { type: String, required: true },
  options: [{ _id: false, key: String, text: String }],
  // Chỉ có ở câu chọn đáp án.
  correctKey: {
    type: String,
    enum: ["A", "B", "C", "D"],
    required: function (this: { type?: string }) {
      return !isTextType(this.type);
    },
  },
  // Chỉ có ở câu gõ chữ: đáp án mẫu đứng đầu, sau đó là các cách viết khác được chấp nhận.
  acceptedAnswers: { type: [String], default: undefined },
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
    answers: [{ _id: false, questionId: String, selectedKey: String, isCorrect: Boolean, ...typedAnswerFields }],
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
    // Có giá trị nếu đây là quiz theo phần yếu: các chủ đề đã chọn.
    focusTopics: { type: [String], default: undefined },
    attempts: [attemptSchema],
    model: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Quiz = model("Quiz", quizSchema);
