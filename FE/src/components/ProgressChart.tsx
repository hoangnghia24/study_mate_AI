"use client";

import { useState } from "react";
import type { Stats } from "@/lib/api";

const LINE = "#0f7d62";
const DAY = 24 * 60 * 60 * 1000;
const WEEKS = 12;
const DAYS = 30;
const W = 640;
const H = 200;
const PAD = { left: 40, right: 44, top: 14, bottom: 26 };

type Point = { time: number; label: string; score: number; total: number };

/** Ngày hôm nay (giờ Việt Nam) dạng mốc UTC, cùng cách ghi với `date` từ backend. */
const today = () => Math.floor((Date.now() + 7 * 60 * 60 * 1000) / DAY) * DAY;
const shortDate = (time: number) => new Date(time).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const percent = (p: { score: number; total: number }) => Math.round((p.score / p.total) * 100);

/** Gộp theo ngày (30 ngày) hoặc theo tuần (12 tuần, tuần cuối kết thúc hôm nay). */
function group(rows: Stats["progress"], range: "days" | "weeks"): Point[] {
  const end = today();
  const size = range === "days" ? 1 : 7;
  const count = range === "days" ? DAYS : WEEKS;
  const points = new Map<number, Point>();
  for (const row of rows) {
    const back = Math.floor((end - Date.parse(row.date)) / DAY / size);
    if (back < 0 || back >= count || !row.total) continue;
    const time = end - back * size * DAY;
    const label = range === "days" ? shortDate(time) : `${shortDate(time - 6 * DAY)} – ${shortDate(time)}`;
    const p = points.get(back) ?? { time, label, score: 0, total: 0 };
    p.score += row.score;
    p.total += row.total;
    points.set(back, p);
  }
  return [...points.values()].sort((a, b) => a.time - b.time);
}

/** Môn có tỷ lệ đúng 2 tuần gần đây giảm từ 5 điểm phần trăm trở lên so với trước đó. */
function weaker(rows: Stats["progress"], subjects: Stats["bySubject"]) {
  const split = today() - 13 * DAY;
  return subjects.flatMap((s) => {
    const sum = { before: { score: 0, total: 0 }, recent: { score: 0, total: 0 } };
    for (const row of rows) {
      if (row.subjectId !== s.subjectId) continue;
      const part = Date.parse(row.date) >= split ? sum.recent : sum.before;
      part.score += row.score;
      part.total += row.total;
    }
    if (!sum.before.total || !sum.recent.total) return [];
    const drop = percent(sum.before) - percent(sum.recent);
    return drop >= 5 ? [{ name: s.name, from: percent(sum.before), to: percent(sum.recent) }] : [];
  });
}

/** Biểu đồ tỷ lệ trả lời đúng theo thời gian, lọc được theo môn. */
export function ProgressChart({ progress, subjects }: { progress: Stats["progress"]; subjects: Stats["bySubject"] }) {
  const [subjectId, setSubjectId] = useState("");
  const [range, setRange] = useState<"days" | "weeks">("days");
  const [active, setActive] = useState<number | null>(null);

  const points = group(subjectId ? progress.filter((r) => r.subjectId === subjectId) : progress, range);
  const end = today();
  const span = (range === "days" ? DAYS - 1 : (WEEKS - 1) * 7) * DAY;
  const x = (time: number) => PAD.left + ((time - (end - span)) / span) * (W - PAD.left - PAD.right);
  const y = (value: number) => PAD.top + (1 - value / 100) * (H - PAD.top - PAD.bottom);
  const hovered = active !== null ? points[active] : undefined;
  const last = points.at(-1);
  const warnings = weaker(progress, subjects);

  function onMove(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.time) - px) < Math.abs(x(points[best].time) - px)) best = i;
    });
    setActive(points.length ? best : null);
  }

  return (
    <section className="card mb-6 min-w-0 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Tiến bộ theo thời gian</h2>
          <p className="text-xs text-muted">Tỷ lệ trả lời đúng khi làm quiz</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto max-w-48 py-1.5" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setActive(null); }} aria-label="Lọc biểu đồ theo môn">
            <option value="">Tất cả môn</option>
            {subjects.map((s) => <option key={s.subjectId} value={s.subjectId}>{s.name}</option>)}
          </select>
          <select className="input w-auto py-1.5" value={range} onChange={(e) => { setRange(e.target.value as "days" | "weeks"); setActive(null); }} aria-label="Khoảng thời gian">
            <option value="days">30 ngày qua</option>
            <option value="weeks">12 tuần qua</option>
          </select>
        </div>
      </div>

      {points.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Chưa có lần làm quiz nào trong khoảng này.</p>
      ) : (
        <>
          <div className="relative">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="block w-full touch-pan-y"
              role="img"
              aria-label={`Biểu đồ tỷ lệ đúng, ${points.length} mốc, gần nhất ${percent(last!)}%`}
              onPointerMove={onMove}
              onPointerLeave={() => setActive(null)}
            >
              {[0, 50, 100].map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--color-line)" />
                  <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">{v}%</text>
                </g>
              ))}
              <text x={PAD.left} y={H - 6} fontSize="11" fill="var(--color-muted)">{shortDate(end - span)}</text>
              <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize="11" fill="var(--color-muted)">{shortDate(end)}</text>
              {hovered && <line x1={x(hovered.time)} x2={x(hovered.time)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-muted)" strokeDasharray="3 3" />}
              <polyline points={points.map((p) => `${x(p.time)},${y(percent(p))}`).join(" ")} fill="none" stroke={LINE} strokeWidth="2" strokeLinejoin="round" />
              {points.map((p, i) => (
                <circle key={p.time} cx={x(p.time)} cy={y(percent(p))} r={i === active ? 6 : 4} fill={LINE} stroke="#fff" strokeWidth="2" />
              ))}
              {last && <text x={x(last.time) + 9} y={y(percent(last)) + 4} fontSize="12" fontWeight="600" fill="var(--color-ink)">{percent(last)}%</text>}
            </svg>
            {hovered && (
              <div
                className="pointer-events-none absolute top-0 whitespace-nowrap rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs shadow"
                style={{ left: `${(x(hovered.time) / W) * 100}%`, transform: `translateX(${x(hovered.time) > W / 2 ? "calc(-100% - 10px)" : "10px"})` }}
              >
                <p className="text-muted">{hovered.label}</p>
                <p><b>{percent(hovered)}%</b> đúng ({hovered.score}/{hovered.total} câu)</p>
              </div>
            )}
          </div>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-muted">Xem dạng bảng</summary>
            <table className="mt-2 w-full max-w-sm">
              <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Thời gian</th><th className="text-right font-medium">Câu đúng</th><th className="text-right font-medium">Tỷ lệ</th></tr></thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.time} className="border-t border-line"><td className="py-1">{p.label}</td><td className="text-right">{p.score}/{p.total}</td><td className="text-right">{percent(p)}%</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      {warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-warning">
          {warnings.map((w) => <li key={w.name} className="wrap-anywhere">▼ {w.name}: 2 tuần gần đây đúng {w.to}%, trước đó {w.from}%. Nên ôn lại môn này.</li>)}
        </ul>
      )}
    </section>
  );
}
