"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useJobs } from "@/components/JobsProvider";
import { RoadmapPlan } from "@/components/RoadmapPlan";
import { RoadmapStageCard } from "@/components/RoadmapStageCard";
import { useToast } from "@/components/ToastProvider";
import { useTitle } from "@/components/PageTitle";
import { api, errorText, Roadmap } from "@/lib/api";

/** Một lộ trình: các chặng xếp theo thứ tự học, lịch ôn theo ngày thi và các ghi chú gốc. */
export default function RoadmapPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { doneCount } = useJobs();
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  useTitle(roadmap?.title);
  const [error, setError] = useState("");

  // Tìm hiểu thêm xong ở nền (sau khi rời trang rồi quay lại) thì tự hiện kết quả.
  useEffect(() => {
    api<Roadmap>(`/roadmaps/${id}`).then((res) => setRoadmap(res.data)).catch((e) => setError(errorText(e)));
  }, [id, doneCount]);

  // Link từ lịch ở trang Tổng quan trỏ thẳng tới một chặng, nhưng chặng chỉ có sau khi tải xong.
  const loaded = roadmap !== null;
  useEffect(() => {
    if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [loaded]);

  async function remove() {
    if (!confirm("Xóa lộ trình này cùng lịch ôn? Ghi chú gốc không bị ảnh hưởng.")) return;
    try {
      await api(`/roadmaps/${id}`, { method: "DELETE" });
      toast("Đã xóa lộ trình.");
      router.push("/roadmaps");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!roadmap) return <p className="text-sm text-muted">Đang tải lộ trình...</p>;

  const percent = Math.round((roadmap.done / roadmap.topics) * 100);

  return (
    <div>
      <Link href="/roadmaps" className="text-sm text-muted hover:text-ink">← Tất cả lộ trình</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold wrap-anywhere">{roadmap.title}</h1>
          <div className="mt-3 h-2 max-w-md overflow-hidden rounded-full bg-line">
            <div className="h-full bg-success transition-all" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">Đã học {roadmap.done}/{roadmap.topics} chủ đề ({percent}%) · Lộ trình do AI lập, hãy kiểm tra lại.</p>
        </div>
        <button onClick={remove} className="btn-outline text-danger">🗑 Xóa</button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <ol className="relative order-2 min-w-0 space-y-5 before:absolute before:bottom-4 before:left-4 before:top-4 before:w-px before:bg-line lg:order-1">
          {roadmap.stages.map((stage, i) => (
            <RoadmapStageCard key={stage.id} roadmap={roadmap} stage={stage} number={i + 1} onChange={setRoadmap} onError={(message) => toast(message, "error")} />
          ))}
        </ol>
        <div className="order-1 space-y-4 lg:order-2">
          <RoadmapPlan roadmap={roadmap} onChange={setRoadmap} />
          <section id="notes" className="card p-5">
            <h2 className="font-semibold">📝 Ghi chú trong lộ trình</h2>
            <p className="mb-3 mt-1 text-xs text-muted">Mở ghi chú để làm quiz, hoặc ôn cả bộ thẻ trước ngày thi.</p>
            <ul className="space-y-2 text-sm">
              {roadmap.notes.map((note) => (
                <li key={note.id} className="rounded-lg border border-line p-3">
                  <Link href={`/notes/${note.id}`} className="font-medium wrap-anywhere hover:text-primary">{note.title}</Link>
                  <p className="mt-1 flex gap-3 text-xs font-semibold text-primary">
                    <Link href={`/notes/${note.id}`}>📋 Làm quiz</Link>
                    <Link href={`/notes/${note.id}/flashcards`}>🃏 Ôn thẻ</Link>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
