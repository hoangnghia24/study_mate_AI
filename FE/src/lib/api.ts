// Gọi REST API của backend theo hợp đồng mục 2 (/api/v1, {"data"} / {"error"}).

export type Subject = { id: string; name: string; color: string };

export type User = {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  locked: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Mật khẩu đặt từ trước không đạt yêu cầu hiện tại, cần nhắc đổi. */
  weakPassword: boolean;
  /** Đang bật xác thực hai bước. */
  twoFactor: boolean;
};

export type AuthResult = { token: string; user: User };

/** Đúng mật khẩu nhưng tài khoản bật xác thực hai bước: gửi challenge kèm mã tới /auth/login/2fa. */
export type SignInResult = AuthResult | { twoFactor: true; challenge: string };

/** Đăng ký: có tài khoản luôn, hoặc phải nhập mã gửi qua email (khi máy chủ gửi được email). */
export type SignUpResult = AuthResult | { verifyEmail: true; signupId: string };

/** Một thiết bị đang đăng nhập. */
export type LoginSession = { id: string; current: boolean; userAgent: string; ip: string; createdAt: string; lastSeenAt: string };

export type AiSummary = { points: string[]; generatedAt: string; model: string };

/** Tài liệu AI đã đọc để tạo ghi chú; url chỉ có với video YouTube và trang web. */
export type NoteSource = { kind: "pdf" | "docx" | "pptx" | "xlsx" | "youtube" | "web"; name: string; url: string | null };

export type Note = {
  id: string;
  title: string;
  content: string;
  subjectId: string;
  /** Môn của chủ ghi chú (người được chia sẻ không có môn này trong danh sách của mình). */
  subject: Subject | null;
  owner: { id: string; name: string };
  isOwner: boolean;
  /** Người được chia sẻ (chỉ có khi mình là chủ). */
  sharedWith: { id: string; name: string; email: string }[];
  fromPdf?: boolean;
  source?: NoteSource | null;
  aiSummary: AiSummary | null;
  createdAt: string;
  updatedAt: string;
  /** Có giá trị khi ghi chú đang ở thùng rác. */
  deletedAt?: string | null;
};

export type QuizOption = { key: string; text: string };

export const QUESTION_TYPES = ["choice", "truefalse", "fill", "short"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const TYPE_NAME: Record<QuestionType, string> = {
  choice: "Trắc nghiệm",
  truefalse: "Đúng/sai",
  fill: "Điền từ",
  short: "Trả lời ngắn",
};
/** Câu gõ chữ thay vì chọn đáp án. */
export const isTextType = (type: QuestionType) => type === "fill" || type === "short";
/** Số ký tự tối đa của câu trả lời gõ chữ (giống backend). */
export const ANSWER_MAX = 1000;

export type Quiz = {
  id: string;
  noteId: string;
  model: string;
  createdAt: string;
  /** Các chủ đề đã chọn nếu đây là quiz theo phần yếu. */
  focusTopics: string[];
  questions: { id: string; type: QuestionType; question: string; options: QuizOption[]; flagged: boolean }[];
  attempts: { score: number; total: number; submittedAt: string }[];
};

/** Câu hỏi kèm đáp án (trang sửa quiz, xuất file). */
export type FullQuestion = {
  id: string;
  type: QuestionType;
  topic: string;
  question: string;
  options: QuizOption[];
  /** null ở câu gõ chữ. */
  correctKey: string | null;
  /** Câu gõ chữ: đáp án mẫu đứng đầu, sau đó là các cách viết khác được chấp nhận. */
  acceptedAnswers: string[];
  explanation: string;
  /** Câu trong ghi chú chứa đáp án. null: AI không trích được câu có thật; không có: câu tạo trước tính năng này. */
  quote?: string | null;
  flagged: boolean;
};

/** auto: máy so chữ; ai: AI chấm; self: người học tự chấm lại; none: AI chưa chấm được, tạm tính sai; null: câu chọn đáp án. */
export type GradedBy = "auto" | "ai" | "self" | "none" | null;

/** Kết quả một câu: dùng cho quiz vừa nộp, xem lại lần làm cũ và bài thi thử. */
export type QuestionResult = {
  questionId: string;
  type: QuestionType;
  topic?: string;
  question: string;
  options: QuizOption[];
  /** null: bỏ trống (chỉ có ở bài thi thử), hoặc câu gõ chữ. */
  selectedKey: string | null;
  correctKey: string | null;
  /** Chữ người học đã gõ. */
  text: string | null;
  acceptedAnswers: string[];
  gradedBy: GradedBy;
  /** Nhận xét của AI ở câu trả lời ngắn. */
  feedback: string;
  isCorrect: boolean;
  explanation: string;
  /** Câu trong ghi chú chứa đáp án. null: AI không trích được câu có thật; không có: câu tạo trước tính năng này. */
  quote?: string | null;
  /** Câu hỏi đã được sửa sau lần làm này. */
  edited?: boolean;
  noteTitle?: string;
  /** Chỉ có ở bài thi thử (trộn câu từ nhiều ghi chú). */
  noteId?: string;
};

export type SubmitResult = {
  quizId: string;
  /** Vị trí của lần làm này trong lịch sử (đếm từ 0). */
  attemptIndex: number;
  score: number;
  total: number;
  submittedAt: string;
  results: QuestionResult[];
};

export type AttemptDetail = SubmitResult & { noteId: string; deletedQuestions: number };

export type ExamSource = { noteId: string; title: string; subjectId: string | null; questions: number };

/** Dòng trong lịch sử thi thử. */
export type ExamSummary = {
  id: string;
  minutes: number;
  startedAt: string;
  secondsLeft: number;
  submittedAt: string | null;
  /** Nộp sau khi đã hết giờ. */
  late: boolean;
  score: number | null;
  total: number;
  notes: string[];
};

/** Bài thi: chỉ có đáp án sau khi nộp. */
export type Exam = Omit<ExamSummary, "notes"> & {
  questions: ({ id: string; noteTitle: string; type: QuestionType; question: string; options: QuizOption[] } & Partial<
    Pick<QuestionResult, "selectedKey" | "correctKey" | "text" | "acceptedAnswers" | "gradedBy" | "feedback" | "isCorrect" | "explanation" | "quote" | "noteId">
  >)[];
};

/** Việc AI đang chờ, đang chạy hoặc vừa xong. Việc ngắn (tóm tắt, thẻ, hỏi đáp...) chỉ có ở đây khi phải chờ lâu. */
export type Job = {
  id: string;
  kind: "quiz" | "import" | "roadmap" | "explore" | "summary" | "flashcards" | "question" | "shortQuiz" | "topics";
  title: string;
  status: "running" | "done" | "failed";
  message: string;
  /** Số việc AI phải xong trước việc này; 0 = đang chạy hoặc đã xong. */
  ahead: number;
  progress: number;
  noteId: string | null;
  /** Có khi hỏi AI theo môn. */
  subjectId?: string | null;
  quizId: string | null;
  roadmapId?: string | null;
  /** Chỉ có ở việc nhập tài liệu. "extract": kết quả chờ người học xem, sửa rồi tự lưu. */
  mode?: "create" | "extract";
  /** Ghi chú đang sửa mà nội dung sẽ được chèn vào; null = ghi chú mới. */
  targetNoteId?: string | null;
  createdAt: string;
};

/** Ghi chú chọn được khi lập lộ trình; parts = số phần AI phải đọc. */
export type RoadmapSource = { noteId: string; title: string; subjectId: string | null; parts: number };

export type RoadmapSummary = {
  id: string;
  title: string;
  createdAt: string;
  stages: number;
  topics: number;
  done: number;
  /** YYYY-MM-DD; null nếu chưa đặt ngày thi. */
  examDate: string | null;
  daysLeft: number | null;
};

/** Một dòng trong danh sách lộ trình, kèm các ghi chú gốc. */
export type RoadmapListItem = RoadmapSummary & { noteIds: string[] };

export type RoadmapTopic = {
  id: string;
  title: string;
  points: string[];
  minutes: number;
  done: boolean;
  noteId: string | null;
  noteTitle: string | null;
};

export type RoadmapStage = {
  id: string;
  title: string;
  goal: string;
  topics: RoadmapTopic[];
  /** null: chưa tìm trên mạng; sources rỗng: không có trang phù hợp. */
  web: { searchedAt: string; sources: { title: string; url: string; points: string[] }[] } | null;
};

export type PlanTask = {
  id: string;
  date: string;
  kind: "study" | "review" | "mistakes" | "cards" | "exam";
  minutes: number;
  /** Tên chủ đề (study) hoặc tên chặng (review). */
  title: string | null;
  topicId: string | null;
  stageId: string | null;
  done: boolean;
};

export type Roadmap = Omit<RoadmapSummary, "stages"> & {
  /** Hôm nay theo giờ Việt Nam, YYYY-MM-DD. */
  today: string;
  /** Dịch vụ tìm kiếm máy chủ đang dùng; null = đang tắt. */
  searchProvider: string | null;
  notes: { id: string; title: string }[];
  stages: RoadmapStage[];
  plan: { examDate: string; weekdays: number[]; tasks: PlanTask[] } | null;
};

export type RoadmapToday = RoadmapSummary & { tasks: PlanTask[]; late: number };

/** Job lập lộ trình hoặc tìm hiểu thêm một chặng. */
export type RoadmapJob = {
  id: string;
  kind: "roadmap" | "explore";
  status: "running" | "done" | "failed";
  message: string;
  progress: number;
  roadmapId: string | null;
  stageId: string | null;
  error: { code: string; message: string } | null;
};

export type PdfImportJob = {
  id: string;
  fileName: string;
  status: "queued" | "reading" | "analyzing" | "done" | "failed";
  message: string;
  progress: number;
  noteId: string | null;
  /** Ba trường dưới có khi mode=extract và đã đọc xong: ý chính để chèn, tiêu đề AI gợi ý, nguồn tài liệu. */
  content: string | null;
  title: string | null;
  source: NoteSource | null;
  error: { code: string; message: string } | null;
};

/** Job tạo quiz lớn (trên 10 câu) chạy nền ở backend. */
export type QuizJob = {
  id: string;
  status: "running" | "done" | "failed";
  message: string;
  progress: number;
  count: number;
  /** Số câu thực tế (ít hơn count nếu ghi chú không đủ ý). */
  created: number;
  quizId: string | null;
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
    /** Số câu đang sai cần ôn lại. */
    mistakes: number;
    /** Số thẻ ghi nhớ tới ngày ôn. */
    dueCards: number;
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
  /** noteId, noteTitle là null khi ghi chú không còn được chia sẻ với bạn. */
  recentAttempts: { quizId: string; noteId: string | null; noteTitle: string | null; score: number; total: number; submittedAt: string }[];
  /** Điểm quiz gộp theo ngày (giờ Việt Nam) và môn trong 12 tuần gần nhất. */
  progress: { date: string; subjectId: string | null; score: number; total: number }[];
};

/** Bộ thẻ ghi nhớ AI của một ghi chú (riêng từng người). */
export type FlashcardDeck = {
  id: string;
  noteId: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  cards: Flashcard[];
};

/** Mức tự đánh giá khi ôn thẻ: Quên, Khó, Được, Dễ. */
export type Rating = "again" | "hard" | "good" | "easy";

/** Số ngày tới lần ôn kế tiếp nếu chọn từng mức (0 = ôn lại ngay). */
export type NextDays = Record<Rating, number>;

export type Flashcard = {
  id: string;
  front: string;
  back: string;
  known: boolean;
  /** Ngày ôn kế tiếp; null = thẻ mới, chưa ôn lần nào. */
  dueAt: string | null;
  /** Đã tới ngày ôn. */
  due: boolean;
  nextDays: NextDays;
};

export type DueCard = {
  id: string;
  noteId: string;
  noteTitle: string;
  front: string;
  back: string;
  dueAt: string | null;
  nextDays: NextDays;
};

/** Một câu hỏi người học hỏi AI về ghi chú hoặc cả môn học. */
export type AiQuestion = {
  id: string;
  question: string;
  answer: string;
  /** false nếu ghi chú không có thông tin để trả lời. */
  found: boolean;
  /** Các ghi chú AI đã dùng (chỉ có khi hỏi theo môn). */
  sources?: { noteId: string; title: string }[];
  /** Các câu trong ghi chú mà câu trả lời dựa vào (đã dò thấy thật). Không có: câu hỏi cũ. */
  quotes?: { noteId: string; text: string }[];
  createdAt: string;
};

/** Câu đang sai cần ôn lại (không kèm đáp án đúng). */
export type Mistake = {
  questionId: string;
  quizId: string;
  noteId: string;
  noteTitle: string;
  type: QuestionType;
  question: string;
  options: QuizOption[];
  lastSelectedKey: string | null;
  lastText: string | null;
  lastWrongAt: string;
};

export type MistakeResult = Pick<
  QuestionResult,
  "questionId" | "selectedKey" | "text" | "correctKey" | "acceptedAnswers" | "gradedBy" | "feedback" | "isCorrect" | "explanation" | "quote"
>;

/** Kết quả theo chủ đề của một ghi chú, để tìm phần yếu. */
export type NoteTopics = {
  noteId: string;
  noteTitle: string;
  /** total, wrong tính trên tối đa 10 câu gần nhất của chủ đề. */
  topics: { topic: string; total: number; wrong: number; weak: boolean }[];
  /** Số câu đã làm nhưng chưa được xếp chủ đề (tạo trước khi có tính năng này). */
  untagged: number;
};

export type AdminStats = {
  totals: {
    users: number;
    learners: number;
    admins: number;
    lockedUsers: number;
    activeUsers7d: number;
    subjects: number;
    notes: number;
    pdfNotes: number;
    sharedNotes: number;
    notesWithSummary: number;
    quizzes: number;
    questions: number;
    attempts: number;
    averageScore: number | null;
  };
  daily: { date: string; users: number; notes: number; attempts: number }[];
  topUsers: { id: string; name: string; email: string; notes: number; quizzes: number; attempts: number }[];
};

export type AdminUser = User & { notes: number; resetRequestedAt: string | null };

export type ListMeta = { page: number; limit: number; total: number; trashDays?: number };

const baseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

// Thông báo thân thiện theo error.code (mục 2.2).
const messages: Record<string, string> = {
  NOT_FOUND: "Không tìm thấy dữ liệu.",
  SUBJECT_IN_USE: "Không thể xóa môn học đang có ghi chú.",
  NOTE_CONTENT_TOO_SHORT: "Nội dung ghi chú cần ít nhất 50 ký tự để dùng AI.",
  RATE_LIMITED: "Bạn gọi AI quá nhiều. Hãy thử lại sau 1 phút.",
  AI_INVALID_OUTPUT: "AI trả về kết quả không hợp lệ. Hãy thử lại.",
  AI_UNAVAILABLE: "AI chưa sẵn sàng (Ollama chưa chạy hoặc chưa tải model).",
  AI_TIMEOUT: "AI phản hồi quá lâu. Hãy thử lại hoặc giảm số câu hỏi.",
  INVALID_CREDENTIALS: "Email hoặc mật khẩu không đúng.",
  ACCOUNT_LOCKED: "Tài khoản của bạn đã bị khóa. Hãy liên hệ quản trị viên.",
  UNAUTHORIZED: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  CANNOT_CHANGE_SELF: "Không thể khóa, đổi quyền hoặc xóa chính tài khoản của bạn.",
  PDF_UNREADABLE: "Không đọc được file PDF (file hỏng hoặc có mật khẩu).",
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

// Token đăng nhập lưu trong localStorage của trình duyệt.
export const TOKEN_KEY = "studymate_token";
export const getToken = () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY));
export const setToken = (token: string | null) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);
/** Sự kiện phát ra khi backend trả 401/khóa tài khoản, để AuthProvider đăng xuất. */
export const LOGGED_OUT_EVENT = "studymate:logged-out";
/** Phát ra khi backend trả 403 FORBIDDEN (ví dụ admin vừa đổi quyền tài khoản), để tải lại quyền. */
export const ROLE_CHECK_EVENT = "studymate:role-check";

/** Phát ra khi có việc AI phải chờ, để danh sách việc nền tải lại. */
export const AI_WAIT_EVENT = "studymate:ai-wait";
const AI_POLL_MS = 2000;

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal };
type WaitingTask = { aiTask: { id: string; message: string; ahead: number } };

/**
 * Gọi REST API. Việc AI phải chờ tới lượt hoặc chạy lâu thì backend trả `aiTask` thay cho kết quả:
 * hàm này tự hỏi lại tới khi có kết quả thật, và báo tình trạng chờ qua `onWait`.
 */
export async function api<T, M = ListMeta>(
  path: string,
  { onWait, ...options }: RequestOptions & { onWait?: (message: string) => void } = {},
): Promise<{ data: T; meta?: M }> {
  let result = await request<T | WaitingTask, M>(path, options);
  let failures = 0;
  let announced = false;
  for (;;) {
    const task = (result.data as Partial<WaitingTask> | null | undefined)?.aiTask;
    if (!task) return result as { data: T; meta?: M };
    onWait?.(task.message);
    if (!announced) window.dispatchEvent(new Event(AI_WAIT_EVENT));
    announced = true;
    await new Promise((resolve) => setTimeout(resolve, AI_POLL_MS));
    if (options.signal?.aborted) throw new ApiError("ABORTED", "Đã hủy chờ.");
    try {
      result = await request<T | WaitingTask, M>(`/jobs/tasks/${task.id}`, { signal: options.signal });
      failures = 0;
    } catch (error) {
      // Mạng chập chờn thì thử lại vài lần trước khi báo lỗi.
      if (!(error instanceof ApiError && error.code === "NETWORK_ERROR") || ++failures >= 5) throw error;
    }
  }
}

async function request<T, M>(path: string, options: RequestOptions): Promise<{ data: T; meta?: M }> {
  // FormData (tải file) gửi nguyên, trình duyệt tự đặt Content-Type multipart.
  const isForm = options.body instanceof FormData;
  const headers: Record<string, string> = {};
  if (options.body && !isForm) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      method: options.method ?? "GET",
      headers,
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
    // So với token hiện tại: tab khác đã đăng xuất thì cũng về trang đăng nhập, còn vừa đăng nhập lại thì giữ phiên mới.
    if (getToken() === token && (code === "UNAUTHORIZED" || code === "ACCOUNT_LOCKED")) {
      setToken(null);
      window.dispatchEvent(new Event(LOGGED_OUT_EVENT));
    }
    if (token && code === "FORBIDDEN") window.dispatchEvent(new Event(ROLE_CHECK_EVENT));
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
