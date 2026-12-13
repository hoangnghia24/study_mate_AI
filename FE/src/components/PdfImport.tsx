"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { api, ApiError, errorText, Note } from "@/lib/api";
import { useSubjects } from "./SubjectsProvider";

/** Tải PDF lên, AI đọc và ghi các ý chính thành một ghi chú mới. */
export function PdfImport() {
  const router = useRouter();
  const { subjects } = useSubjects();
  const [file, setFile] = useState<File | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return setError("Hãy chọn một file PDF.");
    if (!subjectId) return setError("Hãy chọn môn học.");
    if (file.size > 10 * 1024 * 1024) return setError("File PDF tối đa 10 MB.");

    const form = new FormData();
    form.append("file", file);
    form.append("subjectId", subjectId);
    if (title.trim()) form.append("title", title.trim());

    setError("");
    setLoading(true);
    try {
      const res = await api<Note>("/notes/import-pdf", { method: "POST", body: form });
      router.push(`/notes/${res.data.id}`);
    } catch (e) {
      const details = e instanceof ApiError ? e.details : null;
      setError(details ? Object.values(details).join(" ") : errorText(e));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mb-6 space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold">📄 Tạo ghi chú từ file PDF</h2>
        <p className="text-sm text-muted">AI sẽ đọc tài liệu và ghi lại các ý chính thành một ghi chú mới.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-semibold">File PDF *</label>
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="input"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-semibold">Môn học *</label>
          <select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Chọn môn học</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold">Tiêu đề (để trống thì AI tự đặt)</label>
        <input className="input" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Chương 3 - Mạng máy tính" />
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="flex items-center justify-end gap-3">
        {loading && <span className="text-sm text-muted">AI đang đọc tài liệu, có thể mất 1–2 phút...</span>}
        <button className="btn-primary" disabled={loading}>{loading ? "Đang phân tích..." : "✨ Phân tích PDF"}</button>
      </div>
    </form>
  );
}
