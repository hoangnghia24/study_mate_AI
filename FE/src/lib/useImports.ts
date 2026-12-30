"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useJobs } from "@/components/JobsProvider";
import { api, ApiError, errorText, PdfImportJob } from "./api";

/** Một tài liệu người dùng vừa thêm: file hoặc link. */
export type ImportInput = { file: File } | { url: string };
/** Tài liệu chưa vào được hàng đợi của máy chủ: đang gửi, hoặc gửi bị lỗi (thử lại được). */
export type Upload = { key: number; name: string; input: ImportInput; error: string | null };

export type Imports = ReturnType<typeof useImports>;

/**
 * Các tài liệu đang được AI đọc cho một ghi chú (`noteId` null = ghi chú mới chưa lưu).
 * Tiến độ lấy từ danh sách việc nền chung, nên rời trang rồi quay lại vẫn nhận được kết quả.
 * Đọc xong tài liệu nào thì gọi `insert`; trả về false (trình soạn thảo chưa sẵn sàng) thì giữ lại, chờ `ready`.
 */
export function useImports(noteId: string | null, ready: boolean, insert: (job: PdfImportJob) => boolean) {
  const { jobs, refresh, remove, watch } = useJobs();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [inserted, setInserted] = useState<{ id: string; name: string }[]>([]);
  const nextKey = useRef(0);
  const handled = useRef(new Set<string>());
  const insertRef = useRef(insert);
  useEffect(() => {
    insertRef.current = insert;
  }, [insert]);

  // Danh sách từ máy chủ mới nhất đứng trước; ở đây xếp theo thứ tự thêm vào.
  const mine = jobs.filter((job) => job.kind === "import" && job.mode === "extract" && job.targetNoteId === noteId).reverse();
  const ids = mine.map((job) => job.id).join(" ");
  const doneIds = mine.filter((job) => job.status === "done").map((job) => job.id).join(" ");

  // Trang này tự báo kết quả nên không cần thông báo chung.
  useEffect(() => {
    const stops = ids.split(" ").filter(Boolean).map(watch);
    return () => stops.forEach((stop) => stop());
  }, [ids, watch]);

  useEffect(() => {
    if (!ready) return;
    void (async () => {
      for (const id of doneIds.split(" ").filter((id) => id && !handled.current.has(id))) {
        handled.current.add(id);
        try {
          const job = (await api<PdfImportJob>(`/notes/import-pdf/${id}`)).data;
          if (!insertRef.current(job)) {
            handled.current.delete(id);
            continue;
          }
          setInserted((list) => [...list, { id, name: job.fileName }]);
          await remove(id); // đã nằm trong ghi chú, không chèn lại lần nữa
        } catch (e) {
          // Mất mạng tạm thời thì lần hỏi sau thử lại.
          if (!(e instanceof ApiError && e.code === "JOB_NOT_FOUND")) handled.current.delete(id);
          void refresh();
        }
      }
    })();
  }, [doneIds, ready, refresh, remove]);

  const send = useCallback(
    async ({ key, input }: Upload) => {
      let path = "/notes/import-url";
      let body: unknown;
      if ("file" in input) {
        const form = new FormData();
        form.append("mode", "extract");
        if (noteId) form.append("targetNoteId", noteId);
        form.append("file", input.file);
        path = "/notes/import-pdf";
        body = form;
      } else {
        body = { url: input.url, mode: "extract", ...(noteId && { targetNoteId: noteId }) };
      }
      try {
        await api<PdfImportJob>(path, { method: "POST", body });
        await refresh();
        setUploads((list) => list.filter((u) => u.key !== key));
      } catch (e) {
        const error = e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e);
        setUploads((list) => list.map((u) => (u.key === key ? { ...u, error } : u)));
      }
    },
    [noteId, refresh],
  );

  /** Gửi lần lượt để AI đọc đúng thứ tự người dùng thêm. */
  async function add(inputs: ImportInput[]) {
    const added = inputs.map((input) => ({ key: nextKey.current++, name: "file" in input ? input.file.name : input.url, input, error: null }));
    setUploads((list) => [...list, ...added]);
    for (const upload of added) await send(upload);
  }

  function retry(upload: Upload) {
    setUploads((list) => list.map((u) => (u.key === upload.key ? { ...u, error: null } : u)));
    void send(upload);
  }

  return {
    jobs: mine,
    uploads,
    inserted,
    /** Số tài liệu chưa đọc xong. */
    pending: uploads.filter((u) => !u.error).length + mine.filter((job) => job.status !== "failed").length,
    add,
    retry,
    dropUpload: (key: number) => setUploads((list) => list.filter((u) => u.key !== key)),
    dropJob: remove,
    /** Bỏ mọi tài liệu còn lại, khi người dùng lưu hoặc hủy ghi chú. */
    clear: () => Promise.all(mine.map((job) => remove(job.id))),
  };
}
