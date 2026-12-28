"use client";

import { FormEvent, useState } from "react";
import { api, errorText, Subject } from "@/lib/api";
import { Backdrop } from "./Backdrop";
import { useSubjects } from "./SubjectsProvider";
import { useToast } from "./ToastProvider";

const COLORS = ["#3B82F6", "#7045B5", "#2E5E52", "#3A7D50", "#8E4E1C", "#A3323A"];

export function SubjectModal({ onClose }: { onClose: () => void }) {
  const { subjects, error: loadError, reload } = useSubjects();
  const toast = useToast();
  const [editing, setEditing] = useState<Subject | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function startEdit(subject: Subject | null) {
    setEditing(subject);
    setName(subject?.name ?? "");
    setColor(subject?.color ?? COLORS[0]);
    setError("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Tên môn học không được để trống.");
    setBusy(true);
    setError("");
    try {
      await api(editing ? `/subjects/${editing.id}` : "/subjects", {
        method: editing ? "PUT" : "POST",
        body: { name: name.trim(), color },
      });
      await reload();
      toast(editing ? "Đã lưu môn học." : "Đã thêm môn học.");
      startEdit(null);
    } catch (e) {
      const details = (e as { details?: Record<string, string> }).details;
      setError(details?.name ?? errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(subject: Subject) {
    if (!confirm(`Xóa môn "${subject.name}"?`)) return;
    setError("");
    try {
      await api(`/subjects/${subject.id}`, { method: "DELETE" });
      await reload();
      if (editing?.id === subject.id) startEdit(null); // đang sửa chính môn vừa xóa
      toast(`Đã xóa môn "${subject.name}".`);
    } catch (e) {
      setError(errorText(e));
      toast(errorText(e), "error");
    }
  }

  return (
    <Backdrop onClose={onClose}>
      <div className="card w-full max-w-md p-6 shadow-xl" role="dialog" aria-modal="true" aria-label="Quản lý môn học">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Quản lý môn học</h2>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Đóng">✕</button>
        </div>

        <ul className="mb-4 max-h-60 space-y-2 overflow-y-auto">
          {loadError && (
            <li className="text-sm text-danger">
              Không tải được môn học: {loadError} <button type="button" onClick={reload} className="underline">Thử lại</button>
            </li>
          )}
          {!loadError && subjects.length === 0 && <li className="text-sm text-muted">Chưa có môn học nào.</li>}
          {subjects.map((s) => (
            <li key={s.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="flex-1 text-sm wrap-anywhere">{s.name}</span>
              <button onClick={() => startEdit(s)} className="text-xs font-medium text-primary">Sửa</button>
              <button onClick={() => remove(s)} className="text-xs font-medium text-danger">Xóa</button>
            </li>
          ))}
        </ul>

        <form onSubmit={save} className="space-y-3 border-t border-line pt-4">
          <p className="text-sm font-semibold wrap-anywhere">{editing ? `Sửa "${editing.name}"` : "Thêm môn học"}</p>
          <input className="input" value={name} maxLength={50} placeholder="Tên môn học" aria-label="Tên môn học" onChange={(e) => setName(e.target.value)} />
          <div className="flex gap-2">
            {COLORS.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                className={`h-6 w-6 rounded-full ${color === c ? "ring-2 ring-ink ring-offset-2" : ""}`}
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            ))}
          </div>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            {editing && <button type="button" className="btn-outline" onClick={() => startEdit(null)}>Hủy</button>}
            <button className="btn-primary" disabled={busy}>{editing ? "Lưu" : "+ Thêm"}</button>
          </div>
        </form>
      </div>
    </Backdrop>
  );
}
