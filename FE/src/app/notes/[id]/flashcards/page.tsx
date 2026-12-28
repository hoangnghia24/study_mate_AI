"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CardList } from "@/components/CardList";
import { FlipCard } from "@/components/FlipCard";
import { RatingButtons } from "@/components/RatingButtons";
import { api, errorText, FlashcardDeck, Note, Rating } from "@/lib/api";

/** Ôn thẻ ghi nhớ: lật thẻ, tự đánh giá theo bốn mức, có thể chỉ ôn các thẻ chưa nhớ. */
export default function FlashcardsPage() {
  const { id } = useParams<{ id: string }>();
  const [note, setNote] = useState<Note | null>(null);
  const [deck, setDeck] = useState<FlashcardDeck | null | undefined>(undefined);
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  // Thứ tự thẻ đang ôn (id), cố định trong một lượt để thẻ không nhảy khi đánh dấu.
  const [order, setOrder] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  // Đang lưu đánh giá: khóa các nút để bấm đúp không tính luôn cho thẻ kế tiếp.
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Note>(`/notes/${id}`).then((res) => setNote(res.data)).catch((e) => setError(errorText(e)));
    api<FlashcardDeck | null>(`/notes/${id}/flashcards`)
      .then((res) => {
        setDeck(res.data);
        setOrder(res.data?.cards.map((c) => c.id) ?? []);
      })
      .catch((e) => setError(errorText(e)));
  }, [id]);

  function startRound(cards: FlashcardDeck["cards"], unknownOnly: boolean, shuffle = false) {
    let ids = cards.filter((c) => !unknownOnly || !c.known).map((c) => c.id);
    if (shuffle) ids = [...ids].sort(() => Math.random() - 0.5);
    setOrder(ids);
    setIndex(0);
    setFlipped(false);
  }

  // Phím tắt: Space lật thẻ, ← → chuyển thẻ.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest("input, select, textarea, details")) return;
      if (e.key === " ") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowRight") {
        setIndex((i) => Math.min(i + 1, order.length));
        setFlipped(false);
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => Math.max(i - 1, 0));
        setFlipped(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order.length]);

  async function mark(rating: Rating) {
    if (!deck || saving) return;
    const cardId = order[index];
    setSaving(true);
    try {
      const res = await api<FlashcardDeck>(`/notes/${id}/flashcards/cards/${cardId}`, { method: "PATCH", body: { rating } });
      setDeck(res.data);
      setIndex((i) => i + 1);
      setFlipped(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  async function resetAll() {
    if (!confirm("Đặt lại tất cả thẻ về 'chưa nhớ'?")) return;
    try {
      const res = await api<FlashcardDeck>(`/notes/${id}/flashcards/reset`, { method: "POST" });
      setDeck(res.data);
      startRound(res.data.cards, false);
      setOnlyUnknown(false);
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (deck === undefined || !note) return <p className="text-sm text-muted">Đang tải thẻ ghi nhớ...</p>;

  const back = (
    <Link href={`/notes/${id}`} className="text-sm text-muted wrap-anywhere hover:text-ink">← {note.title}</Link>
  );

  if (!deck) {
    return (
      <div>
        {back}
        <div className="card mt-4 p-6 text-sm">
          Chưa có bộ thẻ ghi nhớ. Quay lại ghi chú và bấm <b>✨ Tạo thẻ ghi nhớ</b>.
        </div>
      </div>
    );
  }

  const known = deck.cards.filter((c) => c.known).length;
  const card = deck.cards.find((c) => c.id === order[index]);
  const done = index >= order.length;

  return (
    <div>
      {back}
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Thẻ ghi nhớ</h1>
          <p className="mt-1 text-sm text-muted">
            {deck.cards.length} thẻ · đã nhớ {known}/{deck.cards.length} · Bấm vào thẻ (hoặc phím Space) để lật. Thẻ đã nhớ được hẹn ngày <Link href="/review/flashcards" className="text-primary underline">ôn lại</Link>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={onlyUnknown}
              onChange={(e) => {
                setOnlyUnknown(e.target.checked);
                startRound(deck.cards, e.target.checked);
              }}
            />
            Chỉ ôn thẻ chưa nhớ
          </label>
          <button className="btn-outline" onClick={() => startRound(deck.cards, onlyUnknown, true)}>🔀 Trộn thẻ</button>
          <button className="btn-outline" onClick={resetAll}>Đặt lại</button>
        </div>
      </div>

      <div className="card mb-6 p-4">
        <div className="mb-2 flex justify-between text-xs">
          <span className="text-muted">Lượt ôn này</span>
          <span className="font-semibold">{Math.min(index, order.length)}/{order.length} thẻ</span>
        </div>
        <div className="h-2 rounded-full bg-canvas">
          <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${order.length ? (Math.min(index, order.length) / order.length) * 100 : 100}%` }} />
        </div>
      </div>

      {done || !card ? (
        <div className="card mx-auto max-w-xl p-8 text-center">
          <p className="text-4xl">🎉</p>
          <p className="mt-3 text-lg font-bold">
            {known === deck.cards.length ? "Bạn đã nhớ hết các thẻ!" : "Xong lượt ôn!"}
          </p>
          <p className="mt-1 text-sm text-muted">Đã nhớ {known}/{deck.cards.length} thẻ.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {known < deck.cards.length && (
              <button className="btn-primary" onClick={() => { setOnlyUnknown(true); startRound(deck.cards, true, true); }}>
                Ôn lại {deck.cards.length - known} thẻ chưa nhớ
              </button>
            )}
            <button className="btn-outline" onClick={() => { setOnlyUnknown(false); startRound(deck.cards, false, true); }}>
              Ôn tất cả
            </button>
            <Link href={`/notes/${id}`} className="btn-outline">Về ghi chú</Link>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-xl">
          <FlipCard
            front={card.front}
            back={card.back}
            label={`Thẻ ${index + 1}/${order.length}${card.known ? " · ✓ đã nhớ" : ""}`}
            flipped={flipped}
            onFlip={() => setFlipped((f) => !f)}
          />

          <RatingButtons nextDays={card.nextDays} disabled={saving} onRate={mark} />
          <div className="mt-3 flex justify-between text-sm">
            <button className="text-muted hover:text-ink disabled:opacity-40" disabled={index === 0} onClick={() => { setIndex(index - 1); setFlipped(false); }}>
              ← Thẻ trước
            </button>
            <button className="text-muted hover:text-ink" onClick={() => { setIndex(index + 1); setFlipped(false); }}>
              Bỏ qua →
            </button>
          </div>
          <p className="mt-4 text-center text-[11px] text-muted">Thẻ do AI tạo từ ghi chú, hãy kiểm tra lại nội dung.</p>
        </div>
      )}
      <CardList
        deck={deck}
        onChange={(next) => {
          setDeck(next);
          // Thẻ bị xóa thì rời lượt ôn, thẻ mới thêm vào cuối lượt.
          const ids = next?.cards.map((c) => c.id) ?? [];
          const old = new Set(deck.cards.map((c) => c.id));
          setOrder((list) => [...list.filter((cardId) => ids.includes(cardId)), ...ids.filter((cardId) => !old.has(cardId))]);
        }}
      />
    </div>
  );
}
