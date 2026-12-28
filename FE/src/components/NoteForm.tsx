"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText, formatDateTime, Note } from "@/lib/api";
import { clearDraft, readDraft, saveDraft } from "@/lib/draft";
import { htmlText, NOTE_TEXT_MAX, toHtml } from "@/lib/noteHtml";
import { useAuth } from "./AuthProvider";
import { PdfImport } from "./PdfImport";
import { RichEditor, RichEditorHandle } from "./RichEditor";
import { useSubjects } from "./SubjectsProvider";
import { useToast } from "./ToastProvider";

type Errors = Partial<Record<"title" | "content" | "subjectId" | "form", string>>;

type Draft = {
  title: string;
  content: string;
  subjectId: string;
  /** updatedAt của ghi chú lúc bắt đầu sửa, để phát hiện ghi chú đã được lưu ở nơi khác. */
  updatedAt?: string;
  savedAt: string;
};

/** Form tạo/sửa ghi chú. Nội dung đang soạn tự lưu nháp trên trình duyệt và được khôi phục khi mở lại. */
export function NoteForm({ note }: { note?: Note }) {
  const { user } = useAuth();
  const draftKey = `note:${user?.id}:${note?.id ?? "new"}`;
  // Tăng version để dựng lại form từ đầu khi bỏ bản nháp.
  const [version, setVersion] = useState(0);
  return (
    <NoteFormFields
      key={version}
      note={note}
      draftKey={draftKey}
      onDiscard={() => {
        clearDraft(draftKey);
        setVersion((v) => v + 1);
      }}
    />
  );
}

function NoteFormFields({ note, draftKey, onDiscard }: { note?: Note; draftKey: string; onDiscard: () => void }) {
  const router = useRouter();
  const { subjects, error: subjectsError, reload: reloadSubjects } = useSubjects();
  const toast = useToast();
  const [draft] = useState(() => readDraft<Draft>(draftKey));
  const [title, setTitle] = useState(draft?.title ?? note?.title ?? "");
  // Nội dung là HTML của trình soạn thảo; giới hạn 20.000 ký tự tính trên phần chữ.
  const [initialContent] = useState(draft?.content ?? note?.content ?? "");
  const [content, setContent] = useState(initialContent);
  const [textLength, setTextLength] = useState(() => htmlText(initialContent).length);
  const editor = useRef<RichEditorHandle | null>(null);
  const setEditor = useCallback((handle: RichEditorHandle | null) => {
    editor.current = handle;
  }, []);
  const [subjectId, setSubjectId] = useState(draft?.subjectId ?? note?.subjectId ?? "");
  const openedAt = draft ? draft.updatedAt : note?.updatedAt;
  const [conflict, setConflict] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const hasImage = /<img\s/i.test(content);
  const isEmpty = !title.trim() && !htmlText(content).trim() && !hasImage;
  const changed = note ? title !== note.title || content !== note.content || subjectId !== note.subjectId : !isEmpty;

  useEffect(() => {
    if (!changed) return clearDraft(draftKey);
    if (saveDraft(draftKey, { title, content, subjectId, updatedAt: openedAt, savedAt: new Date().toISOString() } satisfies Draft)) return;
    // Trình duyệt không cho lưu nháp thì ít nhất hỏi lại trước khi đóng/tải lại trang.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed, draftKey, title, content, subjectId, openedAt]);

  function validate(): Errors {
    const result: Errors = {};
    if (!title.trim()) result.title = "Tiêu đề không được để trống.";
    else if (title.length > 150) result.title = "Tiêu đề tối đa 150 ký tự.";
    if (!htmlText(content).trim() && !hasImage) result.content = "Nội dung không được để trống.";
    else if (textLength > NOTE_TEXT_MAX) result.content = "Nội dung tối đa 20.000 ký tự.";
    if (!subjectId) result.subjectId = "Hãy chọn môn học.";
    return result;
  }

  /** overwrite: người dùng đã biết ghi chú bị sửa ở nơi khác và vẫn muốn lưu bản của mình. */
  async function save(overwrite = false) {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setConflict(false);
    try {
      const res = await api<Note>(note ? `/notes/${note.id}` : "/notes", {
        method: note ? "PUT" : "POST",
        body: { title: title.trim(), content, subjectId, updatedAt: overwrite ? undefined : openedAt },
      });
      clearDraft(draftKey);
      toast(note ? "Đã lưu thay đổi." : "Đã tạo ghi chú.");
      router.push(`/notes/${res.data.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "NOTE_CONFLICT") setConflict(true);
      else setErrors(e instanceof ApiError && e.details ? e.details : { form: errorText(e) });
      setSaving(false);
    }
  }

  /** Chèn ý chính từ tài liệu (đã có tiêu đề, danh sách) vào cuối nội dung. */
  function appendFromSource(extra: string) {
    editor.current?.appendHtml(toHtml(extra));
  }

  return (
    <>
    {note && <PdfImport onExtracted={appendFromSource} />}
    {draft && (
      <p className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm">
        Đã khôi phục bản nháp chưa lưu lúc {formatDateTime(draft.savedAt)}.{" "}
        <button type="button" onClick={() => confirm("Bỏ bản nháp này?") && onDiscard()} className="font-semibold text-primary underline">Bỏ bản nháp</button>
      </p>
    )}
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save();
      }}
      className="card space-y-4 p-6"
    >
      <div>
        <label htmlFor="note-title" className="mb-1 block text-sm font-semibold">Tiêu đề *</label>
        <input id="note-title" className={`input ${errors.title ? "border-danger" : ""}`} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Nhập tiêu đề" />
        {errors.title && <p className="mt-1 text-xs text-danger">{errors.title}</p>}
      </div>
      <div>
        <label htmlFor="note-subject" className="mb-1 block text-sm font-semibold">Môn học *</label>
        <select id="note-subject" className={`input ${errors.subjectId ? "border-danger" : ""}`} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
          <option value="">Chọn môn học</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {errors.subjectId && <p className="mt-1 text-xs text-danger">{errors.subjectId}</p>}
        {subjectsError && (
          <p className="mt-1 text-xs text-danger">
            Không tải được môn học: {subjectsError} <button type="button" onClick={reloadSubjects} className="underline">Thử lại</button>
          </p>
        )}
        {!subjectsError && subjects.length === 0 && <p className="mt-1 text-xs text-muted">Chưa có môn học. Bấm “Quản lý môn học” ở thanh bên để thêm.</p>}
      </div>
      <div>
        <p className="mb-1 text-sm font-semibold">Nội dung *</p>
        <RichEditor
          value={initialContent}
          invalid={Boolean(errors.content)}
          handleRef={setEditor}
          onChange={(html, length) => {
            setContent(html);
            setTextLength(length);
          }}
        />
        <div className="mt-1 flex justify-between text-xs">
          <span className="text-danger">{errors.content}</span>
          <span className={textLength > NOTE_TEXT_MAX ? "font-semibold text-danger" : "text-muted"}>{textLength.toLocaleString("vi-VN")} / 20.000 ký tự</span>
        </div>
      </div>
      {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{errors.form}</p>}
      {conflict && note && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm">
          <p>Ghi chú này đã được sửa ở tab hoặc thiết bị khác sau khi bạn mở. Nội dung của bạn chưa được lưu.</p>
          <p className="mt-1 flex flex-wrap gap-4 font-semibold text-primary">
            <a href={`/notes/${note.id}`} target="_blank" className="underline">Xem bản mới nhất</a>
            <button type="button" onClick={() => save(true)} className="underline">Vẫn lưu bản của tôi</button>
          </p>
        </div>
      )}
      <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
        {changed && <span className="mr-auto text-xs text-muted">Bản nháp tự lưu trên trình duyệt này.</span>}
        <Link
          href={note ? `/notes/${note.id}` : "/notes"}
          onNavigate={(event) => {
            if (!changed) return;
            if (confirm("Bỏ nội dung đang soạn?")) clearDraft(draftKey);
            else event.preventDefault();
          }}
          className="btn-outline"
        >
          Hủy
        </Link>
        <button className="btn-primary" disabled={saving}>{saving ? "Đang lưu..." : "✓ Lưu ghi chú"}</button>
      </div>
    </form>
    </>
  );
}
