"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { api, ApiError, errorText, PlanTask, Roadmap } from "@/lib/api";
import { ALL_WEEKDAYS, dayLabel, daysLeftText, taskInfo } from "@/lib/plan";
import { ExamDateFields } from "./ExamDateFields";

/** Ngày nhiều hơn mức này thì nhắc người học thêm ngày học. */
const HEAVY_MINUTES = 120;

/** Lịch ôn theo ngày thi của một lộ trình: đặt/đổi ngày thi, đánh dấu việc đã xong, dồn lại việc bị trễ. */
export function RoadmapPlan({ roadmap, onChange }: { roadmap: Roadmap; onChange: (roadmap: Roadmap) => void }) {
  const { plan, today } = roadmap;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ examDate: plan?.examDate ?? "", weekdays: plan?.weekdays ?? ALL_WEEKDAYS });
  const [showPast, setShowPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Dấu vừa bấm hiện ngay, không đợi máy chủ trả lời.
  const [pending, setPending] = useState<string | null>(null);

  async function send(path: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      onChange((await api<Roadmap>(`/roadmaps/${roadmap.id}/plan${path}`, { method, body })).data);
      setEditing(false);
    } catch (e) {
      setError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.examDate) return setError("Hãy chọn ngày thi.");
    void send("", "PUT", form);
  }

  function remove() {
    if (confirm("Bỏ lịch ôn này? Các chủ đề đã học vẫn được giữ.")) void send("", "DELETE");
  }

  const days = new Map<string, PlanTask[]>();
  for (const task of plan?.tasks ?? []) days.set(task.date, [...(days.get(task.date) ?? []), task]);
  const late = plan?.tasks.filter((t) => t.date < today && !t.done).length ?? 0;
  const past = [...days.keys()].filter((d) => d < today);
  const shown = [...days].filter(([date]) => showPast || date >= today);
  const heaviest = Math.max(0, ...shown.map(([, tasks]) => tasks.reduce((sum, t) => sum + t.minutes, 0)));
  const examOver = plan !== null && plan.examDate <= today;

  return (
    <section className="card p-5">
      <h2 className="font-semibold">📅 Lịch ôn theo ngày thi</h2>
      {plan && (
        <p className="mt-1 text-sm">
          Thi {dayLabel(plan.examDate)} <span className="badge bg-primary-soft text-primary">{daysLeftText(roadmap.daysLeft ?? 0)}</span>
        </p>
      )}
      {!plan && !editing && (
        <>
          <p className="mb-3 mt-1 text-xs text-muted">Chọn ngày thi, các chủ đề chưa học sẽ được chia đều vào từng ngày, có buổi ôn lại và mấy ngày cuối để tổng ôn.</p>
          <button onClick={() => setEditing(true)} className="btn-primary w-full">Đặt ngày thi</button>
        </>
      )}

      {editing && (
        <form onSubmit={submit} className="mt-3 space-y-4">
          <ExamDateFields {...form} onChange={setForm} />
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={busy}>{busy ? "Đang xếp..." : "Xếp lịch"}</button>
            <button type="button" className="btn-outline" onClick={() => { setEditing(false); setError(""); }}>Hủy</button>
          </div>
        </form>
      )}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}

      {plan && !editing && (
        <>
          <div className="mt-2 flex gap-3 text-xs">
            <button onClick={() => { setForm({ examDate: plan.examDate, weekdays: plan.weekdays }); setEditing(true); }} className="font-semibold text-primary">✎ Đổi ngày</button>
            <button onClick={remove} disabled={busy} className="text-muted hover:text-danger">Bỏ lịch</button>
          </div>
          {late > 0 && !examOver && (
            <div className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-warning">
              <p>Có {late} việc đã qua ngày mà chưa làm.</p>
              <button onClick={() => send("", "PUT", { examDate: plan.examDate, weekdays: plan.weekdays })} disabled={busy} className="mt-1 font-semibold underline">
                Xếp lại từ hôm nay
              </button>
            </div>
          )}
          {heaviest > HEAVY_MINUTES && !examOver && (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-warning">Có ngày cần khoảng {heaviest} phút. Nếu quá nặng, hãy thêm ngày học trong tuần.</p>
          )}
          {past.length > 0 && (
            <button onClick={() => setShowPast(!showPast)} className="mt-3 text-xs text-muted underline">
              {showPast ? "Ẩn các ngày đã qua" : `Hiện ${past.length} ngày đã qua`}
            </button>
          )}
          <ol className="mt-3 max-h-[32rem] space-y-3 overflow-y-auto">
            {shown.map(([date, tasks]) => (
              <li key={date} className={`rounded-lg border p-3 ${date === today ? "border-primary bg-primary-soft" : "border-line"}`}>
                <p className="flex justify-between gap-2 text-xs font-semibold">
                  <span>{date === today ? "Hôm nay" : dayLabel(date)}</span>
                  <span className="font-normal text-muted">{tasks.reduce((sum, t) => sum + t.minutes, 0)} phút</span>
                </p>
                <ul className="mt-2 space-y-2">
                  {tasks.map((task) => {
                    const { icon, text, href } = taskInfo(task, roadmap.id);
                    return (
                      <li key={task.id} className="flex gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0"
                          checked={pending === task.id ? !task.done : task.done}
                          disabled={busy}
                          onChange={(e) => {
                            setPending(task.id);
                            void send(`/tasks/${task.id}`, "PATCH", { done: e.target.checked }).finally(() => setPending(null));
                          }}
                          aria-label={`Đã xong: ${text}`}
                        />
                        <Link href={href} className={`min-w-0 wrap-anywhere hover:text-primary ${task.done ? "text-muted line-through" : ""}`}>{icon} {text}</Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
