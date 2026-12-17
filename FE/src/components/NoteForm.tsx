"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useRef, useState } from "react";
import { api, ApiError, errorText, Note } from "@/lib/api";
import { htmlText, NOTE_TEXT_MAX, toHtml } from "@/lib/noteHtml";
import { PdfImport } from "./PdfImport";
import { RichEditor, RichEditorHandle } from "./RichEditor";
import { useSubjects } from "./SubjectsProvider";
import { useToast } from "./ToastProvider";

type Errors = Partial<Record<"title" | "content" | "subjectId" | "form", string>>;

export function NoteForm({ note }: { note?: Note }) {
  const router = useRouter();
  const { subjects } = useSubjects();
  const toast = useToast();
  const [title, setTitle] = useState(note?.title ?? "");
  // Nội dung là HTML của trình soạn thảo; giới hạn 20.000 ký tự tính trên phần chữ.
  const [content, setContent] = useState(note?.content ?? "");
  const [textLength, setTextLength] = useState(() => htmlText(note?.content ?? "").length);
  const editor = useRef<RichEditorHandle | null>(null);
  const setEditor = useCallback((handle: RichEditorHandle | null) => {
    editor.current = handle;
  }, []);
  const [subjectId, setSubjectId] = useState(note?.subjectId ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  function validate(): Errors {
    const result: Errors = {};
    if (!title.trim()) result.title = "Tiêu đề không được để trống.";
    else if (title.length > 150) result.title = "Tiêu đề tối đa 150 ký tự.";
    const hasImage = /<img\s/i.test(content);
    if (!htmlText(content).trim() && !hasImage) result.content = "Nội dung không được để trống.";
    else if (textLength > NOTE_TEXT_MAX) result.content = "Nội dung tối đa 20.000 ký tự.";
    if (!subjectId) result.subjectId = "Hãy chọn môn học.";
    return result;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      const res = await api<Note>(note ? `/notes/${note.id}` : "/notes", {
        method: note ? "PUT" : "POST",
        body: { title: title.trim(), content, subjectId },
      });
      toast(note ? "Đã lưu thay đổi." : "Đã tạo ghi chú.");
      router.push(`/notes/${res.data.id}`);
    } catch (e) {
      setErrors(e instanceof ApiError && e.details ? e.details : { form: errorText(e) });
      setSaving(false);
    }
  }

  /** Chèn ý chính từ PDF (đã có tiêu đề, danh sách) vào cuối nội dung. */
  function appendFromPdf(extra: string) {
    editor.current?.appendHtml(toHtml(extra));
  }

  return (
    <>
    {note && <PdfImport onExtracted={appendFromPdf} />}
    <form onSubmit={submit} className="card space-y-4 p-6">
      <div>
        <label className="mb-1 block text-sm font-semibold">Tiêu đề *</label>
        <input className={`input ${errors.title ? "border-danger" : ""}`} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Nhập tiêu đề" />
        {errors.title && <p className="mt-1 text-xs text-danger">{errors.title}</p>}
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold">Môn học *</label>
        <select className={`input ${errors.subjectId ? "border-danger" : ""}`} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
          <option value="">Chọn môn học</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {errors.subjectId && <p className="mt-1 text-xs text-danger">{errors.subjectId}</p>}
        {subjects.length === 0 && <p className="mt-1 text-xs text-muted">Chưa có môn học. Bấm “Quản lý môn học” ở thanh bên để thêm.</p>}
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold">Nội dung *</label>
        <RichEditor
          value={note?.content ?? ""}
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
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Link href={note ? `/notes/${note.id}` : "/notes"} className="btn-outline">Hủy</Link>
        <button className="btn-primary" disabled={saving}>{saving ? "Đang lưu..." : "✓ Lưu ghi chú"}</button>
      </div>
    </form>
    </>
  );
}
