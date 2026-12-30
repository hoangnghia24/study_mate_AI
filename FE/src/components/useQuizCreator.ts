"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, codeText, errorText, isAborted, type QuestionType, type Quiz, type QuizJob } from "@/lib/api";
import { useJobs } from "./JobsProvider";
import { useToast } from "./ToastProvider";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type QuizRequest = { count: number; types: QuestionType[]; /** Chỉ hỏi về các chủ đề này (quiz theo phần yếu). */ topics?: string[] };

/** Tạo quiz bằng AI, chờ việc nền nếu có rồi mở quiz vừa tạo. Dùng ở trang ghi chú và trang Phần yếu. */
export function useQuizCreator() {
  const router = useRouter();
  const toast = useToast();
  const { refresh, watch } = useJobs();
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  // Tiến độ khi quiz được tạo ở nền.
  const [job, setJob] = useState<Pick<QuizJob, "message" | "progress"> | null>(null);

  const create = useCallback(async (noteId: string, body: QuizRequest) => {
    setCreating(true);
    setError("");
    const { signal } = (waiting.current = new AbortController());
    let unwatch = () => {};
    try {
      // Quiz ngắn một dạng câu trả về ngay; quiz lớn hoặc nhiều dạng trả về job chạy nền, cần hỏi tiến độ.
      const res = await api<Quiz | QuizJob>(`/notes/${noteId}/quizzes`, {
        method: "POST", body, signal, onWait: (message) => setJob({ message, progress: 0 }),
      });
      let quizId = res.data.id;
      if ("status" in res.data) {
        let current: QuizJob = res.data;
        setJob(current);
        unwatch = watch(current.id); // trang này tự báo khi xong
        void refresh();
        let failures = 0;
        while (current.status === "running") {
          await sleep(2000);
          if (signal.aborted) throw new ApiError("ABORTED", "Đã hủy chờ.");
          try {
            current = (await api<QuizJob>(`/notes/quiz-jobs/${current.id}`, { signal })).data;
            failures = 0;
            setJob(current);
          } catch (e) {
            // Mạng chập chờn thì thử lại vài lần trước khi báo lỗi.
            if (isAborted(e) || ++failures >= 5 || (e instanceof ApiError && e.code === "JOB_NOT_FOUND")) throw e;
          }
        }
        if (current.status === "failed" || !current.quizId) {
          const { code, message } = current.error ?? { code: "INTERNAL_ERROR", message: "Không tạo được quiz." };
          throw new ApiError(code, codeText(code, message));
        }
        quizId = current.quizId;
        if (current.created < current.count) toast(current.message, "error");
      } else if (res.data.questions.length < body.count) {
        toast(`Ghi chú chỉ đủ ý cho ${res.data.questions.length}/${body.count} câu.`, "error");
      }
      router.push(`/quizzes/${quizId}`);
    } catch (e) {
      // Hủy chờ hoặc rời trang: từ đây việc nền báo ở đầu trang.
      if (isAborted(e)) unwatch();
      else setError(errorText(e));
      setCreating(false);
      setJob(null);
    }
  }, [refresh, router, toast, watch]);

  const cancel = useCallback(() => {
    waiting.current?.abort();
    toast("Đã hủy chờ. Nếu AI chạy xong, kết quả vẫn được lưu.", "error");
  }, [toast]);

  return { create, cancel, creating, error, job };
}
