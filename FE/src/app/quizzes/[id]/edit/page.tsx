"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ExportMenu } from "@/components/ExportMenu";
import { MathText } from "@/components/MathText";
import { QuestionQuote } from "@/components/SourceQuote";
import { useToast } from "@/components/ToastProvider";
import { api, ApiError, errorText, FullQuestion, isTextType, Note, TYPE_NAME } from "@/lib/api";
import { quizHtml } from "@/lib/exportFile";

type QuizDetail = { quizId: string; noteId: string; questions: FullQuestion[] };

/** Form sửa một câu hỏi. */
function QuestionForm({ quizId, question, onSaved, onCancel }: {
  quizId: string;
  question: FullQuestion;
  onSaved: (q: FullQuestion) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(question.question);
  const [options, setOptions] = useState(() => Object.fromEntries(question.options.map((o) => [o.key, o.text])));
  const [correctKey, setCorrectKey] = useState(question.correctKey);
  // Mỗi dòng một đáp án được chấp nhận.
  const [accepted, setAccepted] = useState(question.acceptedAnswers.join("\n"));
  const [explanation, setExplanation] = useState(question.explanation);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const answer = isTextType(question.type)
        ? { acceptedAnswers: question.type === "short" ? [accepted] : accepted.split("\n").filter((line) => line.trim()) }
        : { options, correctKey };
      const body = { question: text, explanation, ...answer };
      onSaved((await api<FullQuestion>(`/quizzes/${quizId}/questions/${question.id}`, { method: "PATCH", body })).data);
    } catch (e) {
      setError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3">
      <label className="block text-xs font-semibold">
        {question.type === "truefalse" ? "Câu khẳng định" : question.type === "fill" ? "Câu có một chỗ trống, viết là _____" : "Câu hỏi"}
        <textarea className="input mt-1 font-normal" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {isTextType(question.type) && (
        <label className="block text-xs font-semibold">
          {question.type === "fill" ? "Đáp án (mỗi dòng một cách viết được chấp nhận)" : "Đáp án mẫu"}
          <textarea className="input mt-1 font-normal" rows={3} value={accepted} onChange={(e) => setAccepted(e.target.value)} />
        </label>
      )}
      {!isTextType(question.type) && <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-semibold">Phương án (chọn ô tròn ở đáp án đúng)</legend>
        {question.options.map(({ key }) => (
          <div key={key} className="flex items-center gap-2 text-sm">
            <input type="radio" name={`correct-${question.id}`} checked={correctKey === key} onChange={() => setCorrectKey(key)} aria-label={`Đáp án đúng là ${key}`} />
            <span className="font-semibold">{key}.</span>
            <input className="input" disabled={question.type === "truefalse"} maxLength={500} value={options[key] ?? ""} onChange={(e) => setOptions({ ...options, [key]: e.target.value })} aria-label={`Phương án ${key}`} />
          </div>
        ))}
      </fieldset>}
      <label className="block text-xs font-semibold">
        Giải thích
        <textarea className="input mt-1 font-normal" rows={2} maxLength={2000} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
      </label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary">Lưu câu hỏi</button>
        <button type="button" onClick={onCancel} className="btn-outline">Hủy</button>
      </div>
    </form>
  );
}

/** Xem và sửa câu hỏi do AI tạo: sửa nội dung, đổi đáp án, báo sai, xóa câu, xóa cả quiz, xuất file. */
export default function EditQuizPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [editing, setEditing] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<QuizDetail>(`/quizzes/${id}/questions`)
      .then(async (res) => {
        setQuiz(res.data);
        // Ghi chú có thể đã bị bỏ chia sẻ, khi đó chỉ thiếu tiêu đề.
        const note = await api<Note>(`/notes/${res.data.noteId}`).catch(() => null);
        setNoteTitle(note?.data.title ?? "");
      })
      .catch((e) => setError(errorText(e)));
  }, [id]);

  const replace = (q: FullQuestion) =>
    setQuiz((old) => old && { ...old, questions: old.questions.map((x) => (x.id === q.id ? q : x)) });

  async function flag(q: FullQuestion) {
    try {
      replace((await api<FullQuestion>(`/quizzes/${id}/questions/${q.id}`, { method: "PATCH", body: { flagged: !q.flagged } })).data);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function removeQuestion(q: FullQuestion) {
    if (!confirm("Xóa câu hỏi này khỏi quiz?")) return;
    try {
      await api(`/quizzes/${id}/questions/${q.id}`, { method: "DELETE" });
      setQuiz((old) => old && { ...old, questions: old.questions.filter((x) => x.id !== q.id) });
      toast("Đã xóa câu hỏi.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function removeQuiz() {
    if (!confirm("Xóa cả quiz này cùng các lần làm? Không khôi phục được.")) return;
    try {
      await api(`/quizzes/${id}`, { method: "DELETE" });
      toast("Đã xóa quiz.");
      router.push(`/notes/${quiz?.noteId}`);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!quiz) return <p className="text-sm text-muted">Đang tải quiz...</p>;

  const title = `Quiz ${noteTitle}`.trim();
  return (
    <div>
      <Link href={`/notes/${quiz.noteId}`} className="text-sm text-muted hover:text-ink">← Quay lại ghi chú</Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Sửa quiz</h1>
          <p className="mt-1 text-sm text-muted">{quiz.questions.length} câu · Trang này hiện sẵn đáp án. AI có thể sai, hãy sửa hoặc xóa câu không đúng.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportMenu
            title={title}
            items={[
              { label: "đề bài", html: () => quizHtml(title, quiz.questions, false) },
              { label: "đề kèm đáp án", html: () => quizHtml(title, quiz.questions, true) },
            ]}
          />
          <Link href={`/quizzes/${id}`} className="btn-primary">Làm bài</Link>
          <button onClick={removeQuiz} className="btn-outline text-danger">🗑 Xóa quiz</button>
        </div>
      </div>

      <ol className="space-y-4">
        {quiz.questions.map((q, i) => (
          <li key={q.id} className={`card p-5 ${q.flagged ? "border-amber-300 bg-amber-50/40" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="badge bg-canvas text-muted">Câu {i + 1} · {TYPE_NAME[q.type]}{q.topic && ` · ${q.topic}`}{q.flagged && " · ⚑ đã báo sai"}</span>
              <div className="flex gap-3 text-xs">
                <button onClick={() => flag(q)} className="text-muted hover:text-warning">{q.flagged ? "Bỏ báo sai" : "⚑ Báo sai"}</button>
                <button onClick={() => setEditing(editing === q.id ? "" : q.id)} className="font-semibold text-primary">✎ Sửa</button>
                <button onClick={() => removeQuestion(q)} className="text-danger">Xóa</button>
              </div>
            </div>
            {editing === q.id ? (
              <QuestionForm
                quizId={id}
                question={q}
                onCancel={() => setEditing("")}
                onSaved={(saved) => {
                  replace(saved);
                  setEditing("");
                  toast("Đã lưu câu hỏi.");
                }}
              />
            ) : (
              <>
                <p className="mt-2 text-sm font-semibold wrap-anywhere"><MathText text={q.question} /></p>
                <ul className="mt-2 space-y-1 text-sm">
                  {q.options.map((o) => (
                    <li key={o.key} className={`wrap-anywhere ${o.key === q.correctKey ? "font-medium text-success" : "text-muted"}`}>
                      {o.key === q.correctKey && "✓ "}{o.key}. <MathText text={o.text} />
                    </li>
                  ))}
                </ul>
                {isTextType(q.type) && <p className="mt-2 text-sm font-medium text-success wrap-anywhere">✓ <MathText text={q.acceptedAnswers.join(" / ")} /></p>}
                {q.explanation && <p className="mt-2 text-xs text-muted wrap-anywhere"><MathText text={q.explanation} /></p>}
                <QuestionQuote quote={q.quote} noteId={quiz.noteId} />
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
