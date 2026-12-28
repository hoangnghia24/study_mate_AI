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

type Mode = "file" | "link";
const TABS: { mode: Mode; label: string }[] = [
  { mode: "file", label: "📁 Tải file" },
  { mode: "link", label: "🔗 Dán link YouTube / trang web" },
];

/**
 * Nhập tài liệu: tải file (PDF, Word, PowerPoint, Excel) hoặc dán link (video YouTube, trang web).
 * AI đọc và ghi các ý chính thành một ghi chú mới.
 * Khi sửa ghi chú (có `onExtracted`): không tạo ghi chú mới mà trả nội dung để chèn thêm vào ghi chú đang sửa.
 * Tài liệu được backend xử lý nền; ở đây hỏi tiến độ mỗi 2 giây cho tới khi xong.
 */
export function PdfImport({ onExtracted }: { onExtracted?: (content: string) => void } = {}) {
  const appendMode = Boolean(onExtracted);
  const router = useRouter();
  const { subjects } = useSubjects();
  const toast = useToast();
  const { refresh: refreshJobs, watch } = useJobs();
  const [mode, setMode] = useState<Mode>("file");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  // Đổi key để làm trống ô chọn file sau khi nhập xong; không đổi lúc vừa chọn, nếu không tên file biến mất.
  const [fileInputKey, setFileInputKey] = useState(0);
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
    if (mode === "file" && !file) return setError("Hãy chọn một file PDF, Word, PowerPoint hoặc Excel.");
    if (mode === "link" && !url.trim()) return setError("Hãy dán link video YouTube hoặc trang web.");
    if (!appendMode && !subjectId) return setError("Hãy chọn môn học.");
    if (mode === "file" && file && file.size > MAX_MB * 1024 * 1024) return setError(`File tối đa ${MAX_MB} MB.`);

    const options: Record<string, string> = appendMode ? { mode: "extract" } : { subjectId, ...(title.trim() && { title: title.trim() }) };
    let request: { path: string; body: unknown };
    if (mode === "file" && file) {
      const form = new FormData();
      form.append("file", file);
      for (const [name, value] of Object.entries(options)) form.append(name, value);
      request = { path: "/notes/import-pdf", body: form };
    } else {
      request = { path: "/notes/import-url", body: { url: url.trim(), ...options } };
    }

    setError("");
    setLoading(true);
    setJob(null);
    let unwatch = () => {};
    try {
      const started = (await api<PdfImportJob>(request.path, { method: "POST", body: request.body })).data;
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
        setFileInputKey((k) => k + 1);
        setUrl("");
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
        <p className="text-sm text-muted">AI đọc tài liệu rồi ghi ý chính của cả tài liệu và từng phần{appendMode ? "." : " thành một ghi chú mới."}</p>
      </div>
      <div role="tablist" aria-label="Nguồn tài liệu" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.mode}
            type="button"
            role="tab"
            aria-selected={mode === tab.mode}
            disabled={loading}
            onClick={() => {
              setMode(tab.mode);
              setError("");
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${mode === tab.mode ? "bg-primary-soft text-primary" : "text-muted hover:bg-canvas"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className={appendMode ? "" : "grid gap-4 sm:grid-cols-2"}>
        {/* Chỉ ẩn ô chọn file khi sang tab link, để quay lại vẫn thấy tên file đã chọn. */}
        <div hidden={mode !== "file"}>
            <label htmlFor="import-file" className="mb-1 block text-sm font-semibold">File tài liệu *</label>
            <input
              id="import-file"
              key={fileInputKey}
              type="file"
              accept=".pdf,.docx,.pptx,.xlsx"
              className="input"
              disabled={loading}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <p className="mt-1 text-xs text-muted">
              PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), tối đa {MAX_MB} MB. PDF ảnh scan đọc được nhưng chậm hơn. Tài liệu quá dài (trên khoảng 200 trang) thì AI đọc các đoạn rải đều.
            </p>
        </div>
        {mode === "link" && (
          <div>
            <label htmlFor="import-url" className="mb-1 block text-sm font-semibold">Link video hoặc trang web *</label>
            <input
              id="import-url"
              inputMode="url"
              className="input"
              value={url}
              maxLength={2000}
              disabled={loading}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
            />
            <p className="mt-1 text-xs text-muted">
              Video YouTube cần có phụ đề (nút CC), kể cả phụ đề tự động. Trang web cần xem được mà không phải đăng nhập.
            </p>
          </div>
        )}
        {!appendMode && <div>
          <label htmlFor="import-subject" className="mb-1 block text-sm font-semibold">Môn học *</label>
          <select id="import-subject" className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Chọn môn học</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>}
      </div>
      {!appendMode && <div>
        <label htmlFor="import-title" className="mb-1 block text-sm font-semibold">Tiêu đề (để trống thì AI tự đặt)</label>
        <input id="import-title" className="input" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Chương 3 - Mạng máy tính" />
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
            {job ? `${job.message} (${job.progress}%)` : (mode === "file" ? "Đang tải file lên..." : "Đang gửi link...")}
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
