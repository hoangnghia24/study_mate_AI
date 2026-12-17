"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { api, ApiError, errorText, Note } from "@/lib/api";
import { PdfImport } from "./PdfImport";
import { useSubjects } from "./SubjectsProvider";
import { useToast } from "./ToastProvider";

type Errors = Partial<Record<"title" | "content" | "subjectId" | "form", string>>;

export function NoteForm({ note }: { note?: Note }) {
  const router = useRouter();
  const { subjects } = useSubjects();
  const toast = useToast();
  const [title, setTitle] = useState(note?.title ?? "");
  const [content, setContent] = useState(note?.content ?? "");
  const [subjectId, setSubjectId] = useState(note?.subjectId ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  function validate(): Errors {
    const result: Errors = {};
    if (!title.trim()) result.title = "Tiêu đề không được để trống.";
    else if (title.length > 150) result.title = "Tiêu đề tối đa 150 ký tự.";
    if (!content.trim()) result.content = "Nội dung không được để trống.";
    else if (content.length > 20000) result.content = "Nội dung tối đa 20.000 ký tự.";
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

  /** Chèn ý chính từ PDF vào cuối nội dung (cắt bớt nếu vượt 20.000 ký tự). */
  function appendFromPdf(extra: string) {
    setContent((current) => {
      const joined = current.trim() ? `${current.trimEnd()}\n\n${extra}` : extra;
      if (joined.length > 20000) {
        setErrors((e) => ({ ...e, content: "Nội dung vượt 20.000 ký tự nên phần cuối từ PDF đã bị cắt bớt." }));
      }
      return joined.slice(0, 20000);
    });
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
        <textarea className={`input min-h-64 ${errors.content ? "border-danger" : ""}`} value={content} maxLength={20000} onChange={(e) => setContent(e.target.value)} placeholder="Viết nội dung bài học..." />
        <div className="mt-1 flex justify-between text-xs">
          <span className="text-danger">{errors.content}</span>
          <span className="text-muted">{content.length} / 20.000</span>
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
