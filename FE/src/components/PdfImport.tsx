"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { api, ApiError, codeText, errorText, PdfImportJob } from "@/lib/api";
import { useJobs } from "./JobsProvider";
import { useSubjects } from "./SubjectsProvider";
import { useToast } from "./ToastProvider";

/** Dung lượng tối đa, khớp PDF_MAX_MB ở backend. */
const MAX_MB = 50;
const POLL_MS = 2000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tải PDF, Word hoặc PowerPoint lên, AI đọc và ghi các ý chính thành một ghi chú mới.
 * Khi sửa ghi chú (có `onExtracted`): không tạo ghi chú mới mà trả nội dung để chèn thêm vào ghi chú đang sửa.
 * File nặng được backend xử lý nền; ở đây hỏi tiến độ mỗi 2 giây cho tới khi xong.
 */
export function PdfImport({ onExtracted }: { onExtracted?: (content: string) => void } = {}) {
  const appendMode = Boolean(onExtracted);
  const router = useRouter();
  const { subjects } = useSubjects();
  const toast = useToast();
  const { refresh: refreshJobs, watch } = useJobs();
  const [file, setFile] = useState<File | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [job, setJob] = useState<PdfImportJob | null>(null);
  // Dừng hỏi tiến độ khi rời trang (job vẫn chạy tiếp ở backend).
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function waitForJob(id: string): Promise<PdfImportJob | null> {
    let failures = 0;
    while (active.current) {
      await sleep(POLL_MS);
      try {
        const current = (await api<PdfImportJob>(`/notes/import-pdf/${id}`)).data;
        failures = 0;
        setJob(current);
        if (current.status === "done" || current.status === "failed") return current;
      } catch (e) {
        // Mạng chập chờn thì thử lại vài lần trước khi báo lỗi.
        if (++failures >= 5 || (e instanceof ApiError && e.code === "JOB_NOT_FOUND")) throw e;
      }
    }
    return null;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return setError("Hãy chọn một file PDF, Word hoặc PowerPoint.");
    if (!appendMode && !subjectId) return setError("Hãy chọn môn học.");
    if (file.size > MAX_MB * 1024 * 1024) return setError(`File tối đa ${MAX_MB} MB.`);

    const form = new FormData();
    form.append("file", file);
    if (appendMode) {
      form.append("mode", "extract");
    } else {
      form.append("subjectId", subjectId);
      if (title.trim()) form.append("title", title.trim());
    }

    setError("");
    setLoading(true);
    setJob(null);
    let unwatch = () => {};
    try {
      const started = (await api<PdfImportJob>("/notes/import-pdf", { method: "POST", body: form })).data;
      setJob(started);
      unwatch = watch(started.id); // trang này tự báo khi xong
      void refreshJobs();
      const finished = await waitForJob(started.id);
      // Rời trang khi AI chưa đọc xong: từ đây việc nền báo ở đầu trang.
      if (!finished) return unwatch();
      if (finished.status === "done" && onExtracted && finished.content) {
        onExtracted(finished.content);
        toast("Đã thêm ý chính của tài liệu vào nội dung. Bấm “Lưu ghi chú” để lưu.");
        setFile(null);
        setJob(null);
        setLoading(false);
        return;
      }
      if (finished.status === "done" && finished.noteId) {
        toast("AI đã đọc xong tài liệu và tạo ghi chú.");
        return router.push(`/notes/${finished.noteId}`);
      }
      const failure = finished.error ?? { code: "INTERNAL_ERROR", message: "Đã xảy ra lỗi." };
      setError(codeText(failure.code, failure.message));
      setLoading(false);
    } catch (e) {
      const details = e instanceof ApiError ? e.details : null;
      setError(details ? Object.values(details).join(" ") : errorText(e));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mb-6 space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold">📄 {appendMode ? "Thêm nội dung từ tài liệu" : "Tạo ghi chú từ tài liệu"}</h2>
        {appendMode && <p className="text-sm text-muted">Ý chính của tài liệu sẽ được chèn vào cuối nội dung bên dưới, bạn xem lại rồi bấm “Lưu ghi chú”.</p>}
        <p className="text-sm text-muted">Nhận file PDF, Word (.docx), PowerPoint (.pptx); PDF ảnh scan cũng đọc được nhưng chậm hơn. AI đọc toàn bộ tài liệu (tối đa {MAX_MB} MB; đọc hết PDF ~100–200 trang, giáo trình dài hơn thì đọc các đoạn rải đều), rồi ghi ý chính của cả tài liệu và từng chương{appendMode ? "." : " thành một ghi chú mới."}</p>
      </div>
      <div className={appendMode ? "" : "grid gap-4 sm:grid-cols-2"}>
        <div>
          <label className="mb-1 block text-sm font-semibold">File tài liệu *</label>
          <input
            key={file ? "chosen" : "empty"}
            type="file"
            accept=".pdf,.docx,.pptx"
            className="input"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>
        {!appendMode && <div>
          <label className="mb-1 block text-sm font-semibold">Môn học *</label>
          <select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Chọn môn học</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>}
      </div>
      {!appendMode && <div>
        <label className="mb-1 block text-sm font-semibold">Tiêu đề (để trống thì AI tự đặt)</label>
        <input className="input" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Chương 3 - Mạng máy tính" />
      </div>}
      {loading && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-primary-soft">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{ width: `${Math.max(3, job?.progress ?? 0)}%` }}
            />
          </div>
          <p className="text-sm text-muted">
            {job ? `${job.message} (${job.progress}%)` : "Đang tải file lên..."}
          </p>
        </div>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="flex items-center justify-end gap-3">
        {loading && <span className="text-sm text-muted">{appendMode ? "Tài liệu dài có thể mất 5–15 phút, bạn hãy để trang này mở." : "Tài liệu dài có thể mất 5–15 phút. Bạn cứ sang trang khác, khi xong sẽ có thông báo."}</span>}
        <button className="btn-primary" disabled={loading}>{loading ? "Đang phân tích..." : appendMode ? "✨ Phân tích và thêm vào ghi chú" : "✨ Phân tích tài liệu"}</button>
      </div>
    </form>
  );
}
