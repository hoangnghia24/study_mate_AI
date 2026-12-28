"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MathText } from "@/components/MathText";
import { QuestionQuote } from "@/components/SourceQuote";
import { useToast } from "@/components/ToastProvider";
import { AnswerInput } from "@/components/AnswerInput";
import { TypedAnswer } from "@/components/QuizResults";
import { api, errorText, formatDateTime, isTextType, Mistake, MistakeResult, TYPE_NAME } from "@/lib/api";

type Meta = { total: number; notes: { noteId: string; noteTitle: string; count: number }[] };

/**
 * Ôn câu sai: các câu trả lời sai ở lần làm quiz gần nhất, gom từ mọi quiz.
 * Trả lời lại đúng thì câu được đánh dấu đã thuộc và rời khỏi danh sách.
 */
export default function ReviewPage() {
  const [mistakes, setMistakes] = useState<Mistake[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ total: 0, notes: [] });
  const [noteId, setNoteId] = useState("");
  const [selected, setSelected] = useState<Record<string, string>>({});
  // Câu đang chờ chấm (câu trả lời ngắn do AI chấm nên mất vài giây).
  const [checking, setChecking] = useState("");
  const [results, setResults] = useState<Record<string, MistakeResult>>({});
  const [error, setError] = useState("");
  const toast = useToast();

  /** Tải danh sách (gọi lại sau khi đổi bộ lọc hoặc bấm "Làm mới"). */
  function load(filter: string) {
    api<Mistake[], Meta>(`/review/mistakes${filter ? `?noteId=${filter}` : ""}`)
      .then((res) => {
        setMistakes(res.data);
        setResults({});
        setSelected({});
        // Bộ lọc giữ danh sách ghi chú của lần tải không lọc.
        if (!filter && res.meta) setMeta(res.meta);
      })
      .catch((e) => setError(errorText(e)));
  }

  useEffect(() => {
    api<Mistake[], Meta>("/review/mistakes")
      .then((res) => {
        setMistakes(res.data);
        if (res.meta) setMeta(res.meta);
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  async function check(m: Mistake) {
    const answer = selected[m.questionId]?.trim();
    if (!answer || checking) return;
    setChecking(m.questionId);
    try {
      const body = isTextType(m.type) ? { text: answer } : { selectedKey: answer };
      const res = await api<MistakeResult>(`/review/mistakes/${m.questionId}`, { method: "POST", body });
      setResults((r) => ({ ...r, [m.questionId]: res.data }));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setChecking("");
    }
  }

  /** Người học so với đáp án mẫu và tự chấm câu gõ chữ là đúng. */
  async function markCorrect(m: Mistake) {
    try {
      await api(`/review/mistakes/${m.questionId}`, { method: "POST", body: { selfCorrect: true } });
      setResults((r) => ({ ...r, [m.questionId]: { ...r[m.questionId], isCorrect: true, gradedBy: "self" } }));
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function flag(m: Mistake) {
    try {
      await api(`/quizzes/${m.quizId}/questions/${m.questionId}`, { method: "PATCH", body: { flagged: true } });
      setMistakes((list) => list && list.filter((x) => x.questionId !== m.questionId));
      setMeta((old) => ({
        total: old.total - 1,
        notes: old.notes.map((n) => (n.noteId === m.noteId ? { ...n, count: n.count - 1 } : n)).filter((n) => n.count > 0),
      }));
      setResults((r) => Object.fromEntries(Object.entries(r).filter(([id]) => id !== m.questionId)));
      toast("Đã báo sai. Câu này không còn trong danh sách ôn, bạn sửa được ở trang Sửa quiz.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;

  const fixed = Object.values(results).filter((r) => r.isCorrect).length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Ôn câu sai</h1>
          <p className="mt-1 text-sm text-muted">
            Các câu bạn trả lời sai ở lần làm quiz gần nhất. Trả lời đúng lại thì câu được đánh dấu đã thuộc.
          </p>
          <Link href="/review/weak" className="mt-1 inline-block text-sm font-semibold text-primary hover:underline">
            Xem phần yếu và luyện bằng câu hỏi mới →
          </Link>
        </div>
        {meta.notes.length > 1 && (
          <select
            className="input w-auto"
            value={noteId}
            onChange={(e) => {
              setNoteId(e.target.value);
              load(e.target.value);
            }}
            aria-label="Lọc theo ghi chú"
          >
            <option value="">Tất cả ghi chú ({meta.total})</option>
            {meta.notes.map((n) => (
              <option key={n.noteId} value={n.noteId}>{n.noteTitle} ({n.count})</option>
            ))}
          </select>
        )}
      </div>

      {mistakes === null && <p className="text-sm text-muted">Đang tải...</p>}
      {mistakes?.length === 0 && (
        <div className="card p-8 text-center">
          <p className="text-4xl">🌟</p>
          <p className="mt-3 text-lg font-bold">Không có câu sai nào cần ôn</p>
          <p className="mt-1 text-sm text-muted">Làm quiz ở các ghi chú, câu trả lời sai sẽ được gom về đây.</p>
          <Link href="/notes" className="btn-primary mt-5">Đến ghi chú</Link>
        </div>
      )}
      {mistakes && mistakes.length > 0 && (
        <>
          <div className="card mb-6 flex flex-wrap items-center gap-6 p-4 text-sm">
            <span><b className="text-2xl text-danger">{mistakes.length - fixed}</b> câu cần ôn</span>
            <span><b className="text-2xl text-success">{fixed}</b> câu vừa sửa đúng</span>
            {Object.keys(results).length > 0 && (
              <button className="btn-outline ml-auto" onClick={() => load(noteId)}>Làm mới danh sách</button>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {mistakes.map((m, i) => {
              const result = results[m.questionId];
              return (
                <div key={m.questionId} className={`card p-5 ${result?.isCorrect ? "border-success" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="badge bg-red-50 text-danger">Câu {i + 1} · {TYPE_NAME[m.type]}</span>
                    <Link href={`/notes/${m.noteId}`} className="truncate text-xs text-muted hover:text-primary">📝 {m.noteTitle}</Link>
                  </div>
                  <p className="mb-3 mt-2 text-sm font-semibold"><MathText text={m.question} /></p>
                  {isTextType(m.type) && !result && (
                    <AnswerInput
                      type={m.type}
                      value={selected[m.questionId] ?? ""}
                      disabled={checking === m.questionId}
                      onChange={(text) => setSelected((s) => ({ ...s, [m.questionId]: text }))}
                      onEnter={() => check(m)}
                    />
                  )}
                  {isTextType(m.type) && result && <TypedAnswer result={result} />}
                  <div className="space-y-2">
                    {m.options.map((o) => {
                      const isPicked = selected[m.questionId] === o.key;
                      const style = result
                        ? o.key === result.correctKey
                          ? "border-success bg-primary-soft"
                          : isPicked
                            ? "border-danger bg-red-50"
                            : "border-line opacity-60"
                        : isPicked
                          ? "border-primary bg-primary-soft"
                          : "border-line hover:bg-canvas";
                      return (
                        <button
                          key={o.key}
                          disabled={!!result}
                          onClick={() => setSelected((s) => ({ ...s, [m.questionId]: o.key }))}
                          className={`flex w-full gap-2 rounded-lg border px-3 py-2 text-left text-sm ${style}`}
                        >
                          <span className="font-semibold">{o.key}.</span> <span className="min-w-0"><MathText text={o.text} /></span>
                        </button>
                      );
                    })}
                  </div>
                  {result ? (
                    <div className={`mt-3 rounded-lg px-3 py-2 text-xs ${result.isCorrect ? "bg-primary-soft text-success" : "bg-red-50 text-danger"}`}>
                      <p className="font-semibold">
                        {result.isCorrect ? "✓ Chính xác! Câu này đã được đánh dấu đã thuộc." : `✗ Chưa đúng.${result.correctKey ? ` Đáp án đúng: ${result.correctKey}` : ""}`}
                      </p>
                      {result.explanation && <p className="mt-1 text-ink"><MathText text={result.explanation} /></p>}
                      <QuestionQuote quote={result.quote} noteId={m.noteId} />
                      {result.text && !result.isCorrect && (
                        <button onClick={() => markCorrect(m)} className="mr-3 mt-2 font-semibold text-primary underline">Tính câu này là đúng</button>
                      )}
                      <button onClick={() => flag(m)} className="mt-2 text-muted underline hover:text-danger">⚑ Câu hỏi này sai</button>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="min-w-0 text-[11px] text-muted wrap-anywhere">
                        Lần trước {m.lastText ? `trả lời “${m.lastText.length > 60 ? `${m.lastText.slice(0, 60)}…` : m.lastText}”` : `chọn ${m.lastSelectedKey}`} · {formatDateTime(m.lastWrongAt)}
                      </span>
                      <button className="btn-primary px-3 py-1.5" disabled={!selected[m.questionId]?.trim() || !!checking} onClick={() => check(m)}>
                        {checking === m.questionId ? "Đang chấm..." : "Kiểm tra"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
