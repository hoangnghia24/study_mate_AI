"use client";

import { QUESTION_TYPES, type QuestionType, TYPE_NAME } from "@/lib/api";

/** Chọn một hoặc nhiều dạng câu hỏi khi tạo quiz; luôn còn ít nhất một dạng. */
export function QuizTypePicker({ value, onChange }: { value: QuestionType[]; onChange: (types: QuestionType[]) => void }) {
  return (
    <fieldset className="mb-3">
      <legend className="mb-1 text-xs font-medium">Dạng câu hỏi</legend>
      <div className="flex flex-wrap gap-1.5">
        {QUESTION_TYPES.map((type) => {
          const on = value.includes(type);
          return (
            <button
              key={type}
              type="button"
              aria-pressed={on}
              disabled={on && value.length === 1}
              onClick={() => onChange(QUESTION_TYPES.filter((t) => (t === type ? !on : value.includes(t))))}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${on ? "border-primary bg-primary-soft text-primary" : "border-line hover:bg-canvas"}`}
            >
              {on && "✓ "}{TYPE_NAME[type]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
