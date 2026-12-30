"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useState } from "react";
import { ExamDateFields } from "@/components/ExamDateFields";
import { useJobs } from "@/components/JobsProvider";
import { useSubjects } from "@/components/SubjectsProvider";
import { api, ApiError, errorText, formatDate, RoadmapListItem, RoadmapSource } from "@/lib/api";
import { ALL_WEEKDAYS, daysLeftText } from "@/lib/plan";
import { useRoadmapJob } from "@/lib/useRoadmapJob";

type Limits = { maxNotes: number; maxParts: number };

/** Lộ trình ôn: danh sách lộ trình đã có và form lập lộ trình mới từ một hoặc nhiều ghi chú. */
function Roadmaps() {
  const router = useRouter();
  const noteId = useSearchParams().get("noteId");
  const { findSubject } = useSubjects();
  const { doneCount } = useJobs();
  const { job, run } = useRoadmapJob();
  const [roadmaps, setRoadmaps] = useState<RoadmapListItem[]>([]);
  const [sources, setSources] = useState<RoadmapSource[] | null>(null);
  const [limits, setLimits] = useState<Limits>({ maxNotes: 20, maxParts: 20 });
  // Mở từ trang ghi chú thì chọn sẵn ghi chú đó.
  const [picked, setPicked] = useState<string[]>(noteId ? [noteId] : []);
  const [title, setTitle] = useState("");
  const [exam, setExam] = useState({ examDate: "", weekdays: ALL_WEEKDAYS });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<RoadmapSource[], Limits>("/roadmaps/sources")
      .then((res) => {
        setSources(res.data);
        if (res.meta) setLimits(res.meta);
      })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    api<RoadmapListItem[]>("/roadmaps").then((res) => setRoadmaps(res.data)).catch(() => {});
  }, [doneCount]);

  // Ghi chú có thể đã bị xóa hoặc quá ngắn (mở từ link cũ).
  const chosen = picked.flatMap((id) => sources?.find((s) => s.noteId === id) ?? []);
  const parts = chosen.reduce((sum, s) => sum + s.parts, 0);
  const tooLong = parts > limits.maxParts;
  const tooMany = chosen.length > limits.maxNotes;

  // Lập lại từ đúng bộ ghi chú của lộ trình đã có thì máy chủ thay lộ trình đó.
  const replaced = roadmaps.filter((r) => r.noteIds.length === chosen.length && chosen.every((s) => r.noteIds.includes(s.noteId)));

  // Gom ghi chú theo môn để dễ chọn.
  const groups = new Map<string, { name: string; notes: RoadmapSource[] }>();
  for (const s of sources ?? []) {
    const key = s.subjectId ?? "";
    const group = groups.get(key) ?? { name: s.subjectId ? (findSubject(s.subjectId)?.name ?? "Môn khác") : "Được chia sẻ với bạn", notes: [] };
    group.notes.push(s);
    groups.set(key, group);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = { noteIds: chosen.map((s) => s.noteId), title: title.trim(), ...(exam.examDate && exam) };
      const done = await run("/roadmaps", body);
      if (done?.roadmapId) router.push(`/roadmaps/${done.roadmapId}`);
    } catch (e) {
      setError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
      setBusy(false);
    }
  }

  return (
    <div>
      <h1 className="text-3xl font-bold">Lộ trình ôn</h1>
      <p className="mb-6 mt-1 text-sm text-muted">AI đọc ghi chú, chia thành các chặng nên học theo thứ tự, tìm thêm thông tin trên mạng và xếp lịch theo ngày thi.</p>

      {roadmaps.length > 0 && (
        <ul className="mb-8 grid gap-4 md:grid-cols-2">
          {roadmaps.map((r) => (
            <li key={r.id}>
              <Link href={`/roadmaps/${r.id}`} className="card block p-5 hover:shadow-sm">
                <span className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0 font-semibold wrap-anywhere">🗺 {r.title}</span>
                  {r.daysLeft !== null && <span className="badge shrink-0 bg-primary-soft text-primary">{daysLeftText(r.daysLeft)}</span>}
                </span>
                <span className="my-3 block h-2 overflow-hidden rounded-full bg-canvas">
                  <span className="block h-full bg-success" style={{ width: `${(r.done / r.topics) * 100}%` }} />
                </span>
                <span className="text-xs text-muted">{r.stages} chặng · đã học {r.done}/{r.topics} chủ đề · tạo {formatDate(r.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!sources && !error && <p className="text-sm text-muted">Đang tải...</p>}
      {sources?.length === 0 && (
        <div className="card p-8 text-center">
          <p className="font-semibold">Chưa có ghi chú nào để lập lộ trình</p>
          <p className="mt-1 text-sm text-muted">Hãy tạo ghi chú hoặc nhập tài liệu (PDF, Word, PowerPoint, trang web) trước.</p>
          <Link href="/notes/new" className="btn-primary mt-5">+ Tạo ghi chú</Link>
        </div>
      )}
      {sources && sources.length > 0 && (
        <form onSubmit={submit} className="card space-y-5 p-6">
          <h2 className="text-lg font-semibold">Lập lộ trình mới</h2>
          <fieldset disabled={busy} className="space-y-5">
            <div>
              <h3 className="mb-2 text-sm font-semibold">1. Chọn ghi chú</h3>
              <div className="max-h-72 space-y-4 overflow-y-auto">
                {[...groups].map(([key, group]) => (
                  <fieldset key={key}>
                    <legend className="text-sm font-semibold wrap-anywhere">{group.name}</legend>
                    <div className="mt-1 space-y-1 pl-4">
                      {group.notes.map((n) => (
                        <label key={n.noteId} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={picked.includes(n.noteId)}
                            onChange={(e) => setPicked((old) => (e.target.checked ? [...old, n.noteId] : old.filter((id) => id !== n.noteId)))}
                          />
                          <span className="min-w-0 wrap-anywhere">{n.title}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">2. Tên và ngày thi</h3>
              <label className="mb-4 block text-sm">
                Tên lộ trình ({replaced.length ? "để trống thì giữ tên cũ" : "để trống thì lấy tên ghi chú đầu tiên"})
                <input className="input mt-1" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Ôn cuối kỳ Mạng máy tính" />
              </label>
              <ExamDateFields {...exam} onChange={setExam} optional />
            </div>
          </fieldset>
          {replaced.length > 0 && !busy && (
            <p className="text-sm text-warning wrap-anywhere">
              Các ghi chú này đã có lộ trình {replaced.map((r) => `“${r.title}”`).join(", ")}. Lộ trình mới sẽ thay lộ trình cũ:
              phần tìm hiểu thêm trên mạng phải tìm lại, chủ đề đã học chỉ được giữ nếu tên không đổi. Để trống ngày thi thì giữ ngày thi cũ.
            </p>
          )}
          {tooLong && <p className="text-sm text-warning">Các ghi chú đã chọn quá dài để lập trong một lần. Hãy bỏ bớt ghi chú và lập thành nhiều lộ trình.</p>}
          {tooMany && <p className="text-sm text-warning">Mỗi lộ trình có tối đa {limits.maxNotes} ghi chú.</p>}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
          {job && (
            <div aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-primary-soft">
                <div className="h-full bg-primary transition-all" style={{ width: `${Math.max(3, job.progress)}%` }} />
              </div>
              <p className="mt-1 text-sm text-muted">{job.message} Bạn có thể sang trang khác, khi xong sẽ có thông báo.</p>
            </div>
          )}
          <button className="btn-ai" disabled={busy || !chosen.length || tooLong || tooMany}>{busy ? "AI đang lập lộ trình..." : replaced.length ? "✨ Lập lại, thay lộ trình cũ" : "✨ Lập lộ trình"}</button>
        </form>
      )}
      {error && !sources && <p className="card p-6 text-danger">{error}</p>}
    </div>
  );
}

export default function RoadmapsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Đang tải...</p>}>
      <Roadmaps />
    </Suspense>
  );
}
