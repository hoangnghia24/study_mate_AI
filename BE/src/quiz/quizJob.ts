/**
 * Quiz nhiều câu (trên 10 câu) mất vài phút với model local, lâu hơn giới hạn chờ của request HTTP.
 * Quiz trộn nhiều dạng câu cũng vậy, vì mỗi dạng cần một lượt gọi AI riêng.
 * Vì vậy các quiz này được tạo ở nền giống nhập PDF: trả job ngay, frontend hỏi tiến độ tới khi xong.
 */
import { randomUUID } from "node:crypto";
import { AiError, type QuestionType } from "../ai/index.js";
import { generateMixedQuiz } from "../ai/questionTypes.js";
import type { QuizFocus } from "../ai/topics.js";
import { Quiz } from "../models/Quiz.js";
import { ApiError } from "../utils/http.js";
import { assertNoteStillExists } from "../utils/noteGuards.js";

/** Số job quiz chạy cùng lúc tối đa (GPU chỉ chạy lần lượt, nhiều job chỉ thêm chờ). */
const MAX_RUNNING_JOBS = 3;
/** Giữ kết quả job 1 giờ rồi xóa khỏi bộ nhớ. */
const KEEP_MS = 60 * 60 * 1000;

export type QuizJob = {
  id: string;
  noteId: string;
  noteTitle: string;
  createdAt: string;
  status: "running" | "done" | "failed";
  /** Mô tả bước đang làm, hiển thị cho người dùng. */
  message: string;
  /** 0–100. */
  progress: number;
  count: number;
  /** Số câu thực tế tạo được (có thể ít hơn count nếu ghi chú ngắn). */
  created: number;
  quizId: string | null;
  error: { code: string; message: string } | null;
};

type QuizInput = { ownerId: string; noteId: string; noteTitle: string; content: string; count: number; types: QuestionType[]; focus: QuizFocus };

const jobs = new Map<string, QuizJob>();
const jobOwners = new Map<string, string>();
let running = 0;

export function getQuizJob(id: string, ownerId: string) {
  return jobOwners.get(id) === ownerId ? (jobs.get(id) ?? null) : null;
}

export const listQuizJobs = (ownerId: string) => [...jobs.values()].filter((job) => jobOwners.get(job.id) === ownerId);

export function removeQuizJob(id: string, ownerId: string) {
  if (jobOwners.get(id) === ownerId) {
    jobs.delete(id);
    jobOwners.delete(id);
  }
}

export function startQuizJob(input: QuizInput): QuizJob {
  if (running >= MAX_RUNNING_JOBS) {
    throw new ApiError(429, "QUIZ_BUSY", "Máy chủ đang tạo nhiều quiz lớn, hãy thử lại sau ít phút.");
  }
  const job: QuizJob = {
    id: randomUUID(),
    noteId: input.noteId,
    noteTitle: input.noteTitle,
    createdAt: new Date().toISOString(),
    status: "running",
    message: `AI đang tạo câu hỏi (0/${input.count})...`,
    progress: 0,
    count: input.count,
    created: 0,
    quizId: null,
    error: null,
  };
  jobs.set(job.id, job);
  jobOwners.set(job.id, input.ownerId);
  running++;
  void runJob(job, input);
  return job;
}

async function runJob(job: QuizJob, input: QuizInput) {
  try {
    const { questions, model } = await generateMixedQuiz(input.content, input.count, input.types, input.focus, (done) => {
      job.progress = Math.round((95 * done) / input.count);
      job.message = `AI đang tạo câu hỏi (${done}/${input.count})...`;
    });
    await assertNoteStillExists(input.noteId);
    const quiz = await Quiz.create({ note: input.noteId, owner: input.ownerId, questions, model, focusTopics: input.focus.topics });
    const message =
      questions.length < input.count
        ? `Ghi chú chỉ đủ ý cho ${questions.length} câu hỏi khác nhau, AI đã tạo ${questions.length}/${input.count} câu.`
        : "Hoàn tất!";
    Object.assign(job, { status: "done", progress: 100, message, created: questions.length, quizId: String(quiz._id) });
  } catch (error) {
    const known = error instanceof AiError || error instanceof ApiError;
    job.status = "failed";
    job.error = {
      code: known ? error.code : "INTERNAL_ERROR",
      message: known ? error.message : "Có lỗi khi tạo quiz, hãy thử lại.",
    };
    job.message = job.error.message;
  } finally {
    running--;
    setTimeout(() => {
      jobs.delete(job.id);
      jobOwners.delete(job.id);
    }, KEEP_MS).unref();
  }
}
