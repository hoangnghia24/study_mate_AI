"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorText, Quiz, SubmitResult } from "@/lib/api";

export default function QuizPage() {
  const { id } = useParams<{ id: string }>();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Quiz>(`/quizzes/${id}`).then((res) => setQuiz(res.data)).catch((e) => setError(errorText(e)));
  }, [id]);

  async function submit() {
    if (!quiz) return;
    const missing = quiz.questions.length - Object.keys(answers).length;
    if (missing > 0) {
      setError(`Bạn còn ${missing} câu chưa chọn đáp án.`);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const body = { answers: quiz.questions.map((q) => ({ questionId: q.id, selectedKey: answers[q.id] })) };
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

        <div className="card mb-6 flex flex-wrap items-center gap-6 p-6">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-primary text-xl font-bold">
            {result.score}/{result.total}
          </div>
          <div className="flex-1">
            <p className="text-lg font-bold">{result.score >= result.total * 0.8 ? "Làm tốt lắm!" : "Cố gắng thêm nhé!"}</p>
            <p className="text-sm text-muted">Bạn đã trả lời đúng {result.score} trong {result.total} câu hỏi.</p>
          </div>
          <div className="flex gap-8 border-l border-line pl-6">
            <div><p className="text-2xl font-bold text-success">{result.score}</p><p className="text-xs text-muted">Câu đúng</p></div>
            <div><p className="text-2xl font-bold text-danger">{result.total - result.score}</p><p className="text-xs text-muted">Câu sai</p></div>
          </div>
        </div>

        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Giải thích từng câu</h2>
          <span className="text-xs text-muted">Nội dung AI cần được kiểm tra lại.</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {result.results.map((r, i) => (
            <div key={r.questionId} className="card p-4">
              <span className={`badge ${r.isCorrect ? "bg-primary-soft text-success" : "bg-red-50 text-danger"}`}>
                Câu {i + 1} · {r.isCorrect ? "Đúng" : "Sai"}
              </span>
              <p className="mt-2 text-sm font-semibold">{r.question}</p>
              <p className={`mt-1 text-xs font-medium ${r.isCorrect ? "text-success" : "text-danger"}`}>
                Bạn chọn: {r.selectedKey} · Đáp án đúng: {r.correctKey}
              </p>
              <p className="mt-2 text-xs text-muted">{r.explanation}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const question = quiz.questions[current];
  const answered = Object.keys(answers).length;

  return (
    <div>
      <Link href={`/notes/${quiz.noteId}`} className="text-sm text-muted hover:text-ink">← Quay lại ghi chú</Link>
      <div className="mb-6 mt-3 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold">Luyện tập</h1>
          <p className="mt-1 text-sm text-muted">Quiz {quiz.questions.length} câu · Chọn một đáp án cho mỗi câu</p>
        </div>
        <span className="badge bg-violet-soft text-violet">Quiz do AI tạo</span>
      </div>

      <div className="card mb-6 p-4">
        <div className="mb-2 flex justify-between text-xs">
          <span className="text-muted">Tiến độ</span>
          <span className="font-semibold">{answered}/{quiz.questions.length} đã trả lời</span>
        </div>
        <div className="h-2 rounded-full bg-canvas">
          <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${(answered / quiz.questions.length) * 100}%` }} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="card p-6">
          <span className="badge bg-canvas text-muted">Câu {current + 1} / {quiz.questions.length}</span>
          <p className="mb-5 mt-3 text-lg font-semibold">{question.question}</p>
          <div className="space-y-3">
            {question.options.map((option) => {
              const selected = answers[question.id] === option.key;
              return (
                <button
                  key={option.key}
                  onClick={() => setAnswers({ ...answers, [question.id]: option.key })}
                  className={`flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition ${
                    selected ? "border-primary bg-primary-soft" : "border-line hover:bg-canvas"
                  }`}
                >
                  <span className={`h-4 w-4 rounded-full border-2 ${selected ? "border-primary bg-primary" : "border-line"}`} />
                  <span className="font-semibold">{option.key}.</span> {option.text}
                </button>
              );
            })}
          </div>
          <div className="mt-6 flex justify-between">
            <button className="btn-outline" disabled={current === 0} onClick={() => setCurrent(current - 1)}>← Câu trước</button>
            <button className="btn-outline" disabled={current === quiz.questions.length - 1} onClick={() => setCurrent(current + 1)}>Câu tiếp →</button>
          </div>
        </div>

        <aside className="card h-fit p-5">
          <h2 className="mb-3 font-semibold">Danh sách câu hỏi</h2>
          <div className="mb-4 flex max-h-72 flex-wrap gap-2 overflow-y-auto p-1">
            {quiz.questions.map((q, i) => (
              <button
                key={q.id}
                onClick={() => setCurrent(i)}
                className={`h-9 w-9 rounded-lg text-sm font-semibold ${
                  answers[q.id] ? "bg-primary text-white" : "border border-line"
                } ${i === current ? "ring-2 ring-primary ring-offset-2" : ""}`}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {error && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-warning">{error}</p>}
          <button onClick={submit} disabled={submitting} className="btn-primary w-full">
            {submitting ? "Đang chấm..." : "✓ Nộp bài"}
          </button>
          <p className="mt-3 text-[11px] text-muted">Kết quả và giải thích chỉ xuất hiện sau khi nộp bài.</p>
        </aside>
      </div>
    </div>
  );
}
