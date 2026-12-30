"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AI_WAIT_EVENT, api, Job } from "@/lib/api";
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
  summary: { label: "✨ Tóm tắt: ", done: "Đã tóm tắt xong", open: "Xem tóm tắt" },
  flashcards: { label: "🃏 Thẻ ghi nhớ: ", done: "Đã tạo xong thẻ ghi nhớ cho", open: "Ôn thẻ" },
  question: { label: "💬 Hỏi AI: ", done: "AI đã trả lời câu", open: "Xem câu trả lời" },
  shortQuiz: { label: "📋 Quiz: ", done: "Đã tạo xong quiz", open: "Làm bài" },
  topics: { label: "📉 Xếp chủ đề: ", done: "Đã xếp xong chủ đề cho", open: "Xem phần yếu" },
} satisfies Record<Job["kind"], object>;

/** Tài liệu đã đọc nhưng chưa lưu: mở form ghi chú thì nội dung tự được chèn để người học sửa. */
const isDraftImport = (job: Job) => job.kind === "import" && job.mode === "extract";

function jobHref(job: Job) {
  if (job.quizId) return `/quizzes/${job.quizId}`;
  if (job.roadmapId) return `/roadmaps/${job.roadmapId}`;
  if (isDraftImport(job)) return job.targetNoteId ? `/notes/${job.targetNoteId}/edit` : "/notes/new";
  if (job.kind === "flashcards") return `/notes/${job.noteId}/flashcards`;
  if (job.kind === "topics") return `/review/weak?noteId=${job.noteId}`;
  if (job.subjectId) return "/ask";
  return job.noteId && job.kind !== "quiz" ? `/notes/${job.noteId}` : null;
}

/** Theo dõi việc AI đang chờ và đang chạy ở mọi trang và báo khi xong. */
export function JobsProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [doneCount, setDoneCount] = useState(0);
  const latest = useRef<Job[]>([]);
  const watched = useRef(new Set<string>());
  /** Việc người dùng vừa hủy hoặc bỏ khỏi danh sách, không báo là bị gián đoạn. */
  const removed = useRef(new Set<string>());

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
      if (watched.current.has(old.id) || removed.current.has(old.id)) continue;
      if (job?.status === "done") toast(`${JOB_TEXT[job.kind].done} “${job.title}”.${isDraftImport(job) ? " Mở “Việc nền” để xem, sửa và lưu." : ""}`);
      else toast(job ? `“${job.title}”: ${job.message}` : `Việc “${old.title}” bị gián đoạn vì máy chủ khởi động lại.`, "error");
    }
  }, [toast]);

  const running = jobs.some((job) => job.status === "running");
  useEffect(() => {
    // Không có việc nào chạy thì chỉ kiểm tra khi người dùng quay lại tab.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener(AI_WAIT_EVENT, onFocus);
    const timer = running ? setInterval(refresh, POLL_MS) : undefined;
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(AI_WAIT_EVENT, onFocus);
      clearInterval(timer);
    };
  }, [running, refresh]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const remove = useCallback(async (id: string) => {
    removed.current.add(id);
    await api(`/jobs/${id}`, { method: "DELETE" }).catch(() => removed.current.delete(id));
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
  const active = jobs.filter((job) => job.status === "running");
  const queued = active.filter((job) => job.ahead > 0).length;
  const running = active.length - queued;
  const status = [running && `Đang chạy ${running} việc`, queued && `${running ? "chờ" : "Đang chờ"} ${queued}`].filter(Boolean).join(", ");
  // Việc đang chạy đứng trên cùng, rồi tới việc sắp tới lượt, cuối cùng là việc đã xong.
  const sorted = [...active.sort((a, b) => a.ahead - b.ahead), ...jobs.filter((job) => job.status !== "running")];

  function drop(job: Job) {
    if (job.status === "running" && job.ahead === 0 && !confirm(`Dừng “${job.title}”? Phần AI đã làm sẽ bị bỏ.`)) return;
    void remove(job.id);
  }

  return (
    <div className="relative mr-auto md:mr-0">
      <button className="btn-outline px-3 py-1.5" onClick={() => setOpen(!open)} aria-expanded={open}>
        {active.length ? `⏳ ${status}` : `✓ Việc nền (${jobs.length})`}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line bg-white p-3 shadow-lg md:left-auto md:right-0">
          <p className="text-sm font-semibold">Hàng đợi AI</p>
          <p className="mb-2 text-xs text-muted">AI làm lần lượt từng việc, mỗi lúc một việc.</p>
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {sorted.map((job) => {
              const href = jobHref(job);
              return (
                <li key={job.id} className="rounded-lg border border-line p-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold wrap-anywhere">{JOB_TEXT[job.kind].label}{job.title}</span>
                    <button
                      onClick={() => drop(job)}
                      className="shrink-0 text-muted hover:text-danger"
                      aria-label={job.status === "running" ? `Hủy “${job.title}”` : `Bỏ “${job.title}” khỏi danh sách`}
                    >
                      {job.status === "running" ? "✕ Hủy" : "✕"}
                    </button>
                  </div>
                  {job.status === "running" && job.ahead === 0 && (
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
