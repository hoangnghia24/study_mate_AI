"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorText, formatDate, Roadmap, RoadmapStage } from "@/lib/api";
import { MathText } from "./MathText";
import { useRoadmapJob } from "@/lib/useRoadmapJob";

/** Một chặng: các chủ đề từ ghi chú (đánh dấu khi học xong) và phần tìm hiểu thêm trên mạng, tách riêng nhau. */
export function RoadmapStageCard({ roadmap, stage, number, onChange, onError }: {
  roadmap: Roadmap;
  stage: RoadmapStage;
  number: number;
  onChange: (roadmap: Roadmap) => void;
  onError: (message: string) => void;
}) {
  const { job, run } = useRoadmapJob();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  // Dấu vừa bấm hiện ngay, không đợi máy chủ trả lời.
  const [pending, setPending] = useState<{ id: string; done: boolean } | null>(null);
  const done = stage.topics.filter((t) => t.done).length;
  const complete = done === stage.topics.length;

  async function toggle(topicId: string, value: boolean) {
    setPending({ id: topicId, done: value });
    try {
      onChange((await api<Roadmap>(`/roadmaps/${roadmap.id}/topics/${topicId}`, { method: "PATCH", body: { done: value } })).data);
    } catch (e) {
      onError(errorText(e));
    } finally {
      setPending(null);
    }
  }

  async function explore() {
    setStarting(true);
    setError("");
    try {
      if (await run(`/roadmaps/${roadmap.id}/stages/${stage.id}/explore`)) onChange((await api<Roadmap>(`/roadmaps/${roadmap.id}`)).data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStarting(false);
    }
  }

  return (
    <li id={`stage-${stage.id}`} className="relative scroll-mt-4 pl-12">
      <span
        className={`absolute left-0 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${complete ? "bg-success text-white" : "bg-primary-soft text-primary"}`}
        aria-hidden
      >
        {complete ? "✓" : number}
      </span>
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 text-lg font-semibold wrap-anywhere">Chặng {number}: {stage.title}</h2>
          <span className="shrink-0 text-xs text-muted">
            {done}/{stage.topics.length} chủ đề · khoảng {stage.topics.reduce((sum, t) => sum + t.minutes, 0)} phút
          </span>
        </div>
        {stage.goal && <p className="mt-1 text-sm text-muted">🎯 <MathText text={stage.goal} /></p>}

        <ul className="mt-4 space-y-3">
          {stage.topics.map((topic) => (
            <li key={topic.id} className="flex gap-3 rounded-lg border border-line p-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0"
                checked={pending?.id === topic.id ? pending.done : topic.done}
                disabled={pending !== null}
                onChange={(e) => toggle(topic.id, e.target.checked)}
                aria-label={`Đã học “${topic.title}”`}
              />
              <div className="min-w-0 flex-1 text-sm">
                <p className={`font-semibold wrap-anywhere ${topic.done ? "text-muted" : ""}`}><MathText text={topic.title} /></p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {topic.points.map((p, i) => <li key={i} className="wrap-anywhere"><MathText text={p} /></li>)}
                </ul>
                <p className="mt-2 text-xs text-muted">
                  khoảng {topic.minutes} phút ·{" "}
                  {topic.noteId
                    ? <Link href={`/notes/${topic.noteId}`} className="font-medium text-primary wrap-anywhere hover:underline">📝 {topic.noteTitle}</Link>
                    : "ghi chú gốc đã bị xóa"}
                </p>
              </div>
            </li>
          ))}
        </ul>

        {(roadmap.searchProvider || stage.web) && (
          <div className="mt-4 rounded-lg bg-violet-soft p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-violet">🌐 Tìm hiểu thêm trên mạng</h3>
              {stage.web && <span className="text-[11px] text-muted">{formatDate(stage.web.searchedAt)}</span>}
            </div>
            {!stage.web && (
              <p className="mt-1 text-xs text-muted">
                AI tìm trang liên quan qua {roadmap.searchProvider} và tóm tắt phần giúp bạn hiểu sâu hơn. Chỉ từ khóa và tên chặng, tên chủ đề được gửi đi, không gửi nội dung ghi chú.
              </p>
            )}
            {stage.web?.sources.length === 0 && <p className="mt-2 text-xs text-muted">Không tìm thấy trang nào phù hợp với chặng này.</p>}
            {stage.web && stage.web.sources.length > 0 && (
              <>
                <p className="mt-1 text-xs text-muted">Nội dung ngoài tài liệu của bạn, do AI tóm tắt. Hãy mở trang gốc để kiểm tra lại.</p>
                <ul className="mt-3 space-y-3">
                  {stage.web.sources.map((source) => (
                    <li key={source.url} className="rounded-lg bg-white p-3">
                      <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary wrap-anywhere hover:underline">
                        {source.title} ↗
                      </a>
                      <span className="ml-2 text-xs text-muted">{new URL(source.url).hostname}</span>
                      <ul className="mt-1 list-disc space-y-1 pl-5">
                        {source.points.map((p, i) => <li key={i} className="wrap-anywhere"><MathText text={p} /></li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
            {job && (
              <div className="mt-3" aria-live="polite">
                <div className="h-2 overflow-hidden rounded-full bg-white">
                  <div className="h-full bg-violet transition-all" style={{ width: `${Math.max(3, job.progress)}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted">{job.message} Bạn có thể rời trang, kết quả vẫn được lưu.</p>
              </div>
            )}
            {roadmap.searchProvider && !job && (
              <button onClick={explore} disabled={starting} className={`${stage.web ? "btn-outline" : "btn-ai"} mt-3`}>
                {starting ? "Đang bắt đầu..." : stage.web ? "↻ Tìm lại" : "🌐 Tìm hiểu thêm"}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
