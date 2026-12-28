"use client";

import { useState } from "react";
import { api, errorText, isTextType, type QuestionResult, TYPE_NAME } from "@/lib/api";
import { MathText } from "./MathText";
import { QuestionQuote } from "./SourceQuote";
import { useToast } from "./ToastProvider";

/** Câu gõ chữ: câu trả lời của người học, đáp án mẫu và nhận xét của AI. */
export function TypedAnswer({ result: r }: { result: Pick<QuestionResult, "text" | "acceptedAnswers" | "gradedBy" | "feedback" | "isCorrect"> }) {
  const [reference, ...others] = r.acceptedAnswers;
  return (
    <div className="mt-2 space-y-1 text-xs">
      {r.text && (
        <p className={`rounded px-2 py-1 wrap-anywhere ${r.isCorrect ? "bg-primary-soft" : "bg-red-50"}`}>
          {r.isCorrect ? "✓" : "✗"} <MathText text={r.text} /> <span className="text-muted">(bạn trả lời)</span>
        </p>
      )}
      <p className="rounded bg-primary-soft px-2 py-1 font-medium wrap-anywhere">
        Đáp án: <MathText text={reference ?? ""} />
        {others.length > 0 && <span className="font-normal text-muted"> (hoặc: {others.join(", ")})</span>}
      </p>
      {r.gradedBy === "none" && <p className="text-warning wrap-anywhere">AI chưa chấm được câu này nên tạm tính là sai. Hãy tự so với đáp án mẫu.</p>}
      {r.gradedBy === "ai" && r.feedback && <p className="text-muted wrap-anywhere">AI nhận xét: <MathText text={r.feedback} /></p>}
      {r.gradedBy === "auto" && r.feedback && <p className="text-muted wrap-anywhere">{r.feedback}</p>}
    </div>
  );
}

/** Điểm số và giải thích từng câu. Có `quizId` thì cho báo câu sai; có `regradePath` thì cho tự chấm lại câu gõ chữ. */
export function QuizResults({ score: initialScore, total, results: initialResults, quizId, noteId, regradePath, flagged = [] }: {
  score: number;
  total: number;
  results: QuestionResult[];
  quizId?: string;
  /** Đường dẫn API nhận {isCorrect} cho một câu. */
  regradePath?: (questionId: string) => string;
  /** Ghi chú của quiz. Bài thi thử trộn nhiều ghi chú thì mỗi câu tự có noteId. */
  noteId?: string;
  /** Id các câu đã bị báo sai từ trước. */
  flagged?: string[];
}) {
  const toast = useToast();
  const [flags, setFlags] = useState(() => new Set(flagged));

  const [score, setScore] = useState(initialScore);
  const [results, setResults] = useState(initialResults);

  async function regrade(r: QuestionResult) {
    try {
      const isCorrect = !r.isCorrect;
      const res = await api<{ score: number }>(regradePath!(r.questionId), { method: "PATCH", body: { isCorrect } });
      setScore(res.data.score);
      setResults((old) => old.map((x) => (x.questionId === r.questionId ? { ...x, isCorrect, gradedBy: "self" } : x)));
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function toggleFlag(id: string) {
    const next = !flags.has(id);
    try {
      await api(`/quizzes/${quizId}/questions/${id}`, { method: "PATCH", body: { flagged: next } });
      setFlags((old) => {
        const copy = new Set(old);
        if (next) copy.add(id);
        else copy.delete(id);
        return copy;
      });
      toast(next ? "Đã báo sai. Câu này không còn trong Ôn câu sai và Thi thử." : "Đã bỏ báo sai.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <>
      <div className="card mb-6 flex flex-wrap items-center gap-6 p-6">
        <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-primary text-xl font-bold">
          {score}/{total}
        </div>
        <div className="flex-1">
          <p className="text-lg font-bold">{score >= total * 0.8 ? "Làm tốt lắm!" : "Cố gắng thêm nhé!"}</p>
          <p className="text-sm text-muted">Bạn đã trả lời đúng {score} trong {total} câu hỏi.</p>
        </div>
        <div className="flex gap-8 border-l border-line pl-6">
          <div><p className="text-2xl font-bold text-success">{score}</p><p className="text-xs text-muted">Câu đúng</p></div>
          <div><p className="text-2xl font-bold text-danger">{total - score}</p><p className="text-xs text-muted">Câu sai</p></div>
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Giải thích từng câu</h2>
        <span className="text-xs text-muted">Nội dung AI cần được kiểm tra lại.</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {results.map((r, i) => (
          <div key={r.questionId} className="card min-w-0 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`badge ${r.isCorrect ? "bg-primary-soft text-success" : "bg-red-50 text-danger"}`}>
                Câu {i + 1} · {r.isCorrect ? "Đúng" : r.selectedKey || r.text ? "Sai" : "Bỏ trống"}
              </span>
              {quizId && (
                <button onClick={() => toggleFlag(r.questionId)} className={`text-xs ${flags.has(r.questionId) ? "font-semibold text-warning" : "text-muted hover:text-danger"}`}>
                  {flags.has(r.questionId) ? "⚑ Đã báo sai (bỏ)" : "⚑ Báo câu này sai"}
                </button>
              )}
              {r.noteTitle && <span className="min-w-0 truncate text-xs text-muted">📝 {r.noteTitle}</span>}
            </div>
            <p className="mt-2 text-sm font-semibold wrap-anywhere"><MathText text={r.question} /></p>
            <p className="mt-0.5 text-[11px] text-muted wrap-anywhere">{TYPE_NAME[r.type]}{r.topic && ` · Chủ đề: ${r.topic}`}</p>
            {isTextType(r.type) && <TypedAnswer result={r} />}
            {regradePath && r.text && (
              <button onClick={() => regrade(r)} className="mt-2 text-xs font-semibold text-primary underline">
                {r.isCorrect ? "Tính câu này là sai" : "Tính câu này là đúng"}
              </button>
            )}
            <ul className="mt-2 space-y-1 text-xs">
              {r.options.map((o) => {
                const correct = o.key === r.correctKey;
                const picked = o.key === r.selectedKey;
                return (
                  <li
                    key={o.key}
                    className={`rounded px-2 py-1 wrap-anywhere ${correct ? "bg-primary-soft font-medium" : picked ? "bg-red-50" : "text-muted"}`}
                  >
                    {correct ? "✓ " : picked ? "✗ " : ""}{o.key}. <MathText text={o.text} />
                    {picked && <span className="text-muted"> (bạn chọn)</span>}
                  </li>
                );
              })}
            </ul>
            {r.explanation && <p className="mt-2 text-xs text-muted wrap-anywhere"><MathText text={r.explanation} /></p>}
            <QuestionQuote quote={r.quote} noteId={r.noteId ?? noteId} />
            {r.edited && <p className="mt-2 text-xs text-warning">Câu này đã được sửa sau lần làm, đáp án có thể khác lúc bạn làm.</p>}
          </div>
        ))}
      </div>
    </>
  );
}
