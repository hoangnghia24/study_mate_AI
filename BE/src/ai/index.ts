/**
 * Module AI (mục 7): backend chỉ gọi summarizeNote và generateQuiz.
 * Gọi Ollama local qua HTTP với structured output (format = JSON schema).
 */
import { config } from "../config.js";
import { mathRule, parseAiJson } from "../utils/mathText.js";
import { cleanChoice } from "./choiceText.js";
import { aiSignal, hasTurn, inAiTurn } from "./queue.js";
import { locateQuote } from "./quote.js";
import { avoidText, cleanTopic, type QuizFocus, topicListSchema, topicRule, topicSchema } from "./topics.js";

export type AiErrorCode = "AI_INVALID_OUTPUT" | "AI_UNAVAILABLE" | "AI_TIMEOUT";

export class AiError extends Error {
  constructor(public code: AiErrorCode, message: string) {
    super(message);
  }
}

/** choice: trắc nghiệm 4 lựa chọn; truefalse: đúng/sai; fill: điền từ; short: trả lời ngắn. */
export const QUESTION_TYPES = ["choice", "truefalse", "fill", "short"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export type QuizQuestion = {
  /** Không có = trắc nghiệm. */
  type?: QuestionType;
  topic?: string;
  question: string;
  options: { key: string; text: string }[];
  /** Chỉ có ở câu chọn đáp án (choice, truefalse). */
  correctKey?: string;
  /** Chỉ có ở câu gõ chữ (fill, short): đáp án mẫu đứng đầu, sau đó là các cách viết khác được chấp nhận. */
  acceptedAnswers?: string[];
  explanation: string;
  /** Câu trong ghi chú chứa đáp án (đã dò thấy trong ghi chú), null nếu không dò thấy. */
  quote?: string | null;
};

const KEYS = ["A", "B", "C", "D"];

/** Mỗi lần gọi AI cho PDF được chờ lâu hơn (chạy nền, không giữ request của trình duyệt). */
const PDF_TIMEOUT_MS = 300_000;
/** Mỗi lượt tạo tối đa 10 câu quiz có thể mất hơn 1 phút trên máy yếu. */
export const QUIZ_TIMEOUT_MS = 180_000;

const summarySchema = {
  type: "object",
  properties: {
    points: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 7 },
  },
  required: ["points"],
};

/** Người dùng chọn số câu quiz trong khoảng này (mặc định 5). */
export const QUIZ_MIN_QUESTIONS = 1;
export const QUIZ_MAX_QUESTIONS = 100;
/** Mỗi lần gọi AI tạo tối đa 10 câu: quiz dài được tạo thành nhiều lượt để JSON không bị cắt. */
export const QUIZ_BATCH = 10;

const quizSchema = (count: number, focus?: QuizFocus) => ({
  type: "object",
  properties: {
    ...topicListSchema(focus),
    questions: {
      type: "array",
      minItems: count,
      maxItems: count,
      items: {
        type: "object",
        properties: {
          // Đứng đầu để AI chọn câu nguồn trước rồi mới đặt câu hỏi về câu đó.
          quote: { type: "string" },
          topic: topicSchema(focus),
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
        required: ["quote", "topic", "question", "options", "correctKey", "explanation"],
      },
    },
  },
  required: [...Object.keys(topicListSchema(focus)), "questions"],
});

const keyPointsSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    points: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 15 },
  },
  required: ["title", "points"],
};

/**
 * Gửi một request tới Ollama, đổi lỗi mạng / quá giờ / HTTP thành AiError.
 * Mọi lần gọi đều nằm trong một lượt của hàng đợi chung; nơi gọi chưa xếp hàng thì xếp ở đây, nên không bao giờ có hai lần gọi cùng lúc.
 */
async function ollamaPost(path: string, model: string, body: object, timeoutMs: number): Promise<unknown> {
  if (!hasTurn()) return inAiTurn({ ownerId: "" }, () => ollamaPost(path, model, body, timeoutMs));
  const turn = aiSignal()!;
  turn.throwIfAborted();
  // Tính giờ từ đây, tức là từ lúc tới lượt.
  const signal = AbortSignal.any([turn, AbortSignal.timeout(timeoutMs)]);
  let response: Response;
  let text: string;
  try {
    response = await fetch(new URL(path, config.ollamaBaseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({ model, ...body }),
    });
    text = await response.text();
  } catch (error) {
    turn.throwIfAborted();
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new AiError("AI_TIMEOUT", `Mô hình local không trả lời trong ${timeoutMs / 1000} giây.`);
    }
    throw new AiError("AI_UNAVAILABLE", "Không kết nối được Ollama local.");
  }
  if (!response.ok) {
    throw new AiError("AI_UNAVAILABLE", `Ollama trả về HTTP ${response.status}. Kiểm tra model ${model} đã tải chưa.`);
  }
  aiSignal(); // vừa có kết quả: tính lại thời gian đứng yên
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("AI_INVALID_OUTPUT", "Ollama trả về dữ liệu không đọc được.");
  }
}

export async function callOllama(
  system: string,
  content: string,
  format: object,
  numCtx?: number,
  timeoutMs = 120_000,
  images?: string[],
): Promise<unknown> {
  const body = (await ollamaPost(
    "/api/chat",
    config.ollamaModel,
    {
      stream: false,
      // Tắt chế độ "thinking" của model như qwen3.x: nhanh hơn và JSON ổn định hơn.
      think: false,
      format,
      // num_ctx lớn hơn khi đọc PDF dài, để model không bị cắt mất nội dung.
      options: { temperature: 0.4, ...(numCtx && { num_ctx: numCtx }) },
      messages: [
        { role: "system", content: system + mathRule(content) },
        { role: "user", content, ...(images && { images }) },
      ],
    },
    timeoutMs,
  )) as { message?: { content?: string } };
  try {
    return parseAiJson(body.message?.content ?? "");
  } catch {
    return null;
  }
}

/** Gọi AI, kiểm tra kết quả; sai định dạng thì thử lại 1 lần (mục 7.4). */
export async function withRetry<T>(run: () => Promise<unknown>, validate: (raw: unknown) => T | null): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = validate(await run());
    if (result) return result;
  }
  throw new AiError("AI_INVALID_OUTPUT", "Mô hình trả về sai định dạng sau khi thử lại.");
}

export const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export function validateSummary(raw: unknown): string[] | null {
  const points = (raw as { points?: unknown })?.points;
  if (!Array.isArray(points) || points.length < 3 || points.length > 7) return null;
  if (!points.every(isText)) return null;
  return points.map((p: string) => p.trim());
}

/**
 * Kiểm tra quiz: cần ít nhất `count` câu hợp lệ (thừa thì lấy `count` câu đầu),
 * mỗi câu 4 lựa chọn A–D, không trùng câu hỏi.
 * Đúng định dạng nhưng câu hỏng (lựa chọn trùng nhau, giải thích nói đáp án khác) thì chỉ bỏ câu đó,
 * nên kết quả có thể ít hơn `count`; nơi gọi sẽ xin thêm câu bù.
 */
export function validateQuiz(raw: unknown, count = 5, focus?: QuizFocus): QuizQuestion[] | null {
  const questions = (raw as { questions?: unknown })?.questions;
  if (!Array.isArray(questions) || questions.length < count) return null;
  const picked = (questions as QuizQuestion[]).slice(0, count);
  const seen = new Set<string>();
  for (const q of picked) {
    if (!isText(q?.question) || seen.has(q.question.trim().toLowerCase())) return null;
    seen.add(q.question.trim().toLowerCase());
    if (!Array.isArray(q.options) || q.options.length !== 4) return null;
    const keys = q.options.map((o) => o?.key).join("");
    if (keys !== "ABCD" || !q.options.every((o) => isText(o.text))) return null;
    if (!KEYS.includes(q.correctKey ?? "") || !isText(q.explanation)) return null;
  }
  const good = picked.map(cleanChoice).filter((q) => q !== null);
  return good.length ? good.map((q) => ({ ...q, type: "choice" as const, topic: cleanTopic(q.topic, focus) })) : null;
}

/** Ghi chú tới 20.000 ký tự: cần ngữ cảnh lớn hơn mặc định 4096 token của Ollama, nếu không JSON bị cắt. */
export const NOTE_CTX = 16384;

/**
 * Model hay trả lời tiếng Việt cho ghi chú tiếng Anh vì prompt viết bằng tiếng Việt (AI-06).
 * Nên đoán ngôn ngữ bằng code: nhiều chữ có dấu tiếng Việt thì là tiếng Việt, ngược lại là tiếng Anh.
 */
export function isVietnamese(text: string): boolean {
  const vietnamese = text.match(/[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/gi) ?? [];
  return vietnamese.length > text.length / 50;
}

export function languageRule(text: string): string {
  return isVietnamese(text)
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

/**
 * Quiz lớn: chia ghi chú dài thành `parts` đoạn (theo dòng, mỗi đoạn ~1.000 ký tự trở lên),
 * mỗi lượt AI hỏi về một đoạn khác nhau. Thử thật: đưa cả ghi chú mỗi lượt thì AI hết ý sau ~30 câu
 * và hỏi lặp lại, kể cả với ghi chú 12.000 ký tự. Ghi chú ngắn thì giữ nguyên 1 đoạn.
 */
export function splitForQuiz(content: string, parts: number): string[] {
  const k = Math.min(parts, Math.floor(content.length / 1000));
  if (k <= 1) return [content];
  const lines = content.split("\n");
  const target = content.length / k;
  const sections: string[] = [];
  let current = "";
  for (const line of lines) {
    current += (current ? "\n" : "") + line;
    if (current.length >= target && sections.length < k - 1) {
      sections.push(current);
      current = "";
    }
  }
  if (current.trim()) sections.push(current);
  return sections;
}

/** Bắt AI chọn câu nguồn trước khi đặt câu hỏi, dùng chung cho mọi dạng câu. Nối tiếp bằng "rồi ...". */
export const QUOTE_FIRST_RULE =
  "Với mỗi câu, trước hết chép nguyên văn vào quote một câu trong ghi chú (không sửa chữ, không dịch; nếu là bảng thì chép cả hàng có số liệu), ";

/**
 * Tạo quiz `count` câu (mặc định 5). Quá 10 câu thì chia nhiều lượt, lượt sau tránh trùng câu đã có.
 * `onProgress(số câu đã có)` được gọi sau mỗi lượt, để job chạy nền báo tiến độ.
 * `allowFewer`: ghi chú ngắn không đủ ý cho nhiều câu khác nhau (AI hỏi lặp lại), thì dừng sớm và
 * trả về số câu đã có (ít nhất 5) thay vì báo lỗi sau vài phút chờ. Dùng cho quiz lớn chạy nền.
 * Câu có câu trích dò thấy trong ghi chú được lấy trước. Câu không dò thấy để dự phòng (`unverified`):
 * AI được gọi thêm một lượt để thay, vẫn thiếu thì dùng câu dự phòng với quote = null để người học biết mà kiểm tra.
 */
export async function generateQuiz(
  content: string,
  count = 5,
  onProgress?: (done: number) => void,
  allowFewer = false,
  focus: QuizFocus = {},
) {
  const questions: QuizQuestion[] = [];
  const unverified: QuizQuestion[] = [];
  const seen = new Set([...(focus.avoid ?? []), ...(focus.missed ?? [])].map((q) => q.trim().toLowerCase()));
  // Đã đủ câu nhưng còn câu chưa dò thấy câu trích: chỉ gọi thêm một lượt, vì mỗi lượt có thể mất hơn 1 phút.
  let replaced = false;
  // Có câu hỏng bị bỏ (lựa chọn trùng nhau...): thà trả quiz thiếu vài câu còn hơn báo lỗi hoặc giữ câu hỏng.
  let droppedBad = false;
  // Thêm vài lượt dự phòng nếu AI trả câu trùng với lượt trước.
  const maxRounds = Math.ceil(count / QUIZ_BATCH) + 3;
  // Số lượt liên tiếp gần như không thêm được câu mới (AI đã hết ý để hỏi).
  let staleRounds = 0;
  // Quiz theo phần yếu cần cả ghi chú vì không biết chủ đề nằm ở đoạn nào.
  const sections = focus.topics?.length ? [content] : splitForQuiz(content, Math.ceil(count / QUIZ_BATCH));
  for (let round = 0; round < maxRounds && questions.length < count && staleRounds < 2; round++) {
    const have = questions.length + unverified.length;
    if (have >= count) {
      if (replaced) break;
      replaced = true;
    }
    const need = Math.min(QUIZ_BATCH, count - (have >= count ? questions.length : have));
    // Lượt bù chỉ xin 1 câu thì AI hay hỏi lại đúng câu đã có, nên xin dư rồi lấy câu mới.
    const ask = round === 0 ? need : Math.max(need, 3);
    const avoid = avoidText([...questions, ...unverified].map((q) => q.question), focus);
    const batch = await withRetry(
      () =>
        callOllama(
          `Bạn tạo đúng ${ask} câu hỏi trắc nghiệm từ ghi chú học tập. Chỉ dùng nội dung ghi chú. ` +
            (focus.topics?.length ? "" : "Câu hỏi bao quát nhiều phần khác nhau của ghi chú. ") +
            QUOTE_FIRST_RULE +
            "rồi đặt câu hỏi mà câu đó trả lời được. " +
            topicRule(focus) +
            "Mỗi câu có đúng 4 lựa chọn với key A, B, C, D và chỉ đúng một lựa chọn đúng; correctKey là key của lựa chọn đó. " +
            "Bốn lựa chọn phải khác nhau, text không ghi kèm chữ cái và không viết kiểu \"cả A và B\". " +
            "Không dùng câu hỏi phủ định dạng \"KHÔNG\" hay \"NOT\". " +
            "Phương án sai hợp lý nhưng rõ ràng sai. Không lộ đáp án trong câu hỏi, không trùng câu hỏi. " +
            "explanation dài 1-2 câu, giải thích bằng nội dung, không nhắc tới chữ cái A, B, C, D. " +
            languageRule(content),
          sections[round % sections.length] + avoid,
          quizSchema(ask, focus),
          NOTE_CTX,
          QUIZ_TIMEOUT_MS,
        ),
      (raw) => validateQuiz(raw, ask, focus),
    ).catch((error) => {
      // Lượt gọi thêm bị lỗi thì vẫn trả quiz đang có.
      if (have >= count) return null;
      // Lượt bù toàn câu hỏng: giữ các câu tốt đã có, cuối hàm sẽ xét còn đủ để trả về không.
      if (have > 0 && error instanceof AiError && error.code === "AI_INVALID_OUTPUT") {
        droppedBad = true;
        return null;
      }
      throw error;
    });
    if (!batch) break;
    if (batch.length < ask) droppedBad = true;
    for (const q of batch) {
      const key = q.question.trim().toLowerCase();
      if (seen.has(key) || questions.length >= count) continue;
      seen.add(key);
      const quote = locateQuote(content, q.quote);
      (quote ? questions : unverified).push({ ...q, quote });
    }
    const added = questions.length + unverified.length - have;
    staleRounds = added < Math.min(3, need) ? staleRounds + 1 : 0;
    onProgress?.(Math.min(count, questions.length + unverified.length));
  }
  questions.push(...unverified.slice(0, count - questions.length));
  const enough = (allowFewer && questions.length >= 5) || (droppedBad && questions.length >= Math.ceil(count / 2));
  if (questions.length < count && !enough) {
    throw new AiError("AI_INVALID_OUTPUT", "AI không tạo đủ câu hỏi khác nhau. Hãy giảm số câu hoặc thử lại.");
  }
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
        "Bạn là trợ lý học tập. Đọc tài liệu sau và rút ra kiến thức quan trọng. " +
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
        `Bạn là trợ lý học tập. Đây là phần ${part}/${totalParts} của một tài liệu dài. ` +
          "Chỉ dùng nội dung phần này, không thêm kiến thức ngoài. " +
          "Trả về JSON {\"points\": [...]} gồm 3 đến 6 ý chính quan trọng nhất, mỗi ý 1-2 câu đầy đủ. " +
          languageRule(text),
        text,
        partPointsSchema,
        NOTE_CTX,
        PDF_TIMEOUT_MS,
      ),
    validatePartPoints,
  );
}

const listParts = (parts: string[][], label: string) =>
  parts.map((points, i) => `${label} ${i + 1}:\n${points.map((p) => `- ${p}`).join("\n")}`).join("\n\n");

/** Sách/giáo trình rất dài: gộp ý chính của vài phần liền nhau thành ý chính của một chương (reduce tầng giữa). */
export async function mergeSectionPoints(parts: string[][]) {
  const input = listParts(parts, "Đoạn");
  return withRetry(
    () =>
      callOllama(
        "Bạn là trợ lý học tập. Dưới đây là ý chính của các đoạn liền nhau trong một chương của tài liệu dài. " +
          "Gộp lại thành ý chính của cả chương: bỏ ý trùng lặp, giữ định nghĩa, công thức, ví dụ quan trọng. " +
          "Trả về JSON {\"points\": [...]} gồm 4 đến 8 ý, mỗi ý 1-2 câu, theo thứ tự trong tài liệu. " +
          languageRule(input),
        input,
        partPointsSchema,
        NOTE_CTX,
        PDF_TIMEOUT_MS,
      ),
    validatePartPoints,
  );
}

/** PDF dài: gộp ý chính của các phần thành tiêu đề + ý chính cho cả tài liệu (bước "reduce"). */
export async function mergeKeyPoints(parts: string[][]) {
  const input = listParts(parts, "Phần");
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
        NOTE_CTX,
        PDF_TIMEOUT_MS,
      ),
    validateKeyPoints,
  );
  return { ...result, model: config.ollamaModel };
}

/* ---------- Thẻ ghi nhớ (flashcard) ---------- */

export type Flashcard = { front: string; back: string };
export const FLASHCARD_COUNT = 10;

const flashcardSchema = (count: number) => ({
  type: "object",
  properties: {
    cards: {
      type: "array",
      minItems: count,
      maxItems: count,
      items: {
        type: "object",
        properties: { front: { type: "string" }, back: { type: "string" } },
        required: ["front", "back"],
      },
    },
  },
  required: ["cards"],
});

/** Cần ít nhất `count` thẻ, mặt trước/mặt sau không rỗng, mặt trước không trùng nhau. */
export function validateFlashcards(raw: unknown, count = FLASHCARD_COUNT): Flashcard[] | null {
  const cards = (raw as { cards?: unknown })?.cards;
  if (!Array.isArray(cards) || cards.length < count) return null;
  const picked = (cards as Flashcard[]).slice(0, count);
  const seen = new Set<string>();
  for (const c of picked) {
    if (!isText(c?.front) || !isText(c?.back)) return null;
    const key = c.front.trim().toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
  }
  return picked.map((c) => ({ front: c.front.trim().slice(0, 300), back: c.back.trim().slice(0, 600) }));
}

/** Tạo bộ thẻ ghi nhớ: mặt trước là khái niệm/câu hỏi ngắn, mặt sau là định nghĩa/câu trả lời. */
export async function generateFlashcards(content: string, count = FLASHCARD_COUNT) {
  const cards = await withRetry(
    () =>
      callOllama(
        `Bạn tạo đúng ${count} thẻ ghi nhớ (flashcard) từ ghi chú học tập. Chỉ dùng nội dung ghi chú. ` +
          "Mỗi thẻ có front là một khái niệm, thuật ngữ hoặc câu hỏi ngắn (dưới 15 từ) và back là định nghĩa " +
          "hoặc câu trả lời ngắn gọn 1-2 câu. Các thẻ bao quát nhiều phần khác nhau của ghi chú, không trùng nhau. " +
          languageRule(content),
        content,
        flashcardSchema(count),
        NOTE_CTX,
        QUIZ_TIMEOUT_MS,
      ),
    (raw) => validateFlashcards(raw, count),
  );
  return { cards, model: config.ollamaModel };
}

/* ---------- Hỏi đáp về ghi chú ---------- */

const answerSchema = {
  type: "object",
  properties: {
    // Bắt buộc có câu trích: để tùy ý thì model nhỏ hay bỏ trống. Câu ngoài lề thì found = false và câu trích bị bỏ.
    quotes: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 },
    answer: { type: "string" },
    found: { type: "boolean" },
  },
  required: ["quotes", "answer", "found"],
};

export function validateAnswer(raw: unknown): { answer: string; found: boolean } | null {
  const { answer, found } = (raw ?? {}) as { answer?: unknown; found?: unknown };
  if (!isText(answer) || typeof found !== "boolean") return null;
  return { answer: answer.trim().slice(0, 2000), found };
}

const QUOTE_RULE =
  "Trước hết chép nguyên văn vào quotes câu trong ghi chú trực tiếp chứa câu trả lời (thường 1 câu, tối đa 3, không sửa chữ, không dịch; " +
  "nếu là bảng thì chép cả hàng có số liệu), rồi mới viết answer. ";

/** Các câu trích có thật trong ghi chú, bỏ câu trùng. `texts` là chữ của từng ghi chú, `note` là vị trí trong đó. */
export function locateQuotes(texts: string[], raw: unknown): { note: number; text: string }[] {
  const quotes = (raw as { quotes?: unknown } | null)?.quotes;
  const result: { note: number; text: string }[] = [];
  for (const quote of Array.isArray(quotes) ? quotes.slice(0, 3) : []) {
    for (let note = 0; note < texts.length; note++) {
      const text = locateQuote(texts[note], quote);
      if (!text) continue;
      if (!result.some((r) => r.text === text)) result.push({ note, text });
      break;
    }
  }
  return result;
}

/** Ghi chú ít khi viết sẵn câu so sánh, nên AI hay báo "không đề cập" dù có đủ thông tin về từng phần. */
const COMBINE_RULE =
  "Câu hỏi so sánh hoặc tổng hợp: nếu có thông tin về từng phần được hỏi thì ghép lại để trả lời, found = true, dù không có câu so sánh viết sẵn. ";

/**
 * Trả lời câu hỏi của người học CHỈ dựa trên ghi chú. Nếu ghi chú không có thông tin thì found = false
 * và nói rõ là ghi chú không đề cập, thay vì bịa câu trả lời.
 */
export async function answerQuestion(content: string, question: string) {
  const result = await withRetry(
    () =>
      callOllama(
        "Bạn là trợ lý học tập. Trả lời câu hỏi của người học CHỈ dựa vào ghi chú được cung cấp, không dùng kiến thức ngoài. " +
          "Trả về JSON {\"quotes\": [\"...\"], \"answer\": \"...\", \"found\": true/false}. " +
          QUOTE_RULE +
          "answer ngắn gọn, rõ ràng, tối đa 5 câu. " +
          COMBINE_RULE +
          "Nếu ghi chú không có thông tin để trả lời thì found = false và answer nói rằng ghi chú không đề cập nội dung này. " +
          languageRule(question + "\n" + content),
        `GHI CHÚ:\n${content}\n\nCÂU HỎI: ${question}`,
        answerSchema,
        NOTE_CTX,
      ),
    (raw) => {
      const answer = validateAnswer(raw);
      return answer && { ...answer, quotes: answer.found ? locateQuotes([content], raw).map((q) => q.text) : [] };
    },
  );
  return { ...result, model: config.ollamaModel };
}

/* ---------- Hỏi đáp trên cả môn học ---------- */

const EMBED_BATCH = 32;

/** Đổi các đoạn chữ thành vector ngữ nghĩa bằng model embedding trên máy. */
export async function embed(texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const input = texts.slice(i, i + EMBED_BATCH);
    const body = (await ollamaPost("/api/embed", config.ollamaEmbedModel, { input }, QUIZ_TIMEOUT_MS)) as { embeddings?: number[][] };
    if (body.embeddings?.length !== input.length) throw new AiError("AI_INVALID_OUTPUT", "Model embedding trả về sai số lượng vector.");
    vectors.push(...body.embeddings);
  }
  return vectors;
}

const subjectAnswerSchema = {
  type: "object",
  properties: { ...answerSchema.properties, notes: { type: "array", items: { type: "integer" } } },
  required: ["answer", "found", "notes"],
};

/**
 * Trả lời dựa trên các đoạn lấy từ nhiều ghi chú; `notes` là số thứ tự các ghi chú AI đã dùng,
 * kể cả ghi chú có câu được trích mà AI quên kể tên.
 */
export async function answerFromNotes(notes: { title: string; text: string }[], question: string) {
  const content = notes.map((n, i) => `[GHI CHÚ ${i + 1}: ${n.title}]\n${n.text}`).join("\n\n");
  const result = await withRetry(
    () =>
      callOllama(
        "Bạn là trợ lý học tập. Trả lời câu hỏi của người học CHỈ dựa vào các đoạn trích từ nhiều ghi chú được đánh số, " +
          "không dùng kiến thức ngoài. Trả về JSON {\"quotes\": [\"...\"], \"answer\": \"...\", \"found\": true/false, \"notes\": [số]}. " +
          QUOTE_RULE +
          "answer rõ ràng, tối đa 8 câu. notes là số thứ tự các ghi chú có thông tin bạn đã dùng. " +
          COMBINE_RULE +
          "Nếu các đoạn không có thông tin để trả lời thì found = false, notes = [] và answer nói rằng các ghi chú không đề cập nội dung này. " +
          languageRule(question + "\n" + content),
        `${content}\n\nCÂU HỎI: ${question}`,
        subjectAnswerSchema,
        NOTE_CTX,
      ),
    (raw) => {
      const answer = validateAnswer(raw);
      if (!answer) return null;
      const named = (raw as { notes?: unknown }).notes;
      const quotes = answer.found ? locateQuotes(notes.map((n) => n.text), raw) : [];
      const isUsed = (i: number) => (Array.isArray(named) && named.includes(i + 1)) || quotes.some((q) => q.note === i);
      return { ...answer, quotes, notes: notes.map((_, i) => i).filter(isUsed) };
    },
  );
  return { ...result, model: config.ollamaModel };
}

/* ---------- Đọc chữ trong ảnh (PDF scan) ---------- */

/** Model đang dùng có đọc được ảnh không. */
export async function canReadImages() {
  const info = (await ollamaPost("/api/show", config.ollamaModel, {}, 30_000)) as { capabilities?: string[] };
  return info.capabilities?.includes("vision") ?? false;
}

/** Chép lại chữ trong ảnh một trang tài liệu (base64). Trang không có chữ thì trả chuỗi rỗng. */
export async function readImageText(imageBase64: string) {
  const result = await withRetry(
    () =>
      callOllama(
        "Bạn là công cụ OCR. Chép lại nguyên văn toàn bộ chữ trong ảnh, giữ xuống dòng, không dịch, không thêm nhận xét. " +
          "Ảnh không có chữ thì text là chuỗi rỗng. Trả về JSON {\"text\": \"...\"}.",
        "Chép lại chữ trong trang tài liệu này.",
        { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
        NOTE_CTX,
        PDF_TIMEOUT_MS,
        [imageBase64],
      ),
    (raw) => {
      const text = (raw as { text?: unknown } | null)?.text;
      return typeof text === "string" ? { text: text.trim() } : null;
    },
  );
  return result.text;
}
