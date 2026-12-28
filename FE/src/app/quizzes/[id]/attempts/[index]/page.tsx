"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { QuizResults } from "@/components/QuizResults";
import { api, AttemptDetail, errorText, formatDateTime, Quiz } from "@/lib/api";

/** Xem lại một lần làm quiz cũ: đáp án đã chọn, đáp án đúng và giải thích. */
export default function AttemptPage() {
  const { id, index } = useParams<{ id: string; index: string }>();
  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api<AttemptDetail>(`/quizzes/${id}/attempts/${index}`), api<Quiz>(`/quizzes/${id}`)])
      .then(([a, q]) => {
        setAttempt(a.data);
        setQuiz(q.data);
      })
      .catch((e) => setError(errorText(e)));
  }, [id, index]);

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!attempt || !quiz) return <p className="text-sm text-muted">Đang tải kết quả...</p>;

  return (
    <div>
      <Link href={`/notes/${attempt.noteId}`} className="text-sm text-muted hover:text-ink">← Quay lại ghi chú</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Xem lại lần làm {Number(index) + 1}</h1>
          <p className="mt-1 text-sm text-muted">Nộp lúc {formatDateTime(attempt.submittedAt)}</p>
        </div>
        <Link href={`/quizzes/${id}`} className="btn-primary">↻ Làm lại quiz</Link>
      </div>
      {attempt.deletedQuestions > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-warning">{attempt.deletedQuestions} câu của lần làm này đã bị xóa khỏi quiz.</p>
      )}
      <QuizResults
        score={attempt.score}
        total={attempt.total}
        results={attempt.results}
        quizId={id}
        regradePath={(questionId) => `/quizzes/${id}/attempts/${index}/answers/${questionId}`}
        noteId={attempt.noteId}
        flagged={quiz.questions.filter((q) => q.flagged).map((q) => q.id)}
      />
    </div>
  );
}
