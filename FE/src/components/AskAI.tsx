"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AiQuestion, api, ApiError, errorText, formatDateTime } from "@/lib/api";
import { AiWait } from "./AiWait";
import { MathText } from "./MathText";
import { SourceQuote } from "./SourceQuote";

/**
 * Hỏi đáp với AI trên một ghi chú (path = /notes/:id/questions) hoặc cả môn học (path = /subjects/:id/questions).
 * Lịch sử hỏi đáp lưu riêng từng người.
 */
export function AskAI({ path, title, hint, placeholder, suggestions, onQuote }: {
  path: string;
  title: string;
  hint: string;
  placeholder: string;
  suggestions: string[];
  /** Đang ở trang của chính ghi chú đó: bấm câu trích thì cuộn tới thay vì mở tab mới. */
  onQuote?: (text: string) => void;
}) {
  const [items, setItems] = useState<AiQuestion[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [wait, setWait] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<AiQuestion[]>(path).then((res) => setItems(res.data)).catch(() => {});
  }, [path]);

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 3) {
      setError("Câu hỏi cần ít nhất 3 ký tự.");
      return;
    }
    setAsking(true);
    setError("");
    try {
      const res = await api<AiQuestion>(path, { method: "POST", body: { question: q }, onWait: setWait });
      setItems((list) => [res.data, ...list]);
      setQuestion("");
    } catch (e) {
      setError(e instanceof ApiError && e.details?.question ? e.details.question : errorText(e));
    } finally {
      setAsking(false);
      setWait("");
    }
  }

  async function clear() {
    if (!confirm("Xóa toàn bộ lịch sử hỏi đáp của bạn ở đây?")) return;
    try {
      await api(path, { method: "DELETE" });
      setItems([]);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <section className="card p-5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {items.length > 0 && (
          <button onClick={clear} className="text-xs text-muted hover:text-danger">Xóa lịch sử</button>
        )}
      </div>
      <p className="mb-3 text-xs text-muted">{hint}</p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="flex gap-2"
      >
        <input
          className="input"
          value={question}
          maxLength={500}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={placeholder}
          aria-label="Câu hỏi cho AI"
        />
        <button className="btn-ai shrink-0" disabled={asking}>{asking ? wait ? "Đang chờ AI..." : "AI đang trả lời..." : "Hỏi"}</button>
      </form>
      <AiWait message={wait} />
      {items.length === 0 && !asking && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-line px-3 py-1 text-xs hover:bg-canvas">
              {s}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}

      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-line p-3 text-sm">
            <p className="font-semibold wrap-anywhere">🙋 <MathText text={item.question} /></p>
            <p className={`mt-2 whitespace-pre-wrap rounded-lg px-3 py-2 ${item.found ? "bg-violet-soft" : "bg-amber-50 text-warning"}`}>
              {item.found ? "✨ " : "⚠️ "}
              <MathText text={item.answer} />
            </p>
            {item.quotes?.map((q) => <SourceQuote key={q.text} text={q.text} noteId={q.noteId} onOpen={onQuote} />)}
            {item.found && item.quotes?.length === 0 && (
              <p className="mt-2 text-xs text-warning">⚠️ AI không trích được câu nào khớp với ghi chú, hãy tự kiểm tra lại câu trả lời này.</p>
            )}
            {item.sources && item.sources.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <span className="text-muted">Lấy từ:</span>
                {item.sources.map((s) => (
                  <Link key={s.noteId} href={`/notes/${s.noteId}`} className="font-medium text-primary wrap-anywhere hover:underline">📝 {s.title}</Link>
                ))}
              </p>
            )}
            <p className="mt-1 text-[11px] text-muted">{formatDateTime(item.createdAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
