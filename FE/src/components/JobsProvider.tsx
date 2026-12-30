"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, Job } from "@/lib/api";
import { useToast } from "./ToastProvider";

const POLL_MS = 3000;

type JobsContextValue = {
  jobs: Job[];
  /** Tăng mỗi khi có một việc chạy xong, để trang đang mở tải lại danh sách. */
  doneCount: number;
  refresh: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Trang đang tự chờ việc này nên không cần thông báo thêm. Trả về hàm hủy. */
  watch: (id: string) => () => void;
};

const JobsContext = createContext<JobsContextValue>({
  jobs: [],
  doneCount: 0,
  refresh: async () => {},
  remove: async () => {},
  watch: () => () => {},
});

const JOB_TEXT = {
  quiz: { label: "📋 Quiz: ", done: "Đã tạo xong quiz", open: "Làm bài" },
  import: { label: "📄 ", done: "Đã đọc xong", open: "Mở ghi chú" },
  roadmap: { label: "🗺 Lộ trình: ", done: "Đã lập xong lộ trình", open: "Mở lộ trình" },
  explore: { label: "🌐 Tìm hiểu thêm: ", done: "Đã tìm hiểu thêm về", open: "Xem kết quả" },
} satisfies Record<Job["kind"], object>;

/** Tài liệu đã đọc nhưng chưa lưu: mở form ghi chú thì nội dung tự được chèn để người học sửa. */
const isDraftImport = (job: Job) => job.kind === "import" && job.mode === "extract";

function jobHref(job: Job) {
  if (job.quizId) return `/quizzes/${job.quizId}`;
  if (job.roadmapId) return `/roadmaps/${job.roadmapId}`;
  if (isDraftImport(job)) return job.targetNoteId ? `/notes/${job.targetNoteId}/edit` : "/notes/new";
  return job.kind === "import" && job.noteId ? `/notes/${job.noteId}` : null;
}

/** Theo dõi việc chạy nền (tạo quiz lớn, nhập tài liệu) ở mọi trang và báo khi xong. */
export function JobsProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [doneCount, setDoneCount] = useState(0);
  const latest = useRef<Job[]>([]);
  const watched = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    let next: Job[];
    try {
      next = (await api<Job[]>("/jobs")).data;
    } catch {
      return; // mất mạng tạm thời, lần sau hỏi lại
    }
    const before = latest.current.filter((job) => job.status === "running");
    latest.current = next;
    setJobs(next);
    for (const old of before) {
      const job = next.find((j) => j.id === old.id);
      if (job?.status === "running") continue;
      if (job?.status === "done") setDoneCount((n) => n + 1);
      if (watched.current.has(old.id)) continue;
      if (job?.status === "done") toast(`${JOB_TEXT[job.kind].done} “${job.title}”.${isDraftImport(job) ? " Mở “Việc nền” để xem, sửa và lưu." : ""}`);
      else toast(job ? `“${job.title}”: ${job.message}` : `Việc “${old.title}” bị gián đoạn vì máy chủ khởi động lại.`, "error");
    }
  }, [toast]);

  const running = jobs.some((job) => job.status === "running");
  useEffect(() => {
    // Không có việc nào chạy thì chỉ kiểm tra khi người dùng quay lại tab.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    const timer = running ? setInterval(refresh, POLL_MS) : undefined;
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [running, refresh]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const remove = useCallback(async (id: string) => {
    await api(`/jobs/${id}`, { method: "DELETE" }).catch(() => {});
    await refresh();
  }, [refresh]);

  const watch = useCallback((id: string) => {
    watched.current.add(id);
    return () => void watched.current.delete(id);
  }, []);

  return <JobsContext.Provider value={{ jobs, doneCount, refresh, remove, watch }}>{children}</JobsContext.Provider>;
}

export const useJobs = () => useContext(JobsContext);

/** Nút trên đầu trang, chỉ hiện khi có việc nền. */
export function JobsMenu() {
  const { jobs, remove } = useJobs();
  const [open, setOpen] = useState(false);
  if (!jobs.length) return null;
  const running = jobs.filter((job) => job.status === "running").length;

  return (
    <div className="relative mr-auto md:mr-0">
      <button className="btn-outline px-3 py-1.5" onClick={() => setOpen(!open)} aria-expanded={open}>
        {running ? `⏳ Đang chạy ${running} việc` : `✓ Việc nền (${jobs.length})`}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line bg-white p-3 shadow-lg md:left-auto md:right-0">
          <p className="mb-2 text-sm font-semibold">Việc AI đang làm</p>
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {jobs.map((job) => {
              const href = jobHref(job);
              return (
                <li key={job.id} className="rounded-lg border border-line p-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold wrap-anywhere">{JOB_TEXT[job.kind].label}{job.title}</span>
                    {(job.status !== "running" || job.kind === "import") && (
                      <button onClick={() => remove(job.id)} className="text-muted hover:text-danger" aria-label={`Bỏ “${job.title}” khỏi danh sách`}>✕</button>
                    )}
                  </div>
                  {job.status === "running" && (
                    <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-canvas">
                      <div className="h-full bg-primary transition-all" style={{ width: `${Math.max(3, job.progress)}%` }} />
                    </div>
                  )}
                  <p className={job.status === "failed" ? "text-danger" : "text-muted"}>{job.message}</p>
                  {job.status === "done" && href && (
                    <Link href={href} onClick={() => setOpen(false)} className="font-semibold text-primary">
                      {isDraftImport(job) ? "Xem, sửa và lưu" : JOB_TEXT[job.kind].open} →
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
