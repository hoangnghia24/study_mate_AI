"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlashcardPanel } from "@/components/FlashcardPanel";
import { MathText } from "@/components/MathText";
import { NoteContent, QuoteFocus } from "@/components/NoteContent";
import { AskAI } from "@/components/AskAI";
import { ExportMenu } from "@/components/ExportMenu";
import { useJobs } from "@/components/JobsProvider";
import { ShareModal } from "@/components/ShareModal";
import { SubjectBadge } from "@/components/SubjectBadge";
import { useAuth } from "@/components/AuthProvider";
import { useSubjects } from "@/components/SubjectsProvider";
import { useToast } from "@/components/ToastProvider";
import { AiSummary, api, ApiError, codeText, errorText, isAborted, formatDate, formatDateTime, Note, Quiz, QuizJob } from "@/lib/api";
import { noteHtml } from "@/lib/exportFile";

/** Gợi ý câu hỏi nhanh cho người mới dùng. */
const SUGGESTIONS = ["Ý chính của bài này là gì?", "Giải thích khái niệm quan trọng nhất", "Cho một ví dụ minh họa"];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const SOURCE_NAME = { pdf: "file PDF", docx: "file Word", pptx: "file PowerPoint", xlsx: "file Excel", youtube: "video YouTube", web: "trang web" };

export default function NoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { findSubject } = useSubjects();
  const { user: me } = useAuth();
  const toast = useToast();
  const { doneCount, refresh: refreshJobs, watch } = useJobs();
  // Cho phép hủy chờ khi AI chạy chậm (AI vẫn có thể hoàn tất ở máy chủ).
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);

  const [note, setNote] = useState<Note | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [error, setError] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [quizError, setQuizError] = useState("");
  // Tiến độ khi tạo quiz lớn chạy nền.
  const [quizJob, setQuizJob] = useState<QuizJob | null>(null);
  // Số câu quiz người dùng chọn (1–100, mặc định 5).
  // Giữ nguyên chữ đang gõ (kể cả ô trống), chỉ đưa về khoảng hợp lệ khi rời ô hoặc tạo quiz.
  const [countText, setCountText] = useState("5");
  const questionCount = Math.min(100, Math.max(1, Math.round(Number(countText)) || 1));
  const [sharing, setSharing] = useState(false);
  // Câu trích cần cuộn tới: từ link ở trang khác (?quote=) hoặc vừa bấm ở phần hỏi đáp bên dưới.
  const linkedQuote = useSearchParams().get("quote");
  const linkedFocus = useMemo(() => (linkedQuote ? { text: linkedQuote } : null), [linkedQuote]);
  const [clickedFocus, setClickedFocus] = useState<QuoteFocus | null>(null);

  useEffect(() => {
    api<Note>(`/notes/${id}`).then((res) => setNote(res.data)).catch((e) => setError(errorText(e)));
  }, [id]);

  // Quiz lớn tạo xong ở nền thì tự hiện trong lịch sử.
  useEffect(() => {
    api<Quiz[]>(`/quizzes?noteId=${id}`).then((res) => setQuizzes(res.data)).catch(() => {});
  }, [id, doneCount]);

  async function summarize() {
    setSummarizing(true);
    setSummaryError("");
    waiting.current = new AbortController();
    try {
      const res = await api<AiSummary>(`/notes/${id}/summary`, { method: "POST", signal: waiting.current.signal });
      setNote((n) => (n ? { ...n, aiSummary: res.data } : n));
      toast("Đã tạo bản tóm tắt mới.");
    } catch (e) {
      if (!isAborted(e)) setSummaryError(errorText(e)); // giữ nguyên bản tóm tắt cũ
    } finally {
      setSummarizing(false);
    }
  }

  async function createQuiz() {
    setCreatingQuiz(true);
    setQuizError("");
    waiting.current = new AbortController();
    let unwatch = () => {};
    try {
      const signal = waiting.current.signal;
      // Quiz đến 10 câu trả về ngay; quiz lớn hơn trả về job chạy nền, cần hỏi tiến độ.
      const res = await api<Quiz | QuizJob>(`/notes/${id}/quizzes`, {
        method: "POST",
        body: { count: questionCount },
        signal,
      });
      let quizId = res.data.id;
      if ("status" in res.data) {
        let job: QuizJob = res.data;
        setQuizJob(job);
        unwatch = watch(job.id); // trang này tự báo khi xong
        void refreshJobs();
        let failures = 0;
        while (job.status === "running") {
          await sleep(2000);
          if (signal.aborted) throw new ApiError("ABORTED", "Đã hủy chờ.");
          try {
            job = (await api<QuizJob>(`/notes/quiz-jobs/${job.id}`, { signal })).data;
            failures = 0;
            setQuizJob(job);
          } catch (e) {
            // Mạng chập chờn thì thử lại vài lần trước khi báo lỗi.
            if (isAborted(e) || ++failures >= 5 || (e instanceof ApiError && e.code === "JOB_NOT_FOUND")) throw e;
          }
        }
        if (job.status === "failed" || !job.quizId) {
          const { code, message } = job.error ?? { code: "INTERNAL_ERROR", message: "Không tạo được quiz." };
          throw new ApiError(code, codeText(code, message));
        }
        quizId = job.quizId;
        if (job.created < job.count) toast(job.message, "error");
      }
      router.push(`/quizzes/${quizId}`);
    } catch (e) {
      // Hủy chờ hoặc rời trang: từ đây việc nền báo ở đầu trang.
      if (isAborted(e)) unwatch();
      else setQuizError(errorText(e));
      setCreatingQuiz(false);
      setQuizJob(null);
    }
  }

  function cancelWaiting() {
    waiting.current?.abort();
    toast("Đã hủy chờ. Nếu AI chạy xong, kết quả vẫn được lưu.", "error");
  }

  async function leaveShared() {
    if (!confirm("Bỏ ghi chú này khỏi danh sách được chia sẻ với bạn?")) return;
    try {
      await api(`/notes/${id}/share/${me?.id}`, { method: "DELETE" });
      toast("Đã bỏ ghi chú khỏi danh sách.");
      router.push("/notes?scope=shared");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function remove() {
    if (!confirm("Chuyển ghi chú này vào thùng rác? Bạn khôi phục được trong 30 ngày.")) return;
    try {
      await api(`/notes/${id}`, { method: "DELETE" });
      toast("Đã chuyển ghi chú vào thùng rác.");
      router.push("/notes");
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  if (!note) return <p className="text-sm text-muted">Đang tải ghi chú...</p>;

  const attempts = quizzes.flatMap((q) => q.attempts);
  // Điểm cao nhất theo tỷ lệ đúng (các quiz có số câu khác nhau).
  const best = attempts.length ? attempts.reduce((a, b) => (b.score / b.total > a.score / a.total ? b : a)) : null;

  const exportMenu = <ExportMenu title={note.title} items={[{ label: "ghi chú", html: () => noteHtml(note.title, note.content) }]} />;

  return (
    <div>
      <Link href={note.isOwner ? "/notes" : "/notes?scope=shared"} className="text-sm text-muted hover:text-ink">
        ← {note.isOwner ? "Tất cả ghi chú" : "Được chia sẻ với bạn"}
      </Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <SubjectBadge subject={findSubject(note.subjectId) ?? note.subject ?? undefined} />
          <h1 className="mt-2 text-3xl font-bold wrap-anywhere">{note.title}</h1>
          <p className="mt-1 text-xs text-muted">
            Cập nhật {formatDate(note.updatedAt)} · {note.source ? `Tạo từ ${SOURCE_NAME[note.source.kind]}` : note.fromPdf ? "Tạo từ tài liệu" : "Ghi chú văn bản"}
            {!note.isOwner && ` · Được chia sẻ bởi ${note.owner.name}`}
            {note.isOwner && note.sharedWith.length > 0 && ` · Đang chia sẻ với ${note.sharedWith.length} người`}
          </p>
        </div>
        {note.isOwner ? (
          <div className="flex flex-wrap gap-2">
            {exportMenu}
            <button onClick={() => setSharing(true)} className="btn-outline">🤝 Chia sẻ</button>
            <Link href={`/notes/${id}/edit`} className="btn-outline">✎ Chỉnh sửa</Link>
            <button onClick={remove} className="btn-outline text-danger">🗑 Xóa</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {exportMenu}
            <button onClick={leaveShared} className="btn-outline">Bỏ khỏi danh sách</button>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <NoteContent content={note.content} focus={clickedFocus ?? linkedFocus} />
          <AskAI
            path={`/notes/${id}/questions`}
            title="💬 Hỏi AI về ghi chú"
            hint="AI chỉ trả lời dựa trên nội dung ghi chú này, không dùng kiến thức bên ngoài."
            placeholder="Đặt câu hỏi về nội dung ghi chú..."
            suggestions={SUGGESTIONS}
            onQuote={(text) => setClickedFocus({ text })}
          />
        </div>

        <div className="space-y-4">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">✨ Tóm tắt AI</h2>
              {note.aiSummary && <span className="text-[11px] text-muted">{formatDateTime(note.aiSummary.generatedAt)}</span>}
            </div>
            {note.aiSummary ? (
              <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm">
                {note.aiSummary.points.map((point, i) => <li key={i}><MathText text={point} /></li>)}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-muted">
                {note.isOwner ? "Chưa có bản tóm tắt. AI sẽ rút ra 3–7 ý chính từ ghi chú." : "Chủ ghi chú chưa tạo bản tóm tắt."}
              </p>
            )}
            {summaryError && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{summaryError}</p>}
            {note.isOwner && (
              <>
                <button onClick={summarize} disabled={summarizing} className="btn-ai w-full">
                  {summarizing ? "AI đang tóm tắt..." : note.aiSummary ? "↻ Tóm tắt lại" : "✨ Tạo tóm tắt"}
                </button>
                {summarizing && <button onClick={cancelWaiting} className="mt-2 w-full text-xs text-muted underline">Hủy chờ</button>}
              </>
            )}
            <p className="mt-3 text-[11px] text-muted">Nội dung do AI tạo, hãy kiểm tra lại.</p>
          </section>

          <section className="card p-5">
            <h2 className="font-semibold">📋 Luyện tập với AI</h2>
            <p className="mb-3 mt-1 text-xs text-muted">{questionCount} câu hỏi · 4 lựa chọn mỗi câu</p>
            <label className="mb-1 block text-xs font-medium" htmlFor="question-count">Số câu hỏi</label>
            <div className="mb-2 flex gap-2">
              <input
                id="question-count"
                type="number"
                min={1}
                max={100}
                className="input w-16 px-2"
                value={countText}
                onChange={(e) => setCountText(e.target.value)}
                onBlur={() => setCountText(String(questionCount))}
              />
              {[10, 20, 50, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCountText(String(n))}
                  className={`flex-1 rounded-lg border text-xs font-semibold ${questionCount === n ? "border-primary bg-primary-soft text-primary" : "border-line hover:bg-canvas"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            {questionCount > 10 && (
              <p className="mb-3 text-[11px] text-muted">
                AI tạo mỗi lượt 10 câu ({Math.ceil(questionCount / 10)} lượt), có thể mất {questionCount > 30 ? "5–15" : "1–5"} phút.
                Ghi chú ngắn có thể không đủ ý cho nhiều câu khác nhau.
              </p>
            )}
            {quizError && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{quizError}</p>}
            <button onClick={createQuiz} disabled={creatingQuiz} className="btn-primary mt-1 w-full">
              {creatingQuiz ? "AI đang tạo quiz..." : "+ Tạo quiz mới"}
            </button>
            {creatingQuiz && quizJob && (
              <div className="mt-3">
                <div className="h-2 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full bg-primary transition-all" style={{ width: `${quizJob.progress}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-muted">{quizJob.message} Bạn có thể rời trang, quiz vẫn được tạo và hiện trong lịch sử.</p>
              </div>
            )}
            {creatingQuiz && <button onClick={cancelWaiting} className="mt-2 w-full text-xs text-muted underline">Hủy chờ</button>}
          </section>

          <FlashcardPanel noteId={id} />

          <section className="card p-5">
            <h2 className="font-semibold">🗺 Lộ trình ôn</h2>
            <p className="mb-3 mt-1 text-xs text-muted">AI chia tài liệu thành các chặng học, tìm thêm thông tin trên mạng và xếp lịch theo ngày thi.</p>
            <Link href={`/roadmaps?noteId=${id}`} className="btn-outline w-full">Lập lộ trình từ ghi chú này</Link>
          </section>

          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Lịch sử luyện tập</h2>
              {best !== null && <span className="badge bg-primary-soft text-primary">Cao nhất {best.score}/{best.total}</span>}
            </div>
            {quizzes.length === 0 && <p className="text-sm text-muted">Chưa có quiz nào.</p>}
            <ul className="space-y-2">
              {quizzes.map((quiz, i) => (
                <li key={quiz.id} className="rounded-lg border border-line p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Quiz {quizzes.length - i}</span>
                    <Link href={`/quizzes/${quiz.id}`} className="text-xs font-semibold text-primary">
                      {quiz.attempts.length ? "Làm lại" : "Làm bài"} →
                    </Link>
                  </div>
                  <p className="text-xs text-muted">
                    {quiz.questions.length} câu · {formatDateTime(quiz.createdAt)} · {quiz.attempts.length} lần làm
                  </p>
                  {quiz.attempts.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-x-2 text-xs">
                      Xem lại:
                      {quiz.attempts.map((a, n) => (
                        <Link key={n} href={`/quizzes/${quiz.id}/attempts/${n}`} className="font-medium text-primary underline" title={`Lần ${n + 1}, ${formatDateTime(a.submittedAt)}`}>
                          {a.score}/{a.total}
                        </Link>
                      ))}
                    </p>
                  )}
                  <Link href={`/quizzes/${quiz.id}/edit`} className="mt-1 inline-block text-xs text-muted hover:text-ink">✎ Sửa câu hỏi</Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      {sharing && <ShareModal note={note} onChange={setNote} onClose={() => setSharing(false)} />}
    </div>
  );
}
