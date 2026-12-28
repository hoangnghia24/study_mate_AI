"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { SubjectBadge } from "@/components/SubjectBadge";
import { useJobs } from "@/components/JobsProvider";
import { useSubjects } from "@/components/SubjectsProvider";
import { api, errorText, formatDate, ListMeta, Note } from "@/lib/api";
import { htmlText } from "@/lib/noteHtml";

const LIMIT = 6;

function NotesList() {
  const router = useRouter();
  const params = useSearchParams();
  const shared = params.get("scope") === "shared";
  const subjectId = shared ? "" : (params.get("subjectId") ?? "");
  const { subjects, findSubject } = useSubjects();
  // Có ghi chú vừa được tạo xong từ tài liệu thì tải lại danh sách.
  const { doneCount } = useJobs();

  // Từ khóa và số trang nằm trên URL: tải lại trang, mở ghi chú rồi quay lại hay gửi link đều giữ nguyên.
  // Đổi môn, tab hay từ khóa thì URL mới không có số trang nên tự về trang 1.
  const q = params.get("q") ?? "";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const [search, setSearch] = useState(q);
  const urlWith = useCallback((name: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(name, value);
    else next.delete(name);
    return next.size ? `/notes?${next}` : "/notes";
  }, [params]);
  const setPage = useCallback((n: number) => router.push(urlWith("page", n > 1 ? String(n) : ""), { scroll: false }), [router, urlWith]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [meta, setMeta] = useState<ListMeta>({ page: 1, limit: LIMIT, total: 0 });
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");

  // Debounce 300 ms cho ô tìm kiếm.
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => router.replace(urlWith("q", search.trim()), { scroll: false }), 300);
    return () => clearTimeout(timer);
  }, [search, q, router, urlWith]);

  useEffect(() => {
    const query = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
    if (subjectId) query.set("subjectId", subjectId);
    if (q) query.set("q", q);
    if (shared) query.set("scope", "shared");
    let cancelled = false;
    api<Note[]>(`/notes?${query}`)
      .then((res) => {
        if (cancelled) return;
        // Link cũ trỏ tới trang không còn (ghi chú đã bớt đi) thì về trang cuối.
        if (!res.data.length && res.meta!.total) return setPage(Math.ceil(res.meta!.total / LIMIT));
        setNotes(res.data);
        setMeta(res.meta!);
        setError("");
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoadedKey(String(query)));
    return () => {
      cancelled = true;
    };
  }, [subjectId, q, page, shared, doneCount, setPage]);

  const currentKey = new URLSearchParams({
    page: String(page),
    limit: String(LIMIT),
    ...(subjectId && { subjectId }),
    ...(q && { q }),
    ...(shared && { scope: "shared" }),
  }).toString();
  const loading = loadedKey !== currentKey;
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.limit));

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{shared ? "Được chia sẻ với bạn" : "Ghi chú của bạn"}</h1>
          <p className="mt-1 text-sm text-muted">
            {shared
              ? "Ghi chú người khác chia sẻ: bạn xem và luyện quiz được, chỉ chủ ghi chú mới sửa được."
              : "Lưu kiến thức, tóm tắt bằng AI và ôn tập theo cách của bạn."}
          </p>
        </div>
        <Link href="/notes/new" className="btn-primary">+ Tạo ghi chú</Link>
      </div>

      <div className="mb-6 flex items-center justify-between rounded-xl bg-primary-soft p-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Học thông minh hơn</p>
          <p className="mt-1 text-xl font-bold">Biến ghi chú thành kiến thức.</p>
          <p className="mt-1 text-sm text-muted">Tóm tắt ý chính, chia sẻ cho bạn bè và luyện quiz với số câu tùy chọn.</p>
        </div>
        <span className="hidden text-4xl sm:block">📘✨</span>
      </div>

      <div className="mb-4 flex gap-1 border-b border-line">
        {[
          { label: "Của tôi", href: "/notes", active: !shared },
          { label: "Được chia sẻ", href: "/notes?scope=shared", active: shared },
        ].map((tab) => (
          <button
            key={tab.href}
            onClick={() => router.push(tab.href)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab.active ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <input
          className="input min-w-0 flex-1 basis-full sm:basis-auto sm:max-w-sm"
          placeholder="🔍 Tìm tiêu đề hoặc nội dung ghi chú..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!shared && <select
          className="input w-full sm:w-48"
          value={subjectId}
          onChange={(e) => router.push(e.target.value ? `/notes?subjectId=${e.target.value}` : "/notes")}
        >
          <option value="">Tất cả môn học</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>}
      </div>

      <p className="mb-3 text-sm font-semibold">{meta.total} ghi chú</p>

      {error && <p className="card mb-4 border-danger/30 bg-red-50 p-4 text-sm text-danger">{error}</p>}
      {loading && <p className="text-sm text-muted">Đang tải ghi chú...</p>}
      {!loading && !error && notes.length === 0 && (
        <div className="card p-10 text-center">
          <p className="font-semibold">
            {q || subjectId ? "Không tìm thấy ghi chú phù hợp" : shared ? "Chưa ai chia sẻ ghi chú cho bạn" : "Chưa có ghi chú nào"}
          </p>
          <p className="mt-1 text-sm text-muted">
            {q
              ? "Hãy thử từ khóa khác hoặc xóa ô tìm kiếm."
              : subjectId
                ? "Môn này chưa có ghi chú. Hãy tạo ghi chú mới hoặc chọn môn khác."
                : shared
                  ? "Khi bạn bè chia sẻ ghi chú qua email của bạn, ghi chú sẽ hiện ở đây."
                  : "Hãy tạo ghi chú đầu tiên để bắt đầu học cùng AI."}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {notes.map((note) => (
          <Link key={note.id} href={`/notes/${note.id}`} className="card flex flex-col p-4 transition hover:shadow-md">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <SubjectBadge subject={findSubject(note.subjectId) ?? note.subject ?? undefined} />
              {note.sharedWith.length > 0 && <span className="badge bg-canvas text-muted">🤝 {note.sharedWith.length}</span>}
            </div>
            <h3 className="mb-2 font-semibold wrap-anywhere">{note.title}</h3>
            <p className="mb-4 line-clamp-2 flex-1 text-sm text-muted wrap-anywhere">{htmlText(note.content)}</p>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>🕒 {formatDate(note.updatedAt)}{!note.isOwner && ` · của ${note.owner.name}`}</span>
              {note.aiSummary && <span className="text-violet" title="Đã có tóm tắt AI">✨</span>}
            </div>
          </Link>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-between">
          <span className="text-xs text-muted">Trang {meta.page} / {totalPages}</span>
          <div className="flex gap-2">
            <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
              <button key={n} className={n === page ? "btn-primary" : "btn-outline"} onClick={() => setPage(n)}>{n}</button>
            ))}
            <button className="btn-outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Sau</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function NotesPage() {
  return (
    <Suspense>
      <NotesList />
    </Suspense>
  );
}
