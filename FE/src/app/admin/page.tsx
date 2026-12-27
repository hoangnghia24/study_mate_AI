"use client";

import { useEffect, useState } from "react";
import { AdminStats, api, errorText } from "@/lib/api";

function StatCard({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

type Day = AdminStats["daily"][number];

/** Biểu đồ cột 14 ngày cho một chỉ số (một màu, rê chuột để xem số liệu). */
function DailyBars({ title, days, field }: { title: string; days: Day[]; field: "users" | "notes" | "attempts" }) {
  const max = Math.max(1, ...days.map((d) => d[field]));
  const total = days.reduce((sum, d) => sum + d[field], 0);
  const label = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-semibold">{title}</h2>
        <span className="text-xs text-muted">{total} trong 14 ngày</span>
      </div>
      <div className="flex h-28 items-end gap-[2px] border-b border-line">
        {days.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end" title={`${label(d.date)}: ${d[field]}`}>
            <div
              className="w-full rounded-t bg-primary group-hover:bg-primary-dark"
              style={{ height: `${(d[field] / max) * 100}%`, minHeight: d[field] ? 4 : 0 }}
            />
            <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[10px] text-white group-hover:block">
              {label(d.date)}: {d[field]}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted">
        <span>{label(days[0].date)}</span>
        <span>Hôm nay</span>
      </div>
    </section>
  );
}

/** Trang quản trị: thống kê số liệu toàn trang web. */
export default function AdminStatsPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<AdminStats>("/admin/stats").then((res) => setStats(res.data)).catch((e) => setError(errorText(e)));
  }, []);

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!stats) return <p className="text-sm text-muted">Đang tải thống kê...</p>;

  const { totals, daily, topUsers } = stats;
  return (
    <div>
      <h1 className="text-3xl font-bold">Thống kê hệ thống</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Số liệu toàn bộ trang web StudyMate.</p>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tài khoản" value={totals.users} hint={`${totals.learners} người học · ${totals.admins} quản trị`} />
        <StatCard label="Hoạt động 7 ngày" value={totals.activeUsers7d} hint={`${totals.lockedUsers} tài khoản bị khóa`} />
        <StatCard label="Ghi chú" value={totals.notes} hint={`${totals.pdfNotes} từ tài liệu · ${totals.sharedNotes} đang chia sẻ`} />
        <StatCard label="Đã tóm tắt AI" value={totals.notesWithSummary} hint={`${totals.subjects} môn học`} />
        <StatCard label="Quiz đã tạo" value={totals.quizzes} hint={`${totals.questions} câu hỏi`} />
        <StatCard label="Lượt làm quiz" value={totals.attempts} />
        <StatCard label="Điểm trung bình" value={totals.averageScore === null ? "–" : `${totals.averageScore}%`} hint="tỷ lệ câu đúng" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <DailyBars title="Tài khoản mới" days={daily} field="users" />
        <DailyBars title="Ghi chú mới" days={daily} field="notes" />
        <DailyBars title="Lượt làm quiz" days={daily} field="attempts" />
      </div>

      <section className="card overflow-x-auto p-5">
        <h2 className="mb-3 font-semibold">Tài khoản tích cực nhất</h2>
        {topUsers.length === 0 ? (
          <p className="text-sm text-muted">Chưa có tài khoản nào.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted">
                <th className="pb-2">Tài khoản</th>
                <th className="pb-2 text-right">Ghi chú</th>
                <th className="pb-2 text-right">Quiz</th>
                <th className="pb-2 text-right">Lượt làm</th>
              </tr>
            </thead>
            <tbody>
              {topUsers.map((u) => (
                <tr key={u.id} className="border-t border-line">
                  <td className="py-2">
                    <p className="font-medium">{u.name}</p>
                    <p className="text-xs text-muted">{u.email}</p>
                  </td>
                  <td className="py-2 text-right">{u.notes}</td>
                  <td className="py-2 text-right">{u.quizzes}</td>
                  <td className="py-2 text-right">{u.attempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
