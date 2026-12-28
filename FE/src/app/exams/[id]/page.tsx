"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { QuestionRunner } from "@/components/QuestionRunner";
import { QuizResults } from "@/components/QuizResults";
import { api, ApiError, errorText, Exam, QuestionResult } from "@/lib/api";
import { clearDraft, readDraft, saveDraft } from "@/lib/draft";

const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/** Làm bài thi có đồng hồ đếm ngược, hết giờ thì tự nộp. Bài đã nộp thì hiện kết quả. */
export default function ExamPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  // Bài đang làm được lưu trên trình duyệt, F5 không mất. Đồng hồ vẫn chạy theo giờ máy chủ.
  const draftKey = `exam:${user?.id}:${id}`;
  const [answers, setAnswers] = useState<Record<string, string>>(() => readDraft<Record<string, string>>(draftKey) ?? {});
  const [current, setCurrent] = useState(0);
  const [exam, setExam] = useState<Exam | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const sent = useRef(false);

  useEffect(() => {
    api<Exam>(`/exams/${id}`)
      .then((res) => {
        setSecondsLeft(res.data.secondsLeft);
        setExam(res.data);
      })
      .catch((e) => setError(errorText(e)));
  }, [id]);

  const submit = useCallback(async () => {
    if (sent.current) return;
    sent.current = true;
    setSubmitting(true);
    setError("");
    try {
      setExam((await api<Exam>(`/exams/${id}/submit`, { method: "POST", body: { answers } })).data);
      clearDraft(draftKey);
    } catch (e) {
      // Đã nộp ở tab khác: hiện kết quả của lần nộp đó.
      if (e instanceof ApiError && e.code === "EXAM_SUBMITTED") {
        clearDraft(draftKey);
        await api<Exam>(`/exams/${id}`).then((res) => setExam(res.data)).catch((err) => setError(errorText(err)));
      } else {
        sent.current = false;
        setError(errorText(e));
      }
    } finally {
      setSubmitting(false);
    }
  }, [id, answers, draftKey]);

  const running = Boolean(exam && !exam.submittedAt);
  useEffect(() => {
    if (!running) return;
    // Tính theo mốc kết thúc thay vì trừ dần, vì trình duyệt làm chậm bộ đếm ở tab ẩn.
    const end = Date.now() + exam!.secondsLeft * 1000;
    const timer = setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500);
    return () => clearInterval(timer);
  }, [running, exam]);

  const timeUp = running && secondsLeft === 0;
  const autoSubmitted = useRef(false);
  useEffect(() => {
    if (!timeUp || autoSubmitted.current) return;
    autoSubmitted.current = true; // mất mạng thì hiện lỗi, người dùng bấm nộp lại
    void submit();
  }, [timeUp, submit]);

  if (!exam) return error ? <p className="card p-6 text-danger">{error}</p> : <p className="text-sm text-muted">Đang tải bài thi...</p>;

  if (exam.submittedAt) {
    const results: QuestionResult[] = exam.questions.map((q) => ({
      questionId: q.id,
      type: q.type,
      question: q.question,
      options: q.options,
      noteTitle: q.noteTitle,
      selectedKey: q.selectedKey ?? null,
      correctKey: q.correctKey ?? null,
      text: q.text ?? null,
      acceptedAnswers: q.acceptedAnswers ?? [],
      gradedBy: q.gradedBy ?? null,
      feedback: q.feedback ?? "",
      isCorrect: q.isCorrect!,
      explanation: q.explanation ?? "",
      quote: q.quote,
      noteId: q.noteId,
    }));
    return (
      <div>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Kết quả thi thử</h1>
            <p className="mt-1 text-sm text-muted">{exam.total} câu · {exam.minutes} phút{exam.late && " · nộp sau khi hết giờ"}</p>
          </div>
          <Link href="/exams" className="btn-primary">Thi bài khác</Link>
        </div>
        <QuizResults score={exam.score ?? 0} total={exam.total} results={results} regradePath={(questionId) => `/exams/${id}/questions/${questionId}`} />
      </div>
    );
  }

  const missing = exam.questions.filter((q) => !answers[q.id]?.trim()).length;
  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Thi thử</h1>
          <p className="mt-1 text-sm text-muted">Hết giờ bài sẽ tự nộp. Câu bỏ trống tính là sai.</p>
        </div>
        <span
          role="timer"
          className={`rounded-lg px-4 py-2 text-xl font-bold tabular-nums ${secondsLeft <= 60 ? "bg-red-50 text-danger" : "bg-primary-soft text-primary"}`}
        >
          ⏱ {clock(secondsLeft)}
        </span>
      </div>
      <QuestionRunner
        questions={exam.questions}
        answers={answers}
        current={current}
        onMove={setCurrent}
        onAnswer={(questionId, key) => {
          if (timeUp) return;
          const next = { ...answers, [questionId]: key };
          setAnswers(next);
          saveDraft(draftKey, next);
        }}
      >
        {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
        <button
          className="btn-primary w-full"
          disabled={submitting}
          onClick={() => {
            if (!missing || timeUp || confirm(`Bạn còn ${missing} câu bỏ trống. Vẫn nộp bài?`)) void submit();
          }}
        >
          {submitting ? (exam.questions.some((q) => q.type === "short") ? "AI đang chấm..." : "Đang chấm...") : "✓ Nộp bài thi"}
        </button>
      </QuestionRunner>
    </div>
  );
}
