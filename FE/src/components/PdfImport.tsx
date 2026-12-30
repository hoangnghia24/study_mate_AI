"use client";

import { FormEvent, useRef, useState } from "react";
import type { Imports } from "@/lib/useImports";

/** Dung lượng tối đa, khớp PDF_MAX_MB ở backend. */
const MAX_MB = 50;
/** Số tài liệu mỗi lần thêm; backend nhận tối đa 20 việc AI đang chờ của mỗi người. */
const MAX_ITEMS = 10;

type Mode = "file" | "link";
const TABS: { mode: Mode; label: string }[] = [
  { mode: "file", label: "📁 Tải file" },
  { mode: "link", label: "🔗 Dán link YouTube / trang web" },
];

/**
 * Chèn tài liệu vào ghi chú đang soạn: file (PDF, Word, PowerPoint, Excel) hoặc link (video YouTube, trang web).
 * Thêm được nhiều tài liệu một lượt và nhiều lần. AI đọc xong tài liệu nào thì ý chính được chèn vào cuối nội dung,
 * người học sửa rồi tự bấm “Lưu ghi chú”.
 */
export function PdfImport({ imports }: { imports: Imports }) {
  const [mode, setMode] = useState<Mode>("file");
  const [links, setLinks] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  function addFiles(files: File[]) {
    setError("");
    if (!files.length) return;
    if (files.length > MAX_ITEMS) return setError(`Mỗi lần thêm tối đa ${MAX_ITEMS} file.`);
    const tooBig = files.filter((file) => file.size > MAX_MB * 1024 * 1024);
    if (tooBig.length) setError(`File tối đa ${MAX_MB} MB, chưa thêm: ${tooBig.map((file) => file.name).join(", ")}.`);
    void imports.add(files.filter((file) => !tooBig.includes(file)).map((file) => ({ file })));
  }

  function addLinks(event: FormEvent) {
    event.preventDefault();
    const urls = [...new Set(links.split(/\s+/).filter(Boolean))];
    if (!urls.length) return setError("Hãy dán link video YouTube hoặc trang web.");
    if (urls.length > MAX_ITEMS) return setError(`Mỗi lần thêm tối đa ${MAX_ITEMS} link.`);
    setError("");
    setLinks("");
    void imports.add(urls.map((url) => ({ url })));
  }

  const { jobs, uploads, inserted } = imports;
  const waiting = jobs.filter((job) => job.status !== "failed").length + uploads.length;

  return (
    <section aria-label="Chèn nội dung từ tài liệu" className="card mb-6 space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold">📄 Chèn nội dung từ tài liệu</h2>
        <p className="text-sm text-muted">
          AI đọc từng tài liệu rồi chèn ý chính vào cuối nội dung bên dưới. Bạn thêm được nhiều file và link, sửa lại nội dung, rồi bấm “Lưu ghi chú” để chốt.
        </p>
      </div>
      <div role="tablist" aria-label="Nguồn tài liệu" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.mode}
            type="button"
            role="tab"
            aria-selected={mode === tab.mode}
            onClick={() => {
              setMode(tab.mode);
              setError("");
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === tab.mode ? "bg-primary-soft text-primary" : "text-muted hover:bg-canvas"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {mode === "file" ? (
        <div>
          <input
            ref={fileInput}
            id="import-file"
            type="file"
            multiple
            accept=".pdf,.docx,.pptx,.xlsx"
            className="sr-only"
            tabIndex={-1}
            aria-label="File tài liệu"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = ""; // chọn lại đúng file cũ vẫn được
              addFiles(files);
            }}
          />
          <button type="button" className="btn-primary" onClick={() => fileInput.current?.click()}>+ Chọn file</button>
          <p className="mt-2 text-xs text-muted">
            Chọn được nhiều file cùng lúc: PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), mỗi file tối đa {MAX_MB} MB. PDF ảnh scan đọc được nhưng chậm hơn. Tài liệu quá dài (trên khoảng 200 trang) thì AI đọc các đoạn rải đều.
          </p>
        </div>
      ) : (
        <form onSubmit={addLinks}>
          <label htmlFor="import-url" className="mb-1 block text-sm font-semibold">Link video hoặc trang web (mỗi link một dòng)</label>
          <textarea
            id="import-url"
            rows={3}
            className="input"
            value={links}
            onChange={(e) => setLinks(e.target.value)}
            placeholder={"https://www.youtube.com/watch?v=...\nhttps://vi.wikipedia.org/wiki/..."}
          />
          <p className="mb-3 mt-1 text-xs text-muted">
            Video YouTube cần có phụ đề (nút CC), kể cả phụ đề tự động. Trang web cần xem được mà không phải đăng nhập.
          </p>
          <button className="btn-primary">+ Thêm link</button>
        </form>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      {(jobs.length > 0 || uploads.length > 0 || inserted.length > 0) && (
        <ul aria-label="Tài liệu đã thêm" className="space-y-2">
          {inserted.map((item) => (
            <li key={item.id} className="rounded-lg border border-line px-3 py-2 text-sm">
              <span className="font-semibold wrap-anywhere">{item.name}</span>
              <span className="block text-xs text-success">✓ Đã chèn vào nội dung bên dưới</span>
            </li>
          ))}
          {jobs.map((job) => (
            <li key={job.id} className="rounded-lg border border-line px-3 py-2 text-sm">
              <Row name={job.title} onDrop={() => void imports.dropJob(job.id)} />
              {job.status === "running" && job.ahead === 0 && (
                <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-primary-soft">
                  <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(3, job.progress)}%` }} />
                </div>
              )}
              <p className={`text-xs ${job.status === "failed" ? "text-danger" : "text-muted"}`}>
                {job.message}{job.status === "running" && job.ahead === 0 && ` (${job.progress}%)`}
              </p>
            </li>
          ))}
          {uploads.map((upload) => (
            <li key={upload.key} className="rounded-lg border border-line px-3 py-2 text-sm">
              <Row name={upload.name} onDrop={upload.error ? () => imports.dropUpload(upload.key) : undefined} />
              {upload.error ? (
                <p className="text-xs text-danger">
                  {upload.error}{" "}
                  <button type="button" onClick={() => imports.retry(upload)} className="font-semibold underline">Thử lại</button>
                </p>
              ) : (
                <p className="text-xs text-muted">Đang gửi...</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {waiting > 0 && (
        <p className="text-xs text-muted">AI làm lần lượt từng việc, tài liệu dài có thể mất 5–15 phút. Bạn cứ sang trang khác, khi xong sẽ có thông báo.</p>
      )}
    </section>
  );
}

function Row({ name, onDrop }: { name: string; onDrop?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="font-semibold wrap-anywhere">{name}</span>
      {onDrop && <button type="button" onClick={onDrop} className="shrink-0 text-xs text-muted hover:text-danger" aria-label={`Bỏ tài liệu “${name}”`}>✕ Bỏ</button>}
    </div>
  );
}
