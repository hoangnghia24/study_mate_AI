"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { SubjectModal } from "./SubjectModal";
import { SubjectsProvider, useSubjects } from "./SubjectsProvider";
import { ToastProvider } from "./ToastProvider";

const navClass = (active: boolean) =>
  `rounded-lg px-3 py-2 text-sm font-semibold ${active ? "bg-primary-soft text-primary" : "text-ink hover:bg-canvas"}`;

function Sidebar() {
  const { subjects } = useSubjects();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-line bg-white p-4 md:min-h-screen md:w-60 md:border-b-0 md:border-r">
      <Link href="/notes" className="mb-6 flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">📖</span>
        <span>
          <span className="block font-bold leading-tight">StudyMate</span>
          <span className="block text-[10px] uppercase tracking-wide text-muted">AI Study Space</span>
        </span>
      </Link>

      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Không gian học tập</p>
      <nav className="mb-6 flex gap-1 md:flex-col">
        <Link href="/" className={navClass(pathname === "/")}>📊 Tổng quan</Link>
        <Link href="/notes" className={navClass(pathname.startsWith("/notes") || pathname.startsWith("/quizzes"))}>
          📝 Ghi chú
        </Link>
      </nav>

      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Môn học</p>
        <button onClick={() => setOpen(true)} className="text-muted hover:text-primary" aria-label="Thêm môn học">+</button>
      </div>
      <ul className="mb-4 space-y-1">
        {subjects.map((s) => (
          <li key={s.id}>
            <Link href={`/notes?subjectId=${s.id}`} className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-canvas">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.name}
            </Link>
          </li>
        ))}
      </ul>
      <button onClick={() => setOpen(true)} className="btn-outline mb-6 w-full">🗂 Quản lý môn học</button>

      <div className="mt-auto hidden rounded-xl bg-violet-soft p-3 text-xs md:block">
        <p className="mb-1 font-semibold text-violet">✨ AI hỗ trợ học tập</p>
        <p className="text-muted">Kiểm tra lại nội dung AI trước khi sử dụng.</p>
      </div>
      <p className="mt-3 hidden text-[10px] text-muted md:block">StudyMate AI · v1.0</p>

      {open && <SubjectModal onClose={() => setOpen(false)} />}
    </aside>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <SubjectsProvider>
        <div className="flex min-h-screen flex-col md:flex-row">
          <Sidebar />
          <div className="flex-1">
            <header className="flex items-center justify-end border-b border-line bg-white px-6 py-3">
              <span className="badge bg-canvas text-muted">Không gian chung</span>
            </header>
            <main className="mx-auto max-w-5xl p-6">{children}</main>
          </div>
        </div>
      </SubjectsProvider>
    </ToastProvider>
  );
}
