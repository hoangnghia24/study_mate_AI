import type { QuizJob } from "@/lib/api";

/** Thanh tiến độ khi quiz đang được tạo ở nền. */
export function QuizProgress({ job }: { job: Pick<QuizJob, "message" | "progress"> }) {
  return (
    <div className="mt-3">
      <div className="h-2 overflow-hidden rounded-full bg-canvas">
        <div className="h-full bg-primary transition-all" style={{ width: `${job.progress}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-muted">{job.message} Bạn có thể rời trang, quiz vẫn được tạo và hiện trong lịch sử.</p>
    </div>
  );
}
