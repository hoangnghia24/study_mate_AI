import Link from "next/link";
import { MathText } from "./MathText";

/**
 * Câu trong ghi chú mà AI dựa vào, bấm để mở đúng đoạn đó. `onOpen`: đang ở ngay trang ghi chú, chỉ cần cuộn tới.
 * Không có `onOpen` thì mở tab mới, để không mất kết quả đang xem.
 */
export function SourceQuote({ text, noteId, onOpen }: { text: string; noteId?: string; onOpen?: (text: string) => void }) {
  const style = "mt-1 font-medium text-primary hover:underline";
  return (
    <blockquote className="mt-2 border-l-4 border-primary-soft pl-3 text-xs wrap-anywhere">
      <p className="whitespace-pre-line italic text-ink">“<MathText text={text} />”</p>
      {onOpen ? (
        <button type="button" onClick={() => onOpen(text)} className={style}>Xem trong ghi chú ↑</button>
      ) : (
        noteId && <Link href={`/notes/${noteId}?quote=${encodeURIComponent(text)}`} target="_blank" className={`inline-block ${style}`}>Xem trong ghi chú ↗</Link>
      )}
    </blockquote>
  );
}

/** Câu trích của một câu quiz. undefined: câu tạo trước khi có tính năng này; null: AI không trích được câu có thật. */
export function QuestionQuote({ quote, noteId }: { quote?: string | null; noteId?: string }) {
  if (quote) return <SourceQuote text={quote} noteId={noteId} />;
  if (quote === undefined) return null;
  return <p className="mt-2 text-xs text-warning">⚠️ AI không trích được câu nào khớp với ghi chú cho câu này, hãy tự kiểm tra lại.</p>;
}
