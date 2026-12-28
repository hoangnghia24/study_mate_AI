import { ANSWER_MAX, type QuestionType } from "@/lib/api";

/** Ô gõ câu trả lời cho câu điền từ (một dòng) và trả lời ngắn (nhiều dòng). */
export function AnswerInput({ type, value, onChange, onEnter, disabled }: {
  type: QuestionType;
  value: string;
  onChange: (text: string) => void;
  /** Bấm Enter ở câu điền từ. */
  onEnter?: () => void;
  disabled?: boolean;
}) {
  if (type === "fill") {
    return (
      <div>
        <input
          className="input"
          maxLength={ANSWER_MAX}
          autoComplete="off"
          placeholder="Từ hoặc cụm từ còn thiếu"
          aria-label="Câu trả lời"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Bộ gõ tiếng Việt cũng dùng Enter để chốt chữ.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) onEnter?.();
          }}
        />
        <p className="mt-1.5 text-[11px] text-muted">Không phân biệt hoa thường. Gõ không dấu cũng được, nhưng gõ sai dấu thì tính là sai.</p>
      </div>
    );
  }
  return (
    <div>
      <textarea
        className="input"
        rows={3}
        maxLength={ANSWER_MAX}
        placeholder="Trả lời trong 1–2 câu"
        aria-label="Câu trả lời"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="mt-1.5 text-[11px] text-muted">AI chấm theo ý so với đáp án mẫu, không cần đúng từng chữ.</p>
    </div>
  );
}
