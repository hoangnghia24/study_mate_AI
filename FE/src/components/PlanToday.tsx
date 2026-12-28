"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, RoadmapToday } from "@/lib/api";
import { daysLeftText, taskInfo } from "@/lib/plan";

/** Việc ôn hôm nay theo lịch của các lộ trình có ngày thi, hiện ở trang Tổng quan. */
export function PlanToday() {
  const [plans, setPlans] = useState<RoadmapToday[]>([]);

  useEffect(() => {
    api<RoadmapToday[]>("/roadmaps/today").then((res) => setPlans(res.data)).catch(() => {});
  }, []);

  if (!plans.length) return null;
  return (
    <section className="card mb-6 p-5">
      <h2 className="mb-3 font-semibold">📅 Kế hoạch ôn hôm nay</h2>
      <ul className="space-y-4">
        {plans.map((plan) => (
          <li key={plan.id} className="text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Link href={`/roadmaps/${plan.id}`} className="font-semibold wrap-anywhere hover:text-primary">{plan.title}</Link>
              <span className="badge bg-primary-soft text-primary">{daysLeftText(plan.daysLeft ?? 0)}</span>
              {plan.late > 0 && (
                <Link href={`/roadmaps/${plan.id}`} className="badge bg-amber-50 text-warning">{plan.late} việc bị trễ, xếp lại lịch →</Link>
              )}
            </p>
            {plan.tasks.length === 0 && <p className="mt-1 text-xs text-muted">Hôm nay không có việc nào trong lịch.</p>}
            <ul className="mt-1 space-y-1">
              {plan.tasks.map((task) => {
                const { icon, text, href } = taskInfo(task, plan.id);
                return (
                  <li key={task.id} className={task.done ? "text-muted line-through" : ""}>
                    <Link href={href} className="wrap-anywhere hover:text-primary">{task.done ? "✓" : icon} {text}</Link>
                    <span className="text-xs text-muted"> · {task.minutes} phút</span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
