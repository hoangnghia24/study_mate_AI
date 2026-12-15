/**
 * Module AI (mục 7): backend chỉ gọi summarizeNote và generateQuiz.
 * Gọi Ollama local qua HTTP với structured output (format = JSON schema).
 */
import { config } from "../config.js";

export type AiErrorCode = "AI_INVALID_OUTPUT" | "AI_UNAVAILABLE" | "AI_TIMEOUT";

export class AiError extends Error {
  constructor(public code: AiErrorCode, message: string) {
    super(message);
  }
}

export type QuizQuestion = {
  question: string;
  options: { key: string; text: string }[];
  correctKey: string;
  explanation: string;
};

const KEYS = ["A", "B", "C", "D"];

/** Mỗi lần gọi AI cho PDF được chờ lâu hơn (chạy nền, không giữ request của trình duyệt). */
const PDF_TIMEOUT_MS = 300_000;

const summarySchema = {
  type: "object",
  properties: {
    points: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 7 },
  },
  required: ["points"],
};

const quizSchema = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      minItems: 5,
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: {
            type: "array",
            minItems: 4,
            maxItems: 4,
            items: {
              type: "object",
              properties: { key: { type: "string", enum: KEYS }, text: { type: "string" } },
              required: ["key", "text"],
            },
          },
          correctKey: { type: "string", enum: KEYS },
          explanation: { type: "string" },
        },
        required: ["question", "options", "correctKey", "explanation"],
      },
    },
  },
  required: ["questions"],
};

const keyPointsSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    points: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 15 },
  },
  required: ["title", "points"],
};

async function callOllama(
  system: string,
  content: string,
  format: object,
  numCtx?: number,
  timeoutMs = 120_000,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(new URL("/api/chat", config.ollamaBaseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        // Tắt chế độ "thinking" của model như qwen3.x: nhanh hơn và JSON ổn định hơn.
        think: false,
        format,
        // num_ctx lớn hơn khi đọc PDF dài, để model không bị cắt mất nội dung.
        options: { temperature: 0.4, ...(numCtx && { num_ctx: numCtx }) },
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
      }),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new AiError("AI_TIMEOUT", `Mô hình local không trả lời trong ${timeoutMs / 1000} giây.`);
    }
    throw new AiError("AI_UNAVAILABLE", "Không kết nối được Ollama local.");
  }
  if (!response.ok) {
    throw new AiError("AI_UNAVAILABLE", `Ollama trả về HTTP ${response.status}. Kiểm tra model đã tải chưa.`);
  }
  const body = (await response.json()) as { message?: { content?: string } };
  try {
    return JSON.parse(body.message?.content ?? "");
  } catch {
    return null;
  }
}

/** Gọi AI, kiểm tra kết quả; sai định dạng thì thử lại 1 lần (mục 7.4). */
async function withRetry<T>(run: () => Promise<unknown>, validate: (raw: unknown) => T | null): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = validate(await run());
    if (result) return result;
  }
  throw new AiError("AI_INVALID_OUTPUT", "Mô hình trả về sai định dạng sau khi thử lại.");
}

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export function validateSummary(raw: unknown): string[] | null {
  const points = (raw as { points?: unknown })?.points;
  if (!Array.isArray(points) || points.length < 3 || points.length > 7) return null;
  if (!points.every(isText)) return null;
  return points.map((p: string) => p.trim());
}

export function validateQuiz(raw: unknown): QuizQuestion[] | null {
  const questions = (raw as { questions?: unknown })?.questions;
  if (!Array.isArray(questions) || questions.length !== 5) return null;
  const seen = new Set<string>();
  for (const q of questions as QuizQuestion[]) {
    if (!isText(q?.question) || seen.has(q.question.trim().toLowerCase())) return null;
    seen.add(q.question.trim().toLowerCase());
    if (!Array.isArray(q.options) || q.options.length !== 4) return null;
    const keys = q.options.map((o) => o?.key).join("");
    if (keys !== "ABCD" || !q.options.every((o) => isText(o.text))) return null;
    if (!KEYS.includes(q.correctKey) || !isText(q.explanation)) return null;
  }
  return questions as QuizQuestion[];
}

/** Ghi chú tới 20.000 ký tự: cần ngữ cảnh lớn hơn mặc định 4096 token của Ollama, nếu không JSON bị cắt. */
const NOTE_CTX = 16384;

/**
 * Model hay trả lời tiếng Việt cho ghi chú tiếng Anh vì prompt viết bằng tiếng Việt (AI-06).
 * Nên đoán ngôn ngữ bằng code: nhiều chữ có dấu tiếng Việt thì là tiếng Việt, ngược lại là tiếng Anh.
 */
export function languageRule(text: string): string {
  const vietnamese = text.match(/[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/gi) ?? [];
  return vietnamese.length > text.length / 50
    ? "Viết toàn bộ bằng tiếng Việt."
    : "The text is in English: write every field of the JSON in English, not Vietnamese.";
}

/** Model hay đặt đáp án đúng ở B/C (AI-06: B 20/45 câu, D 3/45). Xáo lại thứ tự lựa chọn bằng code. */
export function shuffleOptions(q: QuizQuestion): QuizQuestion {
  const shuffled = [...q.options].sort(() => Math.random() - 0.5);
  const options = shuffled.map((o, i) => ({ key: KEYS[i], text: o.text }));
  const correctKey = KEYS[shuffled.findIndex((o) => o.key === q.correctKey)];
  return { ...q, options, correctKey };
}

export async function summarizeNote(content: string) {
  const points = await withRetry(
    () =>
      callOllama(
        "Bạn tóm tắt ghi chú học tập. Chỉ dùng nội dung ghi chú, không thêm kiến thức ngoài, không suy diễn thêm ngày tháng hay con số. " +
          "Trả về JSON {\"points\": [...]} gồm 3 đến 7 câu ngắn. " +
          languageRule(content),
        content,
        summarySchema,
        NOTE_CTX,
      ),
    validateSummary,
  );
  return { points, model: config.ollamaModel };
}

export async function generateQuiz(content: string) {
  const questions = await withRetry(
    () =>
      callOllama(
        "Bạn tạo đúng 5 câu hỏi trắc nghiệm từ ghi chú học tập. Chỉ dùng nội dung ghi chú. " +
          "Mỗi câu có đúng 4 lựa chọn với key A, B, C, D và chỉ đúng một lựa chọn đúng; correctKey là key của lựa chọn đó. " +
          "Không dùng câu hỏi phủ định dạng \"KHÔNG\" hay \"NOT\". " +
          "Phương án sai hợp lý nhưng rõ ràng sai. Không lộ đáp án trong câu hỏi, không trùng câu hỏi. " +
          "explanation dài 1-2 câu, giải thích bằng nội dung, không nhắc tới chữ cái A, B, C, D. " +
          languageRule(content),
        content,
        quizSchema,
        NOTE_CTX,
      ),
    validateQuiz,
  );
  return { questions: questions.map(shuffleOptions), model: config.ollamaModel };
}

export function validateKeyPoints(raw: unknown): { title: string; points: string[] } | null {
  const { title, points } = (raw ?? {}) as { title?: unknown; points?: unknown };
  if (!isText(title) || !Array.isArray(points) || points.length < 3 || points.length > 15) return null;
  if (!points.every(isText)) return null;
  return { title: title.trim().slice(0, 150), points: points.map((p: string) => p.trim()) };
}

/** Đọc văn bản trích từ PDF, trả về tiêu đề và các ý chính để lưu thành ghi chú. */
export async function extractKeyPoints(text: string) {
  const result = await withRetry(
    () =>
      callOllama(
        "Bạn là trợ lý học tập. Đọc tài liệu được trích từ file PDF và rút ra kiến thức quan trọng. " +
          "Chỉ dùng nội dung tài liệu, không thêm kiến thức ngoài. " +
          "Trả về JSON {\"title\": \"...\", \"points\": [...]}: title là tiêu đề ngắn cho tài liệu, " +
          "points gồm 5 đến 12 ý chính, mỗi ý 1-2 câu đầy đủ, rõ ràng, theo thứ tự trong tài liệu. " +
          languageRule(text),
        text,
        keyPointsSchema,
        16384,
        PDF_TIMEOUT_MS,
      ),
    validateKeyPoints,
  );
  return { ...result, model: config.ollamaModel };
}

const partPointsSchema = {
  type: "object",
  properties: { points: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 8 } },
  required: ["points"],
};

export function validatePartPoints(raw: unknown): string[] | null {
  const points = (raw as { points?: unknown })?.points;
  if (!Array.isArray(points) || points.length < 2 || points.length > 8) return null;
  if (!points.every(isText)) return null;
  return points.map((p: string) => p.trim());
}

/** PDF dài: rút ý chính của một phần tài liệu (bước "map"). */
export async function extractPartPoints(text: string, part: number, totalParts: number) {
  return withRetry(
    () =>
      callOllama(
        `Bạn là trợ lý học tập. Đây là phần ${part}/${totalParts} của một tài liệu dài trích từ file PDF. ` +
          "Chỉ dùng nội dung phần này, không thêm kiến thức ngoài. " +
          "Trả về JSON {\"points\": [...]} gồm 3 đến 6 ý chính quan trọng nhất, mỗi ý 1-2 câu đầy đủ. " +
          languageRule(text),
        text,
        partPointsSchema,
        8192,
        PDF_TIMEOUT_MS,
      ),
    validatePartPoints,
  );
}

/** PDF dài: gộp ý chính của các phần thành tiêu đề + ý chính cho cả tài liệu (bước "reduce"). */
export async function mergeKeyPoints(parts: string[][]) {
  const input = parts
    .map((points, i) => `Phần ${i + 1}:\n${points.map((p) => `- ${p}`).join("\n")}`)
    .join("\n\n");
  const result = await withRetry(
    () =>
      callOllama(
        "Bạn là trợ lý học tập. Dưới đây là các ý chính đã rút ra từ từng phần của một tài liệu dài. " +
          "Hãy gộp lại thành bức tranh tổng thể: bỏ ý trùng lặp, giữ kiến thức quan trọng nhất. " +
          "Trả về JSON {\"title\": \"...\", \"points\": [...]}: title là tiêu đề ngắn cho tài liệu, " +
          "points gồm 5 đến 12 ý chính, mỗi ý 1-2 câu, theo thứ tự trong tài liệu. " +
          languageRule(input),
        input,
        keyPointsSchema,
        8192,
        PDF_TIMEOUT_MS,
      ),
    validateKeyPoints,
  );
  return { ...result, model: config.ollamaModel };
}
