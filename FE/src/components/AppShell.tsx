"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./AuthProvider";
import { SubjectModal } from "./SubjectModal";
import { SubjectsProvider, useSubjects } from "./SubjectsProvider";
import { ToastProvider } from "./ToastProvider";

const navClass = (active: boolean) =>
  `rounded-lg px-3 py-2 text-sm font-semibold ${active ? "bg-primary-soft text-primary" : "text-ink hover:bg-canvas"}`;

/** Trang không cần đăng nhập. */
const PUBLIC_PATHS = ["/login", "/register"];

function Logo({ href }: { href: string }) {
  return (
    <Link href={href} className="mb-6 flex items-center gap-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">📖</span>
      <span>
        <span className="block font-bold leading-tight">StudyMate</span>
        <span className="block text-[10px] uppercase tracking-wide text-muted">AI Study Space</span>
      </span>
    </Link>
  );
}

const asideClass =
  "flex w-full shrink-0 flex-col border-b border-line bg-white p-4 md:min-h-screen md:w-60 md:border-b-0 md:border-r";

/** Menu chính. "Ghi chú" và "Được chia sẻ" cùng đường dẫn /notes, phân biệt bằng ?scope=shared. */
function MainNav({ pathname }: { pathname: string }) {
  const shared = useSearchParams().get("scope") === "shared";
  const inNotes = pathname.startsWith("/notes") || pathname.startsWith("/quizzes");
  return (
    <nav className="mb-6 flex flex-wrap gap-1 md:flex-col">
      <Link href="/" className={navClass(pathname === "/")}>📊 Tổng quan</Link>
      <Link href="/notes" className={navClass(inNotes && !shared)}>📝 Ghi chú</Link>
      <Link href="/notes?scope=shared" className={navClass(pathname === "/notes" && shared)}>🤝 Được chia sẻ</Link>
      <Link href="/review" className={navClass(pathname === "/review")}>🎯 Ôn câu sai</Link>
    </nav>
  );
}

/** Thanh bên chung; tài khoản quản trị có thêm mục Quản trị. */
function Sidebar() {
  const { subjects } = useSubjects();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <aside className={asideClass}>
      <Logo href="/notes" />

      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Không gian học tập</p>
      <Suspense fallback={<nav className="mb-6" />}>
        <MainNav pathname={pathname} />
      </Suspense>

      {user?.role === "admin" && (
        <>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Quản trị</p>
          <nav className="mb-6 flex flex-wrap gap-1 md:flex-col">
            <Link href="/admin" className={navClass(pathname === "/admin")}>📈 Thống kê hệ thống</Link>
            <Link href="/admin/users" className={navClass(pathname.startsWith("/admin/users"))}>👥 Tài khoản</Link>
          </nav>
        </>
      )}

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
      <p className="mt-3 hidden text-[10px] text-muted md:block">StudyMate AI · v1.2</p>

      {open && <SubjectModal onClose={() => setOpen(false)} />}
    </aside>
  );
}

function Header() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  return (
    <header className="flex items-center justify-end gap-3 border-b border-line bg-white px-6 py-3">
      <span className={`badge ${user.role === "admin" ? "bg-violet-soft text-violet" : "bg-primary-soft text-primary"}`}>
        {user.role === "admin" ? "Quản trị viên" : "Người học"}
      </span>
      <span className="text-sm font-medium">{user.name}</span>
      <button
        className="btn-outline px-3 py-1.5"
        onClick={() => {
          logout();
          router.replace("/login");
        }}
      >
        Đăng xuất
      </button>
    </header>
  );
}

/** Chuyển hướng theo trạng thái đăng nhập và quyền: khách → /login, người học không vào /admin (admin dùng được mọi trang). */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isAdminPath = pathname.startsWith("/admin");

  const target =
    user === undefined ? null
    : user === null ? (isPublic ? null : "/login")
    : isPublic ? (user.role === "admin" ? "/admin" : "/")
    : user.role === "user" && isAdminPath ? "/"
    : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (user === undefined || target) {
    return <p className="p-10 text-center text-sm text-muted">Đang tải...</p>;
  }
  if (isPublic) return <main className="flex min-h-screen items-center justify-center p-4">{children}</main>;

  const layout = (sidebar: React.ReactNode) => (
    <div className="flex min-h-screen flex-col md:flex-row">
      {sidebar}
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-5xl p-6">{children}</main>
      </div>
    </div>
  );
  return <SubjectsProvider>{layout(<Sidebar />)}</SubjectsProvider>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthGate>{children}</AuthGate>
      </AuthProvider>
    </ToastProvider>
  );
}
