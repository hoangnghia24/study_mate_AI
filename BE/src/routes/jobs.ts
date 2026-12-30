import { Router } from "express";
import { listImportJobs, removeImportJob } from "../pdf/importJob.js";
import { listQuizJobs, removeQuizJob } from "../quiz/quizJob.js";
import { listRoadmapJobs, removeRoadmapJob } from "../roadmap/roadmapJob.js";
import { ApiError } from "../utils/http.js";

/** Việc chạy nền của tôi (tạo quiz lớn, nhập tài liệu, lập lộ trình), để mọi trang trên web đều thấy tiến độ. */
export const jobsRouter = Router();

jobsRouter.get("/", (req, res) => {
  const me = String(req.user!._id);
  const jobs = [
    ...listQuizJobs(me).map((job) => ({
      id: job.id,
      kind: "quiz" as const,
      title: job.noteTitle,
      status: job.status,
      message: job.message,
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
      message: job.error?.message ?? job.message,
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
      message: job.message,
      progress: job.progress,
      noteId: null,
      quizId: null,
      roadmapId: job.roadmapId,
      createdAt: job.createdAt,
    })),
  ];
  jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ data: jobs });
});

/** Bỏ một việc đã xong khỏi danh sách (không xóa quiz/ghi chú đã tạo). Riêng nhập tài liệu bỏ được cả khi đang chạy. */
jobsRouter.delete("/:id", (req, res) => {
  const me = String(req.user!._id);
  const id = String(req.params.id);
  const running =
    listQuizJobs(me).some((j) => j.id === id && j.status === "running") ||
    listRoadmapJobs(me).some((j) => j.id === id && j.status === "running");
  if (running) throw new ApiError(409, "JOB_RUNNING", "Việc này đang chạy, chưa thể bỏ khỏi danh sách.");
  removeQuizJob(id, me);
  removeImportJob(id, me);
  removeRoadmapJob(id, me);
  res.status(204).end();
});
