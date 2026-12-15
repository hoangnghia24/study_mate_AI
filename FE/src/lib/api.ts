// Gọi REST API của backend theo hợp đồng mục 2 (/api/v1, {"data"} / {"error"}).

export type Subject = { id: string; name: string; color: string };

export type AiSummary = { points: string[]; generatedAt: string; model: string };

export type Note = {
  id: string;
  title: string;
  content: string;
  subjectId: string;
  aiSummary: AiSummary | null;
  createdAt: string;
  updatedAt: string;
};

export type QuizOption = { key: string; text: string };

export type Quiz = {
  id: string;
  noteId: string;
  model: string;
  createdAt: string;
  questions: { id: string; question: string; options: QuizOption[] }[];
  attempts: { score: number; total: number; submittedAt: string }[];
};

export type SubmitResult = {
  quizId: string;
  score: number;
  total: number;
  submittedAt: string;
  results: {
    questionId: string;
    question: string;
    options: QuizOption[];
    selectedKey: string;
    correctKey: string;
    isCorrect: boolean;
    explanation: string;
  }[];
};

export type PdfImportJob = {
  id: string;
  fileName: string;
  status: "queued" | "reading" | "analyzing" | "done" | "failed";
  message: string;
  progress: number;
  noteId: string | null;
  error: { code: string; message: string } | null;
};

export type Stats = {
  totals: {
    subjects: number;
    notes: number;
    notesWithSummary: number;
    quizzes: number;
    attempts: number;
    averageScore: number | null;
  };
  bySubject: {
    subjectId: string;
    name: string;
    color: string;
    notes: number;
    quizzes: number;
    attempts: number;
    averageScore: number | null;
  }[];
  recentAttempts: { quizId: string; noteId: string; noteTitle: string; score: number; total: number; submittedAt: string }[];
};

export type ListMeta = { page: number; limit: number; total: number };

const baseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

// Thông báo thân thiện theo error.code (mục 2.2).
const messages: Record<string, string> = {
  NOT_FOUND: "Không tìm thấy dữ liệu.",
  SUBJECT_IN_USE: "Không thể xóa môn học đang có ghi chú.",
  NOTE_CONTENT_TOO_SHORT: "Nội dung ghi chú cần ít nhất 50 ký tự để dùng AI.",
  RATE_LIMITED: "Bạn gọi AI quá nhiều. Hãy thử lại sau 1 phút.",
  AI_INVALID_OUTPUT: "AI trả về kết quả không hợp lệ. Hãy thử lại.",
  AI_UNAVAILABLE: "AI chưa sẵn sàng (Ollama chưa chạy hoặc chưa tải model).",
  AI_TIMEOUT: "AI phản hồi quá 120 giây. Hãy thử lại.",
  PDF_NO_TEXT: "PDF không có đủ chữ để phân tích (có thể là file ảnh scan).",
  PDF_UNREADABLE: "Không đọc được file PDF (file hỏng hoặc có mật khẩu).",
  PDF_BUSY: "Máy chủ đang xử lý nhiều file PDF, hãy thử lại sau ít phút.",
  INTERNAL_ERROR: "Máy chủ gặp lỗi. Hãy thử lại sau.",
  NETWORK_ERROR: "Không kết nối được máy chủ.",
};

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details: Record<string, string> | null = null,
    cause?: unknown,
  ) {
    super(message, { cause });
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<{ data: T; meta?: ListMeta }> {
  // FormData (tải file) gửi nguyên, trình duyệt tự đặt Content-Type multipart.
  const isForm = options.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      method: options.method ?? "GET",
      headers: options.body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: isForm ? (options.body as FormData) : options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw new ApiError("ABORTED", "Đã hủy chờ.", null, error);
    throw new ApiError("NETWORK_ERROR", messages.NETWORK_ERROR);
  }
  if (response.status === 204) return { data: undefined as T };

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const code: string = json?.error?.code ?? "INTERNAL_ERROR";
    const message =
      code === "VALIDATION_ERROR" ? json.error.message : (messages[code] ?? json?.error?.message);
    throw new ApiError(code, message ?? messages.INTERNAL_ERROR, json?.error?.details ?? null);
  }
  return json;
}

export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : "Đã xảy ra lỗi.";

export const isAborted = (error: unknown) => error instanceof ApiError && error.code === "ABORTED";

/** Thông báo thân thiện cho mã lỗi trả về trong job nền (không qua HTTP lỗi). */
export const codeText = (code: string, fallback: string) =>
  code === "AI_TIMEOUT" ? fallback : (messages[code] ?? fallback);

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
