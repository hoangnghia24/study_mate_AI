/**
 * Quiz nhiều câu (trên 10 câu) mất vài phút với model local, lâu hơn giới hạn chờ của request HTTP.
 * Quiz trộn nhiều dạng câu cũng vậy, vì mỗi dạng cần một lượt gọi AI riêng.
 * Vì vậy các quiz này được tạo ở nền giống nhập PDF: trả job ngay, frontend hỏi tiến độ tới khi xong.
 */
import { randomUUID } from "node:crypto";
import { AiError, type QuestionType } from "../ai/index.js";
import { assertQueueRoom, assertTurnActive, cancelTurn, inAiTurn, withQueue } from "../ai/queue.js";
import { generateMixedQuiz } from "../ai/questionTypes.js";
import type { QuizFocus } from "../ai/topics.js";
import { Quiz } from "../models/Quiz.js";
import { ApiError } from "../utils/http.js";
import { assertNoteStillExists } from "../utils/noteGuards.js";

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

export function getQuizJob(id: string, ownerId: string) {
  const job = jobOwners.get(id) === ownerId ? jobs.get(id) : null;
  return job ? withQueue(job) : null;
}

export const listQuizJobs = (ownerId: string) => [...jobs.values()].filter((job) => jobOwners.get(job.id) === ownerId).map(withQueue);

/** Bỏ khỏi danh sách; đang chờ hoặc đang chạy thì hủy. */
export function removeQuizJob(id: string, ownerId: string) {
  if (jobOwners.get(id) === ownerId) {
    jobs.delete(id);
    jobOwners.delete(id);
    cancelTurn(id);
  }
}

export function startQuizJob(input: QuizInput): QuizJob {
  assertQueueRoom(input.ownerId);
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
  void runJob(job, input);
  return withQueue(job);
}

async function runJob(job: QuizJob, input: QuizInput) {
  try {
    await inAiTurn({ id: job.id, ownerId: input.ownerId }, () => createQuiz(job, input));
  } catch (error) {
    const known = error instanceof AiError || error instanceof ApiError;
    job.status = "failed";
    job.error = {
      code: known ? error.code : "INTERNAL_ERROR",
      message: known ? error.message : "Có lỗi khi tạo quiz, hãy thử lại.",
    };
    job.message = job.error.message;
  } finally {
    setTimeout(() => {
      jobs.delete(job.id);
      jobOwners.delete(job.id);
    }, KEEP_MS).unref();
  }
}

async function createQuiz(job: QuizJob, input: QuizInput) {
  const { questions, model } = await generateMixedQuiz(input.content, input.count, input.types, input.focus, (done) => {
    job.progress = Math.round((95 * done) / input.count);
    job.message = `AI đang tạo câu hỏi (${done}/${input.count})...`;
  });
  await assertNoteStillExists(input.noteId);
  assertTurnActive();
  const quiz = await Quiz.create({ note: input.noteId, owner: input.ownerId, questions, model, focusTopics: input.focus.topics });
  const message =
    questions.length < input.count
      ? `Ghi chú chỉ đủ ý cho ${questions.length} câu hỏi khác nhau, AI đã tạo ${questions.length}/${input.count} câu.`
      : "Hoàn tất!";
  Object.assign(job, { status: "done", progress: 100, message, created: questions.length, quizId: String(quiz._id) });
}
