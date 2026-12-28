import { model, Schema } from "mongoose";
import { typedAnswerFields } from "../quiz/answerFields.js";

/** Bài thi thử: trộn câu từ các quiz đã có. Câu hỏi được chép lại nên sửa/xóa quiz gốc không ảnh hưởng bài thi. */
const examSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  questions: [
    {
      noteTitle: String,
      // "type" là từ khóa của Mongoose nên phải khai báo dạng này.
      type: { type: String, default: "choice" },
      question: String,
      options: [{ _id: false, key: String, text: String }],
      correctKey: String,
      acceptedAnswers: { type: [String], default: undefined },
      explanation: String,
      // Câu trích trong ghi chú gốc (xem Quiz.ts) và ghi chú để mở lại.
      quote: String,
      noteId: String,
      // null nếu người học bỏ trống.
      selectedKey: { type: String, default: null },
      ...typedAnswerFields,
      // Không có ở bài nộp trước khi có câu gõ chữ: so selectedKey với correctKey.
      isCorrect: Boolean,
    },
  ],
  minutes: { type: Number, required: true },
  startedAt: { type: Date, default: Date.now },
  endsAt: { type: Date, required: true },
  submittedAt: { type: Date, default: null },
  // Nộp sau khi hết giờ (ví dụ đóng trình duyệt rồi mở lại).
  late: { type: Boolean, default: false },
  score: { type: Number, default: null },
});

export const Exam = model("Exam", examSchema);
