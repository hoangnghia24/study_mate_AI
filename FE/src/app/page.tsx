"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PlanToday } from "@/components/PlanToday";
import { ProgressChart } from "@/components/ProgressChart";
import { api, errorText, formatDateTime, Stats } from "@/lib/api";

function StatCard({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Trang Tổng quan: tiến độ học tập theo môn và các lần làm quiz gần đây. */
export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Stats>("/stats").then((res) => setStats(res.data)).catch((e) => setError(errorText(e)));
  }, []);

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!stats) return <p className="text-sm text-muted">Đang tải thống kê...</p>;

  const { totals, bySubject, recentAttempts, progress } = stats;
  const pct = (value: number | null) => (value === null ? "–" : `${value}%`);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Tổng quan học tập</h1>
          <p className="mt-1 text-sm text-muted">Theo dõi ghi chú, quiz và điểm số của bạn theo từng môn.</p>
        </div>
        <Link href="/notes/new" className="btn-primary">+ Tạo ghi chú</Link>
      </div>

      <PlanToday />

      {totals.mistakes > 0 && (
        <Link href="/review" className="card mb-6 flex items-center justify-between gap-4 border-amber-200 bg-amber-50 p-4 hover:shadow-sm">
          <span className="text-sm">
            🎯 Bạn có <b>{totals.mistakes} câu trả lời sai</b> cần ôn lại.
          </span>
          <span className="shrink-0 text-sm font-semibold text-warning">Ôn ngay →</span>
        </Link>
      )}

      {totals.dueCards > 0 && (
        <Link href="/review/flashcards" className="card mb-6 flex items-center justify-between gap-4 bg-violet-soft p-4 hover:shadow-sm">
          <span className="text-sm">
            🃏 Hôm nay có <b>{totals.dueCards} thẻ ghi nhớ</b> tới ngày ôn.
          </span>
          <span className="shrink-0 text-sm font-semibold text-violet">Ôn thẻ →</span>
        </Link>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Ghi chú" value={totals.notes} hint={`${totals.subjects} môn học`} />
        <StatCard label="Đã tóm tắt AI" value={totals.notesWithSummary} hint={`trên ${totals.notes} ghi chú`} />
        <StatCard label="Quiz đã tạo" value={totals.quizzes} hint={`${totals.attempts} lần làm bài`} />
        <StatCard label="Điểm trung bình" value={pct(totals.averageScore)} hint="tỷ lệ câu đúng" />
      </div>

      {totals.attempts > 0 && <ProgressChart progress={progress} subjects={bySubject} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="card min-w-0 p-5">
          <h2 className="mb-4 font-semibold">Theo môn học</h2>
          {bySubject.length === 0 && <p className="text-sm text-muted">Chưa có môn học nào.</p>}
          <ul className="space-y-4">
            {bySubject.map((s) => (
              <li key={s.subjectId}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Link href={`/notes?subjectId=${s.subjectId}`} className="flex items-center gap-2 font-medium hover:text-primary">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className="wrap-anywhere">{s.name}</span>
                  </Link>
                  <span className="text-xs text-muted">
                    {s.notes} ghi chú · {s.quizzes} quiz · {s.attempts} lần làm · TB {pct(s.averageScore)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full rounded-full" style={{ width: `${s.averageScore ?? 0}%`, backgroundColor: s.color }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card min-w-0 p-5">
          <h2 className="mb-4 font-semibold">Lần làm quiz gần đây</h2>
          {recentAttempts.length === 0 && (
            <p className="text-sm text-muted">Chưa làm quiz nào. Mở một ghi chú và bấm “Tạo quiz mới” để bắt đầu.</p>
          )}
          <ul className="space-y-2">
            {recentAttempts.map((a, i) => (
              <li key={i} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
                <div className="min-w-0">
                  {a.noteId
                    ? <Link href={`/notes/${a.noteId}`} className="block truncate font-medium hover:text-primary">{a.noteTitle}</Link>
                    : <span className="block truncate text-muted">Ghi chú không còn được chia sẻ</span>}
                  <p className="text-xs text-muted">{formatDateTime(a.submittedAt)}</p>
                </div>
                <span className={`badge shrink-0 ${a.score >= a.total * 0.8 ? "bg-primary-soft text-primary" : "bg-canvas text-muted"}`}>
                  {a.score}/{a.total}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
