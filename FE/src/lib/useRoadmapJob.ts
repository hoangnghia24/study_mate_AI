"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useJobs } from "@/components/JobsProvider";
import { api, ApiError, codeText, RoadmapJob } from "./api";

const POLL_MS = 2000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Bắt đầu một việc nền của lộ trình rồi chờ tới khi xong. Trả về job đã xong, hoặc null nếu người dùng rời trang
 * (khi đó việc vẫn chạy và được báo ở đầu trang). Việc thất bại thì ném ApiError.
 */
export function useRoadmapJob() {
  const { refresh, watch } = useJobs();
  const [job, setJob] = useState<RoadmapJob | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const run = useCallback(async (path: string, body?: unknown): Promise<RoadmapJob | null> => {
    let current = (await api<RoadmapJob>(path, { method: "POST", body })).data;
    const unwatch = watch(current.id); // trang này tự báo khi xong
    void refresh();
    let failures = 0;
    try {
      while (current.status === "running") {
        setJob(current);
        await sleep(POLL_MS);
        if (!active.current) {
          unwatch();
          return null;
        }
        try {
          current = (await api<RoadmapJob>(`/roadmaps/jobs/${current.id}`)).data;
          failures = 0;
        } catch (e) {
          // Mạng chập chờn thì thử lại vài lần trước khi báo lỗi.
          if (++failures >= 5 || (e instanceof ApiError && e.code === "JOB_NOT_FOUND")) throw e;
        }
      }
    } finally {
      setJob(null);
    }
    if (current.status === "failed") {
      const { code, message } = current.error ?? { code: "INTERNAL_ERROR", message: "Đã xảy ra lỗi." };
      throw new ApiError(code, codeText(code, message));
    }
    return current;
  }, [refresh, watch]);

  return { job, run };
}
