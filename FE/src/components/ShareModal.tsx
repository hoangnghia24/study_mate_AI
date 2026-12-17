"use client";

import { FormEvent, useState } from "react";
import { api, ApiError, errorText, Note } from "@/lib/api";
import { useToast } from "./ToastProvider";

/** Chia sẻ ghi chú (chỉ xem) cho tài khoản khác bằng email, hoặc bỏ chia sẻ. */
export function ShareModal({ note, onChange, onClose }: { note: Note; onChange: (note: Note) => void; onClose: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function share(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<Note>(`/notes/${note.id}/share`, { method: "POST", body: { email: email.trim() } });
      onChange(res.data);
      setEmail("");
      toast("Đã chia sẻ ghi chú.");
    } catch (e) {
      setError(e instanceof ApiError && e.details?.email ? e.details.email : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function unshare(userId: string) {
    try {
      await api(`/notes/${note.id}/share/${userId}`, { method: "DELETE" });
      onChange({ ...note, sharedWith: note.sharedWith.filter((u) => u.id !== userId) });
      toast("Đã bỏ chia sẻ.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold">Chia sẻ ghi chú</h2>
            <p className="text-xs text-muted">Người được chia sẻ xem được và tự luyện quiz, nhưng không sửa hoặc xóa được.</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Đóng">✕</button>
        </div>
        <form onSubmit={share} className="mb-4 flex gap-2">
          <input
            className="input"
            type="email"
            placeholder="Email người nhận"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <button className="btn-primary shrink-0" disabled={busy}>{busy ? "..." : "Chia sẻ"}</button>
        </form>
        {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Đang chia sẻ với</p>
        {note.sharedWith.length === 0 && <p className="text-sm text-muted">Chưa chia sẻ cho ai.</p>}
        <ul className="space-y-2">
          {note.sharedWith.map((u) => (
            <li key={u.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
              <span>
                <span className="block font-medium">{u.name}</span>
                <span className="block text-xs text-muted">{u.email}</span>
              </span>
              <button onClick={() => unshare(u.id)} className="text-xs font-semibold text-danger">Bỏ chia sẻ</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
