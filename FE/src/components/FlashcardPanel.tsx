"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText, FlashcardDeck } from "@/lib/api";
import { AiWait } from "./AiWait";

/** Ô "Thẻ ghi nhớ" ở trang chi tiết ghi chú: tạo bộ thẻ bằng AI và mở trang ôn thẻ. */
export function FlashcardPanel({ noteId }: { noteId: string }) {
  const [deck, setDeck] = useState<FlashcardDeck | null | undefined>(undefined);
  const [count, setCount] = useState(10);
  const [creating, setCreating] = useState(false);
  const [wait, setWait] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<FlashcardDeck | null>(`/notes/${noteId}/flashcards`).then((res) => setDeck(res.data)).catch(() => setDeck(null));
  }, [noteId]);

  async function create() {
    if (deck && !confirm("Tạo bộ thẻ mới sẽ thay bộ thẻ hiện tại (kể cả thẻ bạn tự sửa và lịch ôn). Tiếp tục?")) return;
    setCreating(true);
    setError("");
    try {
      const res = await api<FlashcardDeck>(`/notes/${noteId}/flashcards`, { method: "POST", body: { count }, onWait: setWait });
      setDeck(res.data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setCreating(false);
      setWait("");
    }
  }

  const due = deck?.cards.filter((c) => c.due).length ?? 0;
  const known = deck?.cards.filter((c) => c.known).length ?? 0;

  return (
    <section className="card p-5">
      <h2 className="font-semibold">🃏 Thẻ ghi nhớ</h2>
      {deck === undefined ? (
        <p className="mt-2 text-sm text-muted">Đang tải...</p>
      ) : deck ? (
        <>
          <p className="mb-2 mt-1 text-xs text-muted">{deck.cards.length} thẻ · đã nhớ {known}/{deck.cards.length} · {due ? `${due} thẻ cần ôn` : "chưa thẻ nào tới hạn"}</p>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-canvas">
            <div className="h-full bg-success transition-all" style={{ width: `${(known / deck.cards.length) * 100}%` }} />
          </div>
          <Link href={`/notes/${noteId}/flashcards`} className="btn-primary w-full">Ôn thẻ ghi nhớ →</Link>
        </>
      ) : (
        <p className="mb-3 mt-1 text-xs text-muted">AI tạo các thẻ hai mặt (khái niệm ↔ định nghĩa) để bạn lật thẻ và tự kiểm tra trí nhớ.</p>
      )}

      {deck !== undefined && (
        <div className="mt-3 flex items-center gap-2">
          <select
            className="input w-24 px-2 text-xs"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            aria-label="Số thẻ"
          >
            {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} thẻ</option>)}
          </select>
          <button onClick={create} disabled={creating} className={`${deck ? "btn-outline" : "btn-ai"} flex-1`}>
            {creating ? wait ? "Đang chờ AI..." : "AI đang tạo thẻ..." : deck ? "↻ Tạo bộ mới" : "✨ Tạo thẻ ghi nhớ"}
          </button>
        </div>
      )}
      <AiWait message={wait} />
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
    </section>
  );
}
