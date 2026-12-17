"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText, formatDateTime, NoteQuestion } from "@/lib/api";

/** Gợi ý câu hỏi nhanh cho người mới dùng. */
const SUGGESTIONS = ["Ý chính của bài này là gì?", "Giải thích khái niệm quan trọng nhất", "Cho một ví dụ minh họa"];

/** Hỏi AI về ghi chú: AI chỉ trả lời dựa trên nội dung ghi chú, lịch sử hỏi đáp lưu riêng từng người. */
export function NoteAsk({ noteId }: { noteId: string }) {
  const [items, setItems] = useState<NoteQuestion[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<NoteQuestion[]>(`/notes/${noteId}/questions`).then((res) => setItems(res.data)).catch(() => {});
  }, [noteId]);

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 3) {
      setError("Câu hỏi cần ít nhất 3 ký tự.");
      return;
    }
    setAsking(true);
    setError("");
    try {
      const res = await api<NoteQuestion>(`/notes/${noteId}/questions`, { method: "POST", body: { question: q } });
      setItems((list) => [res.data, ...list]);
      setQuestion("");
    } catch (e) {
      setError(e instanceof ApiError && e.details?.question ? e.details.question : errorText(e));
    } finally {
      setAsking(false);
    }
  }

  async function clear() {
    if (!confirm("Xóa toàn bộ lịch sử hỏi đáp của bạn trên ghi chú này?")) return;
    try {
      await api(`/notes/${noteId}/questions`, { method: "DELETE" });
      setItems([]);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <section className="card p-5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-semibold">💬 Hỏi AI về ghi chú</h2>
        {items.length > 0 && (
          <button onClick={clear} className="text-xs text-muted hover:text-danger">Xóa lịch sử</button>
        )}
      </div>
      <p className="mb-3 text-xs text-muted">AI chỉ trả lời dựa trên nội dung ghi chú này, không dùng kiến thức bên ngoài.</p>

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
          placeholder="Đặt câu hỏi về nội dung ghi chú..."
          aria-label="Câu hỏi cho AI"
        />
        <button className="btn-ai shrink-0" disabled={asking}>{asking ? "AI đang trả lời..." : "Hỏi"}</button>
      </form>
      {items.length === 0 && !asking && (
        <div className="mt-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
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
            <p className="font-semibold">🙋 {item.question}</p>
            <p className={`mt-2 whitespace-pre-wrap rounded-lg px-3 py-2 ${item.found ? "bg-violet-soft" : "bg-amber-50 text-warning"}`}>
              {item.found ? "✨ " : "⚠️ "}
              {item.answer}
            </p>
            <p className="mt-1 text-[11px] text-muted">{formatDateTime(item.createdAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
