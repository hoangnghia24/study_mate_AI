"use client";

import { ReactNode } from "react";
import { isTextType, TYPE_NAME, type QuestionType, type QuizOption } from "@/lib/api";
import { AnswerInput } from "./AnswerInput";
import { MathText } from "./MathText";

/** Màn hình trả lời từng câu, dùng chung cho quiz và thi thử. `children` là phần nộp bài. */
export function QuestionRunner({ questions, answers, current, onAnswer, onMove, children }: {
  questions: { id: string; type: QuestionType; question: string; options: QuizOption[] }[];
  /** Khóa đáp án đã chọn, hoặc chữ đã gõ. */
  answers: Record<string, string>;
  current: number;
  onAnswer: (questionId: string, answer: string) => void;
  onMove: (index: number) => void;
  children: ReactNode;
}) {
  // Câu có thể vừa bị xóa khỏi quiz nên vị trí đã lưu có thể vượt quá danh sách.
  const index = Math.min(current, questions.length - 1);
  const question = questions[index];
  const answered = questions.filter((q) => answers[q.id]?.trim()).length;

  return (
    <>
      <div className="card mb-6 p-4">
        <div className="mb-2 flex justify-between text-xs">
          <span className="text-muted">Tiến độ</span>
          <span className="font-semibold">{answered}/{questions.length} đã trả lời</span>
        </div>
        <div className="h-2 rounded-full bg-canvas">
          <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${(answered / questions.length) * 100}%` }} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="card min-w-0 p-6">
          <span className="badge bg-canvas text-muted">Câu {index + 1} / {questions.length} · {TYPE_NAME[question.type]}</span>
          <p className="mb-5 mt-3 text-lg font-semibold wrap-anywhere"><MathText text={question.question} /></p>
          {isTextType(question.type) && (
            <AnswerInput
              key={question.id}
              type={question.type}
              value={answers[question.id] ?? ""}
              onChange={(text) => onAnswer(question.id, text)}
              onEnter={() => index < questions.length - 1 && onMove(index + 1)}
            />
          )}
          <div className="space-y-3">
            {question.options.map((option) => {
              const selected = answers[question.id] === option.key;
              return (
                <button
                  key={option.key}
                  onClick={() => onAnswer(question.id, option.key)}
                  className={`flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition ${
                    selected ? "border-primary bg-primary-soft" : "border-line hover:bg-canvas"
                  }`}
                >
                  <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${selected ? "border-primary bg-primary" : "border-line"}`} />
                  <span className="font-semibold">{option.key}.</span> <span className="min-w-0 wrap-anywhere"><MathText text={option.text} /></span>
                </button>
              );
            })}
          </div>
          <div className="mt-6 flex justify-between">
            <button className="btn-outline" disabled={index === 0} onClick={() => onMove(index - 1)}>← Câu trước</button>
            <button className="btn-outline" disabled={index === questions.length - 1} onClick={() => onMove(index + 1)}>Câu tiếp →</button>
          </div>
        </div>

        <aside className="card h-fit p-5">
          <h2 className="mb-3 font-semibold">Danh sách câu hỏi</h2>
          <div className="mb-4 flex max-h-72 flex-wrap gap-2 overflow-y-auto p-1">
            {questions.map((q, i) => (
              <button
                key={q.id}
                onClick={() => onMove(i)}
                aria-label={`Câu ${i + 1}${answers[q.id]?.trim() ? ", đã trả lời" : ""}`}
                className={`h-9 w-9 rounded-lg text-sm font-semibold ${
                  answers[q.id]?.trim() ? "bg-primary text-white" : "border border-line"
                } ${i === index ? "ring-2 ring-primary ring-offset-2" : ""}`}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {children}
        </aside>
      </div>
    </>
  );
}
