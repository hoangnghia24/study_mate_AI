"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { useSubjects } from "@/components/SubjectsProvider";
import { useToast } from "@/components/ToastProvider";
import { api, ApiError, errorText, Exam, ExamSource, ExamSummary, formatDateTime } from "@/lib/api";

/** Thi thử: chọn ghi chú, số câu, thời gian; câu hỏi lấy từ các quiz đã tạo. Bên dưới là lịch sử thi. */
export default function ExamsPage() {
  const router = useRouter();
  const toast = useToast();
  const { findSubject } = useSubjects();
  const [sources, setSources] = useState<ExamSource[] | null>(null);
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState("20");
  const [minutes, setMinutes] = useState("20");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ExamSource[]>("/exams/sources").then((res) => setSources(res.data)).catch((e) => setError(errorText(e)));
    api<ExamSummary[]>("/exams").then((res) => setExams(res.data)).catch(() => {});
  }, []);

  const available = (sources ?? []).filter((s) => picked.has(s.noteId)).reduce((sum, s) => sum + s.questions, 0);

  function toggle(ids: string[], on: boolean) {
    setPicked((old) => {
      const next = new Set(old);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = { noteIds: [...picked], count: Number(count), minutes: Number(minutes) };
      router.push(`/exams/${(await api<Exam>("/exams", { method: "POST", body })).data.id}`);
    } catch (e) {
      setError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
      setBusy(false);
    }
  }

  async function remove(exam: ExamSummary) {
    if (!confirm("Xóa bài thi này khỏi lịch sử?")) return;
    try {
      await api(`/exams/${exam.id}`, { method: "DELETE" });
      setExams((list) => list.filter((e) => e.id !== exam.id));
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  // Gom ghi chú theo môn để chọn nhanh cả môn.
  const groups = new Map<string, { name: string; notes: ExamSource[] }>();
  for (const s of sources ?? []) {
    const key = s.subjectId ?? "";
    const group = groups.get(key) ?? { name: s.subjectId ? (findSubject(s.subjectId)?.name ?? "Môn khác") : "Được chia sẻ với bạn", notes: [] };
    group.notes.push(s);
    groups.set(key, group);
  }

  return (
    <div>
      <h1 className="text-3xl font-bold">Thi thử</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Trộn câu hỏi từ các quiz bạn đã tạo, có đếm giờ và chỉ hiện đáp án sau khi nộp.</p>

      {!sources && !error && <p className="text-sm text-muted">Đang tải...</p>}
      {sources?.length === 0 && (
        <div className="card p-8 text-center">
          <p className="font-semibold">Chưa có câu hỏi nào để thi</p>
          <p className="mt-1 text-sm text-muted">Mở một ghi chú và tạo quiz trước, câu hỏi sẽ được dùng lại ở đây.</p>
          <Link href="/notes" className="btn-primary mt-5">Đến ghi chú</Link>
        </div>
      )}
      {sources && sources.length > 0 && (
        <form onSubmit={start} className="card space-y-5 p-6">
          <div>
            <h2 className="mb-2 font-semibold">1. Chọn ghi chú</h2>
            <div className="max-h-80 space-y-4 overflow-y-auto">
              {[...groups].map(([key, group]) => {
                const ids = group.notes.map((n) => n.noteId);
                return (
                  <fieldset key={key}>
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <input type="checkbox" checked={ids.every((id) => picked.has(id))} onChange={(e) => toggle(ids, e.target.checked)} />
                      <span className="wrap-anywhere">{group.name}</span>
                    </label>
                    <div className="mt-1 space-y-1 pl-6">
                      {group.notes.map((n) => (
                        <label key={n.noteId} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={picked.has(n.noteId)} onChange={(e) => toggle([n.noteId], e.target.checked)} />
                          <span className="min-w-0 wrap-anywhere">{n.title}</span>
                          <span className="shrink-0 text-xs text-muted">{n.questions} câu</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </div>
          <div>
            <h2 className="mb-2 font-semibold">2. Số câu và thời gian</h2>
            <div className="flex flex-wrap gap-4">
              <label className="text-sm">
                Số câu (1–100)
                <input className="input mt-1" type="number" min={1} max={100} value={count} onChange={(e) => setCount(e.target.value)} />
              </label>
              <label className="text-sm">
                Thời gian (phút, 1–180)
                <input className="input mt-1" type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
              </label>
            </div>
            {picked.size > 0 && (
              <p className="mt-2 text-xs text-muted">
                Các ghi chú đã chọn có {available} câu{available < Number(count) && `, bài thi sẽ gồm ${available} câu`}.
              </p>
            )}
          </div>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
          <button className="btn-primary" disabled={busy || !picked.size}>{busy ? "Đang tạo đề..." : "⏱ Bắt đầu thi"}</button>
        </form>
      )}
      {error && !sources && <p className="card p-6 text-danger">{error}</p>}

      {exams.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-semibold">Lịch sử thi thử</h2>
          <ul className="space-y-2">
            {exams.map((exam) => (
              <li key={exam.id} className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="min-w-0">
                  <p className="font-medium wrap-anywhere">{exam.notes.join(", ")}</p>
                  <p className="text-xs text-muted">{formatDateTime(exam.startedAt)} · {exam.total} câu · {exam.minutes} phút{exam.late && " · nộp trễ"}</p>
                </div>
                <div className="flex items-center gap-3">
                  {exam.submittedAt
                    ? <span className="badge bg-primary-soft text-primary">{exam.score}/{exam.total}</span>
                    : <span className="badge bg-amber-50 text-warning">Chưa nộp</span>}
                  <Link href={`/exams/${exam.id}`} className="text-xs font-semibold text-primary">{exam.submittedAt ? "Xem lại" : "Làm tiếp"} →</Link>
                  <button onClick={() => remove(exam)} className="text-xs text-muted hover:text-danger">Xóa</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
