/** Chấm điểm mọi dạng câu hỏi, dùng chung cho quiz, thi thử và ôn câu sai. */
import { AiError } from "../ai/index.js";
import { inAiTurn } from "../ai/queue.js";
import { gradeShortAnswer } from "../ai/questionTypes.js";
import { validationError } from "../utils/http.js";
import { isTextType } from "./answerFields.js";
import { matchesText, saysNothing } from "./textMatch.js";

export const ANSWER_MAX = 1000;
/** Tổng thời gian chờ tới lượt và chấm một bài: request HTTP không chờ lâu hơn được. */
const GRADE_BUDGET_MS = 90_000;

type Question = {
  type?: string | null;
  question?: string | null;
  options: { key?: string | null; text?: string | null }[];
  correctKey?: string | null;
  acceptedAnswers?: string[] | null;
};

/** Câu trả lời đã kiểm tra: câu chọn đáp án có selectedKey, câu gõ chữ có text. */
export type Answer = { selectedKey?: string; text?: string };
export type GradedAnswer = Answer & { isCorrect: boolean; gradedBy?: "auto" | "ai" | "none"; feedback?: string };

/** Kiểm tra một câu trả lời theo dạng câu hỏi; `field` là tên trường báo lỗi. */
export function parseAnswer(question: Question, value: { selectedKey?: unknown; text?: unknown }, field = "answers"): Answer {
  if (isTextType(question.type)) {
    const text = typeof value.text === "string" ? value.text.trim() : "";
    if (!text || text.length > ANSWER_MAX) {
      throw validationError({ [field]: `Câu trả lời bắt buộc, tối đa ${ANSWER_MAX} ký tự.` });
    }
    return { text };
  }
  const keys = question.options.map((o) => o.key);
  if (typeof value.selectedKey !== "string" || !keys.includes(value.selectedKey)) {
    throw validationError({ [field]: `Đáp án phải là ${keys.join(", ")}.` });
  }
  return { selectedKey: value.selectedKey };
}

/** Trả lời ngắn không trùng nguyên văn đáp án mẫu thì phải nhờ AI chấm. */
export const needsAi = (question: Question, answer: Answer | null) =>
  question.type === "short" && !!answer?.text && !matchesText(answer.text, question.acceptedAnswers ?? []);

/**
 * Chấm cả bài; câu bỏ trống (null) tính sai. AI tắt, quá giờ hoặc không được dùng (useAi = false) thì vẫn nộp được bài:
 * câu chưa chấm có gradedBy = "none" để người học tự so với đáp án mẫu.
 */
export async function gradeAnswers(items: { question: Question; answer: Answer | null }[], useAi = true): Promise<GradedAnswer[]> {
  const results = items.map(({ question, answer }): GradedAnswer => {
    if (!answer) return { isCorrect: false };
    if (!isTextType(question.type)) return { ...answer, isCorrect: answer.selectedKey === question.correctKey };
    return { ...answer, isCorrect: matchesText(answer.text!, question.acceptedAnswers ?? []), gradedBy: needsAi(question, answer) ? "none" : "auto" };
  });

  if (!useAi) return results;
  const waiting = items.flatMap(({ question, answer }, i) => (needsAi(question, answer) ? [i] : []));
  const deadline = Date.now() + GRADE_BUDGET_MS;
  if (!waiting.length) return results;
  // Chờ việc AI đang chạy xong thì được chấm trước các việc khác. Hết giờ mà chưa tới lượt thì trả bài chưa chấm.
  const busy = new AiError("AI_TIMEOUT", "AI đang bận việc khác.");
  await inAiTurn({ ownerId: "", first: true, maxWait: { ms: GRADE_BUDGET_MS, error: () => busy } }, async () => {
    for (const i of waiting) {
      const left = deadline - Date.now();
      if (left < 1000) break;
      const { question, answer } = items[i];
      // AI hay lấy ý của đáp án mẫu gán cho câu trả lời trống ý, nên loại các câu này trước khi hỏi AI.
      if (saysNothing(answer!.text!, question.acceptedAnswers?.[0] ?? "")) {
        Object.assign(results[i], { isCorrect: false, gradedBy: "auto", feedback: "Câu trả lời chưa nêu ý nào về bài học." });
        continue;
      }
      try {
        const grade = await gradeShortAnswer(question.question ?? "", question.acceptedAnswers?.[0] ?? "", answer!.text!, left);
        Object.assign(results[i], grade, { gradedBy: "ai" });
      } catch (error) {
        if (!(error instanceof AiError)) throw error;
        // AI trả sai định dạng thì bỏ qua câu này; AI tắt hoặc quá giờ thì dừng luôn.
        if (error.code !== "AI_INVALID_OUTPUT") break;
      }
    }
  }).catch((error) => {
    // Bị dừng vì chờ lâu: các câu chưa chấm giữ nguyên gradedBy = "none".
    if (error !== busy) throw error;
  });
  return results;
}

/** Một câu trả lời đã lưu là đúng hay sai. Lần làm cũ chưa lưu isCorrect thì so với đáp án hiện tại. */
export const storedCorrect = (
  answer: { selectedKey?: string | null; isCorrect?: boolean | null },
  question: { correctKey?: string | null },
) => answer.isCorrect ?? (!!answer.selectedKey && answer.selectedKey === question.correctKey);
