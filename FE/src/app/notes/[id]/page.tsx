"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SubjectBadge } from "@/components/SubjectBadge";
import { useSubjects } from "@/components/SubjectsProvider";
import { useToast } from "@/components/ToastProvider";
import { AiSummary, api, errorText, isAborted, formatDate, formatDateTime, Note, Quiz } from "@/lib/api";

export default function NoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { findSubject } = useSubjects();
  const toast = useToast();
  // Cho phép hủy chờ khi AI chạy chậm (AI vẫn có thể hoàn tất ở máy chủ).
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);

  const [note, setNote] = useState<Note | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [error, setError] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [quizError, setQuizError] = useState("");

  useEffect(() => {
    api<Note>(`/notes/${id}`).then((res) => setNote(res.data)).catch((e) => setError(errorText(e)));
    api<Quiz[]>(`/quizzes?noteId=${id}`).then((res) => setQuizzes(res.data)).catch(() => {});
  }, [id]);

  async function summarize() {
    setSummarizing(true);
    setSummaryError("");
    waiting.current = new AbortController();
    try {
      const res = await api<AiSummary>(`/notes/${id}/summary`, { method: "POST", signal: waiting.current.signal });
      setNote((n) => (n ? { ...n, aiSummary: res.data } : n));
      toast("Đã tạo bản tóm tắt mới.");
    } catch (e) {
      if (!isAborted(e)) setSummaryError(errorText(e)); // giữ nguyên bản tóm tắt cũ
    } finally {
      setSummarizing(false);
    }
  }

  async function createQuiz() {
    setCreatingQuiz(true);
    setQuizError("");
    waiting.current = new AbortController();
    try {
      const res = await api<Quiz>(`/notes/${id}/quizzes`, { method: "POST", signal: waiting.current.signal });
      router.push(`/quizzes/${res.data.id}`);
    } catch (e) {
      if (!isAborted(e)) setQuizError(errorText(e));
      setCreatingQuiz(false);
    }
  }

  function cancelWaiting() {
    waiting.current?.abort();
    toast("Đã hủy chờ. Nếu AI chạy xong, kết quả vẫn được lưu khi bạn tải lại trang.", "error");
  }

  async function remove() {
    if (!confirm("Xóa ghi chú này? Các quiz liên quan cũng sẽ bị xóa.")) return;
    try {
      await api(`/notes/${id}`, { method: "DELETE" });
      toast("Đã xóa ghi chú.");
      router.push("/notes");
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!note) return <p className="text-sm text-muted">Đang tải ghi chú...</p>;

  const attempts = quizzes.flatMap((q) => q.attempts);
  const best = attempts.length ? Math.max(...attempts.map((a) => a.score)) : null;

  return (
    <div>
      <Link href="/notes" className="text-sm text-muted hover:text-ink">← Tất cả ghi chú</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <SubjectBadge subject={findSubject(note.subjectId)} />
          <h1 className="mt-2 text-3xl font-bold">{note.title}</h1>
          <p className="mt-1 text-xs text-muted">Cập nhật {formatDate(note.updatedAt)} · Ghi chú văn bản</p>
        </div>
        <div className="flex gap-2">
          <Link href={`/notes/${id}/edit`} className="btn-outline">✎ Chỉnh sửa</Link>
          <button onClick={remove} className="btn-outline text-danger">🗑 Xóa</button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <article className="card whitespace-pre-wrap p-6 text-sm leading-7">{note.content}</article>

        <div className="space-y-4">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">✨ Tóm tắt AI</h2>
              {note.aiSummary && <span className="text-[11px] text-muted">{formatDateTime(note.aiSummary.generatedAt)}</span>}
            </div>
            {note.aiSummary ? (
              <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm">
                {note.aiSummary.points.map((point, i) => <li key={i}>{point}</li>)}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-muted">Chưa có bản tóm tắt. AI sẽ rút ra 3–7 ý chính từ ghi chú.</p>
            )}
            {summaryError && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{summaryError}</p>}
            <button onClick={summarize} disabled={summarizing} className="btn-ai w-full">
              {summarizing ? "AI đang tóm tắt..." : note.aiSummary ? "↻ Tóm tắt lại" : "✨ Tạo tóm tắt"}
            </button>
            {summarizing && <button onClick={cancelWaiting} className="mt-2 w-full text-xs text-muted underline">Hủy chờ</button>}
            <p className="mt-3 text-[11px] text-muted">Nội dung do AI tạo, hãy kiểm tra lại.</p>
          </section>

          <section className="card p-5">
            <h2 className="font-semibold">📋 Luyện tập với AI</h2>
            <p className="mb-4 mt-1 text-xs text-muted">5 câu hỏi · 4 lựa chọn mỗi câu</p>
            {quizError && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{quizError}</p>}
            <button onClick={createQuiz} disabled={creatingQuiz} className="btn-primary w-full">
              {creatingQuiz ? "AI đang tạo quiz..." : "+ Tạo quiz mới"}
            </button>
            {creatingQuiz && <button onClick={cancelWaiting} className="mt-2 w-full text-xs text-muted underline">Hủy chờ</button>}
          </section>

          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Lịch sử luyện tập</h2>
              {best !== null && <span className="badge bg-primary-soft text-primary">Cao nhất {best}/5</span>}
            </div>
            {quizzes.length === 0 && <p className="text-sm text-muted">Chưa có quiz nào.</p>}
            <ul className="space-y-2">
              {quizzes.map((quiz, i) => (
                <li key={quiz.id} className="rounded-lg border border-line p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Quiz {quizzes.length - i}</span>
                    <Link href={`/quizzes/${quiz.id}`} className="text-xs font-semibold text-primary">
                      {quiz.attempts.length ? "Làm lại" : "Làm bài"} →
                    </Link>
                  </div>
                  <p className="text-xs text-muted">{formatDateTime(quiz.createdAt)} · {quiz.attempts.length} lần làm</p>
                  {quiz.attempts.length > 0 && (
                    <p className="mt-1 text-xs">
                      Điểm: {quiz.attempts.map((a) => `${a.score}/${a.total}`).join(", ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
