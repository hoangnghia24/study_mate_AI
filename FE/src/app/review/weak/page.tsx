"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AiWait } from "@/components/AiWait";
import { QuizProgress } from "@/components/QuizProgress";
import { QuizTypePicker } from "@/components/QuizTypePicker";
import { useToast } from "@/components/ToastProvider";
import { useQuizCreator } from "@/components/useQuizCreator";
import { api, errorText, NoteTopics, QuestionType } from "@/lib/api";

const COUNTS = [5, 10, 15, 20];

/** Chủ đề của một ghi chú và nút tạo quiz mới cho các chủ đề được chọn (chọn sẵn các chủ đề yếu). */
function NoteCard({ note, busy, onCreate, onClassified }: {
  note: NoteTopics;
  busy: boolean;
  onCreate: (topics: string[]) => void;
  onClassified: () => void;
}) {
  const toast = useToast();
  const [picked, setPicked] = useState(() => new Set(note.topics.filter((t) => t.weak).map((t) => t.topic)));
  const [classifying, setClassifying] = useState(false);
  const [wait, setWait] = useState("");

  async function classify() {
    setClassifying(true);
    try {
      const res = await api<{ classified: number; remaining: number }>(`/review/topics/${note.noteId}/classify`, { method: "POST", onWait: setWait });
      toast(`Đã xếp chủ đề cho ${res.data.classified} câu.`);
      onClassified();
    } catch (e) {
      toast(errorText(e), "error");
      setClassifying(false);
      setWait("");
    }
  }

  return (
    <section className="card min-w-0 p-5">
      <Link href={`/notes/${note.noteId}`} className="font-semibold wrap-anywhere hover:text-primary">📝 {note.noteTitle}</Link>
      <ul className="mt-3 space-y-2">
        {note.topics.map((t) => (
          <li key={t.topic}>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2 text-sm hover:bg-canvas">
              <input
                type="checkbox"
                className="mt-1"
                checked={picked.has(t.topic)}
                onChange={() =>
                  setPicked((old) => {
                    const next = new Set(old);
                    if (!next.delete(t.topic)) next.add(t.topic);
                    return next;
                  })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="font-medium wrap-anywhere">{t.topic}</span>
                <span className={`block text-xs ${t.weak ? "text-danger" : "text-muted"}`}>
                  {t.wrong ? `Sai ${t.wrong}/${t.total} câu gần đây` : `Đúng cả ${t.total} câu gần đây`}
                </span>
              </span>
              {t.weak && <span className="badge shrink-0 bg-red-50 text-danger">Cần luyện</span>}
            </label>
          </li>
        ))}
      </ul>
      {note.topics.length > 0 && (
        <button className="btn-primary mt-4 w-full" disabled={busy || !picked.size} onClick={() => onCreate([...picked])}>
          {picked.size ? `🎯 Tạo quiz mới cho ${picked.size} chủ đề` : "Chọn chủ đề để tạo quiz"}
        </button>
      )}
      {note.untagged > 0 && (
        <p className="mt-3 text-xs text-muted">
          {note.untagged} câu bạn đã làm chưa có chủ đề vì được tạo từ trước.{" "}
          <button className="font-semibold text-violet underline" disabled={classifying} onClick={classify}>
            {classifying ? "AI đang xếp..." : "Để AI xếp chủ đề"}
          </button>
        </p>
      )}
      <AiWait message={wait} />
    </section>
  );
}

function WeakTopics() {
  const noteId = useSearchParams().get("noteId") ?? "";
  const { create, cancel, creating, error: createError, job } = useQuizCreator();
  const [notes, setNotes] = useState<NoteTopics[] | null>(null);
  // Đổi mỗi lần tải lại để các ô chọn được đặt lại theo số liệu mới.
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [count, setCount] = useState(5);
  const [types, setTypes] = useState<QuestionType[]>(["choice"]);

  const load = useCallback(() => {
    api<NoteTopics[]>(`/review/topics${noteId ? `?noteId=${noteId}` : ""}`)
      .then((res) => {
        setNotes(res.data);
        setVersion((v) => v + 1);
      })
      .catch((e) => setError(errorText(e)));
  }, [noteId]);
  useEffect(load, [load]);

  if (error) return <p className="card p-6 text-danger">{error}</p>;
  const weak = notes?.flatMap((n) => n.topics).filter((t) => t.weak).length ?? 0;

  return (
    <div>
      <h1 className="text-3xl font-bold">Phần yếu</h1>
      <p className="mb-6 mt-1 text-sm text-muted">
        Các chủ đề bạn hay sai, tính theo kết quả mới nhất của tối đa 10 câu gần đây mỗi chủ đề. AI sẽ tạo câu hỏi mới, không lặp lại câu cũ.
        {noteId && <> <Link href="/review/weak" className="font-semibold text-primary underline">Xem mọi ghi chú</Link></>}
      </p>

      {notes === null && <p className="text-sm text-muted">Đang tải...</p>}
      {notes?.length === 0 && (
        <div className="card p-8 text-center">
          <p className="text-4xl">📋</p>
          <p className="mt-3 text-lg font-bold">Chưa có kết quả quiz nào</p>
          <p className="mt-1 text-sm text-muted">Làm quiz ở các ghi chú, chủ đề bạn hay sai sẽ hiện ở đây.</p>
          <Link href="/notes" className="btn-primary mt-5">Đến ghi chú</Link>
        </div>
      )}
      {notes && notes.length > 0 && (
        <>
          <div className="card mb-6 p-5">
            <p className="mb-4 text-sm">
              {weak ? <><b className="text-2xl text-danger">{weak}</b> chủ đề cần luyện thêm</> : "Chưa thấy chủ đề nào yếu. Bạn vẫn có thể chọn chủ đề để luyện thêm."}
            </p>
            <div className="flex flex-wrap gap-x-8">
              <fieldset className="mb-3">
                <legend className="mb-1 text-xs font-medium">Số câu hỏi</legend>
                <div className="flex gap-1.5">
                  {COUNTS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={count === n}
                      onClick={() => setCount(n)}
                      className={`w-10 rounded-lg border py-1 text-xs font-semibold ${count === n ? "border-primary bg-primary-soft text-primary" : "border-line hover:bg-canvas"}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </fieldset>
              <QuizTypePicker value={types} onChange={setTypes} />
            </div>
            {createError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{createError}</p>}
            {creating && (
              <div>
                <p className="text-sm font-semibold text-violet">AI đang tạo quiz...</p>
                {job && <QuizProgress job={job} />}
                <button onClick={cancel} className="mt-2 text-xs text-muted underline">Hủy chờ</button>
              </div>
            )}
          </div>
          <div className="grid items-start gap-4 md:grid-cols-2">
            {notes.map((note) => (
              <NoteCard
                key={`${note.noteId}-${version}`}
                note={note}
                busy={creating}
                onCreate={(topics) => create(note.noteId, { count, types, topics })}
                onClassified={load}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function WeakTopicsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Đang tải...</p>}>
      <WeakTopics />
    </Suspense>
  );
}
