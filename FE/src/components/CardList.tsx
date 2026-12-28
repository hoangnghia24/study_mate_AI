"use client";

import { FormEvent, useState } from "react";
import { api, ApiError, errorText, Flashcard, FlashcardDeck, formatDate } from "@/lib/api";
import { MathText } from "./MathText";
import { useToast } from "./ToastProvider";

/** Form thêm hoặc sửa một thẻ. */
function CardForm({ card, onSave, onCancel }: {
  card?: Flashcard;
  onSave: (body: { front: string; back: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await onSave({ front, back });
    } catch (e) {
      setError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <input className="input" value={front} maxLength={300} onChange={(e) => setFront(e.target.value)} placeholder="Mặt trước: khái niệm hoặc câu hỏi" aria-label="Mặt trước" autoFocus />
      <textarea className="input" rows={2} value={back} maxLength={600} onChange={(e) => setBack(e.target.value)} placeholder="Mặt sau: định nghĩa hoặc câu trả lời" aria-label="Mặt sau" />
      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary px-3 py-1.5">Lưu thẻ</button>
        <button type="button" onClick={onCancel} className="btn-outline px-3 py-1.5">Hủy</button>
      </div>
    </form>
  );
}

/** Danh sách thẻ để sửa thẻ AI viết sai, xóa hoặc tự thêm thẻ. */
export function CardList({ deck, onChange }: { deck: FlashcardDeck; onChange: (deck: FlashcardDeck | null) => void }) {
  const toast = useToast();
  // Id thẻ đang sửa, hoặc "new" khi thêm thẻ.
  const [editing, setEditing] = useState("");
  const path = `/notes/${deck.noteId}/flashcards/cards`;

  async function save(url: string, method: string, body: object) {
    onChange((await api<FlashcardDeck>(url, { method, body })).data);
    setEditing("");
    toast("Đã lưu thẻ.");
  }

  async function remove(card: Flashcard) {
    const last = deck.cards.length === 1;
    if (!confirm(last ? "Đây là thẻ cuối cùng, xóa thẻ này thì xóa luôn bộ thẻ. Tiếp tục?" : `Xóa thẻ “${card.front}”?`)) return;
    try {
      onChange((await api<FlashcardDeck | null>(`${path}/${card.id}`, { method: "DELETE" })).data);
      toast("Đã xóa thẻ.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <details className="card mt-8 p-5">
      <summary className="cursor-pointer font-semibold">✎ Xem và sửa {deck.cards.length} thẻ</summary>
      <ul className="mt-4 space-y-3">
        {deck.cards.map((card) => (
          <li key={card.id} className="rounded-lg border border-line p-3 text-sm">
            {editing === card.id ? (
              <CardForm card={card} onSave={(body) => save(`${path}/${card.id}`, "PATCH", body)} onCancel={() => setEditing("")} />
            ) : (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold wrap-anywhere"><MathText text={card.front} /></p>
                  <p className="text-muted wrap-anywhere"><MathText text={card.back} /></p>
                  <p className="mt-1 text-[11px] text-muted">
                    {!card.dueAt ? "Thẻ mới" : card.due ? "Cần ôn hôm nay" : `Ôn lại ngày ${formatDate(card.dueAt)}`}
                  </p>
                </div>
                <div className="flex shrink-0 gap-3 text-xs">
                  <button onClick={() => setEditing(card.id)} className="font-semibold text-primary">Sửa</button>
                  <button onClick={() => remove(card)} className="text-danger">Xóa</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        {editing === "new" ? (
          <CardForm onSave={(body) => save(path, "POST", body)} onCancel={() => setEditing("")} />
        ) : (
          <button onClick={() => setEditing("new")} className="btn-outline">+ Tự thêm thẻ</button>
        )}
      </div>
    </details>
  );
}
