"use client";

import { useCallback, useEffect, useState } from "react";
import { SubjectBadge } from "@/components/SubjectBadge";
import { useToast } from "@/components/ToastProvider";
import { api, errorText, formatDate, ListMeta, Note } from "@/lib/api";

const LIMIT = 20;

/** Thùng rác: khôi phục hoặc xóa hẳn ghi chú. */
export default function TrashPage() {
  const toast = useToast();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [meta, setMeta] = useState<ListMeta | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const load = useCallback(async (n: number) => {
    try {
      const res = await api<Note[]>(`/notes?scope=trash&limit=${LIMIT}&page=${n}`);
      // Vừa xóa hết ghi chú của trang cuối thì lùi về trang trước.
      if (!res.data.length && n > 1) return setPage(n - 1);
      setNotes(res.data);
      setMeta(res.meta!);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(page);
  }, [load, page]);

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      toast(done);
    } catch (e) {
      toast(errorText(e), "error");
    }
    await load(page);
  }

  const restore = (note: Note) => run(() => api(`/notes/trash/${note.id}/restore`, { method: "POST" }), `Đã khôi phục “${note.title}”.`);
  const purge = (note: Note) => {
    if (!confirm(`Xóa hẳn “${note.title}”? Quiz, thẻ ghi nhớ và lịch sử hỏi đáp cũng mất, không khôi phục được.`)) return;
    void run(() => api(`/notes/trash/${note.id}`, { method: "DELETE" }), "Đã xóa hẳn ghi chú.");
  };
  const empty = () => {
    if (!confirm(`Xóa hẳn cả ${meta?.total} ghi chú trong thùng rác? Không khôi phục được.`)) return;
    void run(() => api("/notes/trash", { method: "DELETE" }), "Đã dọn sạch thùng rác.");
  };

  const pages = meta ? Math.max(1, Math.ceil(meta.total / LIMIT)) : 1;
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Thùng rác</h1>
          <p className="mt-1 text-sm text-muted">Ghi chú ở đây {meta?.trashDays ?? 30} ngày rồi bị xóa hẳn. Khôi phục thì quiz, thẻ và hỏi đáp cũng trở lại.</p>
        </div>
        {notes && notes.length > 0 && <button onClick={empty} className="btn-outline text-danger">Dọn sạch thùng rác</button>}
      </div>
      {error && <p className="card mb-4 bg-red-50 p-4 text-sm text-danger">{error}</p>}
      {!notes && !error && <p className="text-sm text-muted">Đang tải...</p>}
      {notes?.length === 0 && <p className="card p-8 text-center text-sm text-muted">Thùng rác trống.</p>}
      <ul className="space-y-3">
        {notes?.map((note) => (
          <li key={note.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <SubjectBadge subject={note.subject ?? undefined} />
              <p className="mt-1 font-semibold wrap-anywhere">{note.title}</p>
              <p className="text-xs text-muted">Xóa ngày {formatDate(note.deletedAt!)}</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => restore(note)} className="btn-outline">↩ Khôi phục</button>
              <button onClick={() => purge(note)} className="btn-outline text-danger">Xóa hẳn</button>
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="mt-6 flex items-center justify-between">
          <span className="text-xs text-muted">Trang {page} / {pages}</span>
          <div className="flex gap-2">
            <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
            <button className="btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</button>
          </div>
        </div>
      )}
    </div>
  );
}
