/** Các trường của một câu trả lời gõ chữ, dùng chung cho quiz và thi thử. */
export const typedAnswerFields = {
  // Chữ người học đã gõ (câu điền từ, trả lời ngắn).
  text: String,
  // auto: máy so chữ; ai: AI chấm; self: người học tự chấm lại; none: AI chưa chấm được, tạm tính sai.
  gradedBy: { type: String, enum: ["auto", "ai", "self", "none"] },
  // Nhận xét của AI.
  feedback: String,
};

/** Câu phải gõ chữ thay vì chọn đáp án. */
export const isTextType = (type?: string | null) => type === "fill" || type === "short";
