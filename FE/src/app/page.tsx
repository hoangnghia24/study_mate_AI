"use client";

import { FormEvent, useState } from "react";

type ConversationEntry = {
  question: string;
  answer: string;
};

const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(
  /\/$/,
  "",
);

export default function Home() {
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState<ConversationEntry[]>([]);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = question.trim();
    if (!message || isLoading) return;

    setError("");
    setIsLoading(true);
    try {
      const response = await fetch(`${apiUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        const apiError =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Không gửi được câu hỏi.";
        throw new Error(apiError);
      }

      if (
        typeof result !== "object" ||
        result === null ||
        !("reply" in result) ||
        typeof result.reply !== "string"
      ) {
        throw new Error("Phản hồi từ máy chủ không hợp lệ.");
      }

      const reply = result.reply;
      setConversation((entries) => [
        ...entries,
        { question: message, answer: reply },
      ]);
      setQuestion("");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Không kết nối được máy chủ.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-12">
      <header className="mb-8">
        <p className="mb-2 text-sm font-semibold uppercase tracking-[0.18em] text-indigo-600">
          Study Mate AI
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Trợ lý học tập của bạn
        </h1>
        <p className="mt-3 text-slate-600">
          Đặt câu hỏi và nhận gợi ý học tập từ mô hình Ollama chạy local.
        </p>
      </header>

      <section
        aria-live="polite"
        aria-label="Lịch sử hội thoại"
        className="mb-6 flex-1 space-y-4"
      >
        {conversation.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-slate-500">
            Thử hỏi về một khái niệm bạn đang học.
          </div>
        )}
        {conversation.map((entry, index) => (
          <article
            key={`${index}-${entry.question}`}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <p>
              <span className="font-semibold text-indigo-700">Bạn: </span>
              {entry.question}
            </p>
            <p className="whitespace-pre-wrap text-slate-700">
              <span className="font-semibold text-emerald-700">Trợ lý: </span>
              {entry.answer}
            </p>
          </article>
        ))}
      </section>

      <form
        onSubmit={submitQuestion}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <label htmlFor="question" className="sr-only">
          Câu hỏi của bạn
        </label>
        <textarea
          id="question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Bạn muốn tìm hiểu điều gì?"
          rows={3}
          maxLength={4000}
          className="w-full resize-y rounded-xl border border-slate-200 p-3 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            Mô hình được xử lý trên máy chủ local.
          </span>
          <button
            type="submit"
            disabled={!question.trim() || isLoading}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? "Đang trả lời..." : "Gửi câu hỏi"}
          </button>
        </div>
      </form>
    </main>
  );
}
