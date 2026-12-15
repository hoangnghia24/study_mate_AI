"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { NoteForm } from "@/components/NoteForm";
import { api, errorText, Note } from "@/lib/api";

export default function EditNotePage() {
  const { id } = useParams<{ id: string }>();
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Note>(`/notes/${id}`).then((res) => setNote(res.data)).catch((e) => setError(errorText(e)));
  }, [id]);

  return (
    <div className="max-w-3xl">
      <Link href={`/notes/${id}`} className="text-sm text-muted hover:text-ink">← Quay lại ghi chú</Link>
      <h1 className="mb-6 mt-2 text-3xl font-bold">Chỉnh sửa ghi chú</h1>
      {error && <p className="text-danger">{error}</p>}
      {note && !note.isOwner && <p className="card p-6 text-danger">Chỉ chủ ghi chú mới được chỉnh sửa.</p>}
      {note?.isOwner && <NoteForm note={note} />}
    </div>
  );
}
