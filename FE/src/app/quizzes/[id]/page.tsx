"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { QuestionRunner } from "@/components/QuestionRunner";
import { QuizResults } from "@/components/QuizResults";
import { clearDraft, readDraft, saveDraft } from "@/lib/draft";
import { api, errorText, isTextType, Quiz, SubmitResult } from "@/lib/api";

export default function QuizPage() {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  // Bài đang làm dở được lưu trên trình duyệt để F5 hay rời trang không bị mất.
  const { user } = useAuth();
  const draftKey = `quiz:${user?.id}:${id}`;
  const [draft, setDraft] = useState(() => readDraft<{ answers: Record<string, string>; current: number }>(draftKey));
  const [answers, setAnswers] = useState<Record<string, string>>(draft?.answers ?? {});
  const [current, setCurrent] = useState(draft?.current ?? 0);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Quiz>(`/quizzes/${id}`).then((res) => setQuiz(res.data)).catch((e) => setError(errorText(e)));
  }, [id]);

  useEffect(() => {
    if (result || !Object.keys(answers).length) clearDraft(draftKey);
    else saveDraft(draftKey, { answers, current });
  }, [draftKey, answers, current, result]);

  async function submit() {
    if (!quiz) return;
    const missing = quiz.questions.filter((q) => !answers[q.id]?.trim()).length;
    if (missing > 0) {
      setError(`Bạn còn ${missing} câu chưa trả lời.`);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const body = { answers: quiz.questions.map((q) => ({ questionId: q.id, [isTextType(q.type) ? "text" : "selectedKey"]: answers[q.id] })) };
      const res = await api<SubmitResult>(`/quizzes/${id}/submit`, { method: "POST", body });
      setResult(res.data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSubmitting(false);
    }
  }

  function retry() {
    setAnswers({});
    setCurrent(0);
    setResult(null);
    setDraft(null);
    setError("");
  }

  if (!quiz) return error ? <p className="card p-6 text-danger">{error}</p> : <p className="text-sm text-muted">Đang tải quiz...</p>;

  if (result) {
    return (
      <div>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Kết quả luyện tập</h1>
            <p className="mt-1 text-sm text-muted">Quiz {result.total} câu hỏi</p>
          </div>
          <div className="flex gap-2">
            <Link href={`/notes/${quiz.noteId}`} className="btn-outline">Về ghi chú</Link>
            <button onClick={retry} className="btn-primary">↻ Làm lại quiz</button>
          </div>
        </div>

        <QuizResults
          noteId={quiz.noteId}
          score={result.score}
          total={result.total}
          results={result.results}
          quizId={id}
          regradePath={(questionId) => `/quizzes/${id}/attempts/${result.attemptIndex}/answers/${questionId}`}
          flagged={quiz.questions.filter((q) => q.flagged).map((q) => q.id)}
        />
      </div>
    );
  }

  return (
    <div>
      <Link href={`/notes/${quiz.noteId}`} className="text-sm text-muted hover:text-ink">← Quay lại ghi chú</Link>
      <div className="mb-6 mt-3 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold">Luyện tập</h1>
          <p className="mt-1 text-sm text-muted">Quiz {quiz.questions.length} câu · Trả lời hết các câu rồi nộp bài</p>
          {quiz.focusTopics.length > 0 && <p className="mt-1 text-sm wrap-anywhere">🎯 Luyện phần yếu: <b>{quiz.focusTopics.join(", ")}</b></p>}
        </div>
        <span className="badge bg-violet-soft text-violet">Quiz do AI tạo</span>
      </div>

      {draft && (
        <p className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm">
          Đã khôi phục bài bạn đang làm dở. <button onClick={retry} className="font-semibold text-primary underline">Làm lại từ đầu</button>
        </p>
      )}
      <QuestionRunner
        questions={quiz.questions}
        answers={answers}
        current={current}
        onMove={setCurrent}
        onAnswer={(questionId, key) => {
          setAnswers((old) => ({ ...old, [questionId]: key }));
          setError("");
        }}
      >
          {error && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-warning">{error}</p>}
          <button onClick={submit} disabled={submitting} className="btn-primary w-full">
            {submitting ? (quiz.questions.some((q) => q.type === "short") ? "AI đang chấm..." : "Đang chấm...") : "✓ Nộp bài"}
          </button>
          <p className="mt-3 text-[11px] text-muted">Kết quả và giải thích chỉ xuất hiện sau khi nộp bài.</p>
      </QuestionRunner>
    </div>
  );
}
