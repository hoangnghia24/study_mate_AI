import { Router } from "express";
import { listAiTasks, removeAiTask, sendTask } from "../ai/aiTask.js";
import { withQueue } from "../ai/queue.js";
import { listImportJobs, removeImportJob } from "../pdf/importJob.js";
import { listQuizJobs, removeQuizJob } from "../quiz/quizJob.js";
import { listRoadmapJobs, removeRoadmapJob } from "../roadmap/roadmapJob.js";

/** Việc AI của tôi đang chờ, đang chạy hoặc vừa xong, để mọi trang trên web đều thấy tiến độ. */
export const jobsRouter = Router();

/** `ahead`: số việc AI phải xong trước việc này. */
const queueInfo = ({ message, ahead }: { message: string; ahead: number }) => ({ message, ahead });

jobsRouter.get("/", (req, res) => {
  const me = String(req.user!._id);
  const jobs = [
    ...listQuizJobs(me).map((job) => ({
      id: job.id,
      kind: "quiz" as const,
      title: job.noteTitle,
      status: job.status,
      ...queueInfo(job),
      progress: job.progress,
      noteId: job.noteId,
      quizId: job.quizId,
      createdAt: job.createdAt,
    })),
    ...listImportJobs(me).map((job) => ({
      id: job.id,
      kind: "import" as const,
      title: job.fileName,
      status: job.status === "done" || job.status === "failed" ? job.status : ("running" as const),
      ...queueInfo(job),
      ...(job.error && { message: job.error.message }),
      progress: job.progress,
      noteId: job.noteId,
      quizId: null,
      mode: job.mode,
      targetNoteId: job.targetNoteId,
      createdAt: job.createdAt,
    })),
    ...listRoadmapJobs(me).map((job) => ({
      id: job.id,
      kind: job.kind,
      title: job.title,
      status: job.status,
      ...queueInfo(job),
      progress: job.progress,
      noteId: null,
      quizId: null,
      roadmapId: job.roadmapId,
      createdAt: job.createdAt,
    })),
    ...listAiTasks(me).map((task) => ({
      id: task.id,
      kind: task.kind,
      title: task.title,
      status: task.status,
      ...queueInfo(withQueue(task)),
      progress: task.status === "running" ? 0 : 100,
      noteId: task.noteId ?? null,
      subjectId: task.subjectId ?? null,
      quizId: task.quizId,
      createdAt: task.createdAt,
    })),
  ];
  jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ data: jobs });
});

/** Kết quả của một việc AI ngắn đã trả 202 (tóm tắt, thẻ, hỏi đáp...). */
jobsRouter.get("/tasks/:id", sendTask);

/** Bỏ một việc khỏi danh sách (không xóa quiz/ghi chú đã tạo). Đang chờ hoặc đang chạy thì hủy, AI chuyển sang việc kế tiếp. */
jobsRouter.delete("/:id", (req, res) => {
  const me = String(req.user!._id);
  const id = String(req.params.id);
  removeQuizJob(id, me);
  removeImportJob(id, me);
  removeRoadmapJob(id, me);
  removeAiTask(id, me);
  res.status(204).end();
});
