/**
 * Việc AI ngắn gọi thẳng từ trang (tóm tắt, thẻ, hỏi đáp, quiz ngắn, xếp chủ đề). Xong nhanh thì trả kết quả ngay như
 * một request bình thường. Phải chờ tới lượt, hoặc AI làm lâu, thì trả 202 kèm `aiTask` để frontend hỏi lại ở
 * GET /jobs/tasks/:id, vì trình duyệt và tunnel HTTPS không giữ một request nhiều phút.
 */
import { createHash, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { ApiError, jobNotFound } from "../utils/http.js";
import { AiError } from "./index.js";
import { AiCancelled, assertQueueRoom, cancelTurn, inAiTurn, turnsAhead, withQueue } from "./queue.js";

/** Giữ request chờ tối đa chừng này rồi chuyển sang trả 202. */
const INLINE_WAIT_MS = 20_000;
/** Giữ kết quả 1 giờ rồi xóa khỏi bộ nhớ. */
const KEEP_MS = 60 * 60_000;

export type AiTaskKind = "summary" | "flashcards" | "question" | "shortQuiz" | "topics";
type Reply = { status: number; data: unknown };
type TaskInfo = { kind: AiTaskKind; title: string; noteId?: string; subjectId?: string };

type AiTask = TaskInfo & {
  id: string;
  ownerId: string;
  /** Cùng một yêu cầu gửi lại (bấm hai lần, tải lại trang) thì dùng chung việc đang có. */
  key: string;
  createdAt: string;
  status: "running" | "done" | "failed";
  message: string;
  /** Đã trả 202, tức là người dùng cần thấy việc này trong danh sách việc nền. */
  listed: boolean;
  quizId: string | null;
  reply: Promise<Reply>;
};

const tasks = new Map<string, AiTask>();

const RUNNING_TEXT: Record<AiTaskKind, string> = {
  summary: "AI đang tóm tắt...",
  flashcards: "AI đang tạo thẻ ghi nhớ...",
  question: "AI đang trả lời...",
  shortQuiz: "AI đang tạo quiz...",
  topics: "AI đang xếp chủ đề...",
};

function startTask(ownerId: string, key: string, info: TaskInfo, run: () => Promise<Reply>): AiTask {
  assertQueueRoom(ownerId);
  const id = randomUUID();
  const task: AiTask = {
    ...info, id, ownerId, key, createdAt: new Date().toISOString(), status: "running", message: RUNNING_TEXT[info.kind], listed: false, quizId: null,
    reply: inAiTurn({ id, ownerId }, run),
  };
  tasks.set(id, task);
  task.reply
    .then((reply) => {
      const quizId = info.kind === "shortQuiz" ? (reply.data as { id: string }).id : null;
      Object.assign(task, { status: "done", message: "Hoàn tất!", quizId });
    })
    .catch((error: unknown) => {
      const known = error instanceof AiError || error instanceof ApiError;
      Object.assign(task, { status: "failed", message: known ? error.message : "Đã xảy ra lỗi phía máy chủ." });
      if (!known) console.error(`AI task ${info.kind} failed:`, error);
      if (error instanceof AiCancelled) tasks.delete(id);
    })
    .finally(() => setTimeout(() => tasks.delete(id), KEEP_MS).unref());
  return task;
}

/** Trả kết quả nếu có kịp trong `ms`, không thì trả 202. Việc lỗi thì ném đúng lỗi đó. */
async function send(res: Response, task: AiTask, ms: number) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(resolve, ms, null)));
  const reply = await Promise.race([task.reply, late]).finally(() => clearTimeout(timer));
  if (reply) {
    res.status(reply.status).json({ data: reply.data });
    return;
  }
  task.listed = true;
  const { id, message, ahead } = withQueue(task);
  res.status(202).json({ data: { aiTask: { id, message, ahead } } });
}

/** Xếp `run` vào hàng đợi AI rồi trả lời request. */
export async function replyWithAi(req: Request, res: Response, info: TaskInfo, run: () => Promise<Reply>) {
  const ownerId = String(req.user!._id);
  const key = createHash("sha1").update(JSON.stringify([ownerId, req.originalUrl, req.body ?? null])).digest("hex");
  const same = [...tasks.values()].find((t) => t.key === key && t.status === "running");
  const task = same ?? startTask(ownerId, key, info, run);
  await send(res, task, turnsAhead(task.id) ? 0 : INLINE_WAIT_MS);
}

/** GET /jobs/tasks/:id: kết quả của việc (giống hệt request ban đầu), hoặc 202 nếu chưa xong. */
export async function sendTask(req: Request, res: Response) {
  const task = tasks.get(String(req.params.id));
  if (task?.ownerId !== String(req.user!._id)) throw jobNotFound();
  await send(res, task, 0);
}

export const listAiTasks = (ownerId: string) => [...tasks.values()].filter((t) => t.ownerId === ownerId && t.listed);

/** Bỏ khỏi danh sách; đang chờ hoặc đang chạy thì hủy. */
export function removeAiTask(id: string, ownerId: string) {
  if (tasks.get(id)?.ownerId !== ownerId) return;
  cancelTurn(id);
  tasks.delete(id);
}
