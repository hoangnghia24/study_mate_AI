"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FlipCard } from "@/components/FlipCard";
import { api, DueCard, errorText } from "@/lib/api";

/** Ôn thẻ hôm nay: các thẻ tới hạn từ mọi ghi chú. Nhớ thì hẹn lại xa hơn, chưa nhớ thì ôn lại ngay trong lượt này. */
export default function DueCardsPage() {
  const [queue, setQueue] = useState<DueCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DueCard[]>("/review/flashcards")
      .then((res) => {
        setQueue(res.data);
        setTotal(res.data.length);
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  async function mark(known: boolean) {
    const card = queue![0];
    setSaving(true);
    setError("");
    try {
      await api(`/notes/${card.noteId}/flashcards/cards/${card.id}`, { method: "PATCH", body: { known } });
      setQueue((q) => (known ? q!.slice(1) : [...q!.slice(1), card]));
      setFlipped(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  const card = queue?.[0];
  const done = queue ? total - queue.length : 0;
  return (
    <div>
      <h1 className="text-3xl font-bold">Ôn thẻ hôm nay</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Thẻ nhớ được sẽ hẹn ôn lại sau 1, 3, 7, 14, 30 rồi 60 ngày. Thẻ chưa nhớ quay lại từ đầu.</p>
      {error && <p className="card mb-4 bg-red-50 p-4 text-sm text-danger">{error}</p>}
      {!queue && !error && <p className="text-sm text-muted">Đang tải thẻ...</p>}
      {queue && !card && (
        <div className="card mx-auto max-w-xl p-8 text-center">
          <p className="text-4xl">{total ? "🎉" : "🌤"}</p>
          <p className="mt-3 text-lg font-bold">{total ? `Đã ôn xong ${total} thẻ hôm nay!` : "Hôm nay không có thẻ nào cần ôn"}</p>
          <p className="mt-1 text-sm text-muted">Mở một ghi chú và tạo thẻ ghi nhớ để có thêm thẻ ôn tập.</p>
          <Link href="/notes" className="btn-primary mt-5">Đến ghi chú</Link>
        </div>
      )}
      {card && (
        <div className="mx-auto max-w-xl">
          <div className="mb-4">
            <div className="mb-2 flex justify-between gap-3 text-xs">
              <Link href={`/notes/${card.noteId}`} className="min-w-0 truncate text-muted hover:text-primary">📝 {card.noteTitle}</Link>
              <span className="shrink-0 font-semibold">{done}/{total} thẻ</span>
            </div>
            <div className="h-2 rounded-full bg-line">
              <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${(done / total) * 100}%` }} />
            </div>
          </div>
          <FlipCard front={card.front} back={card.back} label={card.dueAt ? "Ôn lại" : "Thẻ mới"} flipped={flipped} onFlip={() => setFlipped(!flipped)} />
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button className="btn-outline text-danger" disabled={saving} onClick={() => mark(false)}>✗ Chưa nhớ</button>
            <button className="btn-primary" disabled={saving} onClick={() => mark(true)}>✓ Đã nhớ</button>
          </div>
        </div>
      )}
    </div>
  );
}
