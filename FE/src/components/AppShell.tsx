"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./AuthProvider";
import { JobsMenu, JobsProvider } from "./JobsProvider";
import { PageTitle } from "./PageTitle";
import { SubjectModal } from "./SubjectModal";
import { SubjectsProvider, useSubjects } from "./SubjectsProvider";
import { ToastProvider } from "./ToastProvider";

const navClass = (active: boolean) =>
  `rounded-lg px-3 py-2 text-sm font-semibold ${active ? "bg-primary-soft text-primary" : "text-ink hover:bg-canvas"}`;

/** Trang không cần đăng nhập. */
const PUBLIC_PATHS = ["/login", "/register", "/forgot-password"];
/** Link đặt lại mật khẩu mở được cả khi trình duyệt đang đăng nhập (có thể là tài khoản khác). */
const RESET_PATH = "/reset-password";

function Logo({ href }: { href: string }) {
  return (
    <Link href={href} className="flex items-center gap-2">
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
      <Link href="/ask" className={navClass(pathname === "/ask")}>💬 Hỏi AI theo môn</Link>
      <Link href="/roadmaps" className={navClass(pathname.startsWith("/roadmaps"))}>🗺 Lộ trình ôn</Link>
      <Link href="/review" className={navClass(pathname === "/review")}>🎯 Ôn câu sai</Link>
      <Link href="/review/weak" className={navClass(pathname === "/review/weak")}>📉 Phần yếu</Link>
      <Link href="/review/flashcards" className={navClass(pathname === "/review/flashcards")}>🃏 Ôn thẻ</Link>
      <Link href="/exams" className={navClass(pathname.startsWith("/exams"))}>⏱ Thi thử</Link>
      <Link href="/trash" className={navClass(pathname === "/trash")}>🗑 Thùng rác</Link>
    </nav>
  );
}

/** Thanh bên chung; tài khoản quản trị có thêm mục Quản trị. */
function Sidebar() {
  const { subjects, error, reload } = useSubjects();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  // Trên điện thoại menu được thu gọn, bấm ☰ để mở; chọn một mục thì tự đóng.
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();

  return (
    <aside className={asideClass}>
      <div className="flex items-center justify-between md:mb-6">
        <Logo href="/notes" />
        <button
          className="btn-outline px-3 py-1.5 md:hidden"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-expanded={menuOpen}
          aria-controls="main-menu"
        >
          {menuOpen ? "✕ Đóng" : "☰ Menu"}
        </button>
      </div>
      <div
        id="main-menu"
        className={`${menuOpen ? "flex" : "hidden"} mt-4 flex-1 flex-col md:mt-0 md:flex`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setMenuOpen(false);
        }}
      >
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
      {error && (
        <p className="mb-2 px-3 text-xs text-danger">
          Không tải được môn học. <button onClick={reload} className="font-semibold underline">Thử lại</button>
        </p>
      )}
      <ul className="mb-4 space-y-1">
        {subjects.map((s) => (
          <li key={s.id}>
            <Link href={`/notes?subjectId=${s.id}`} className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-canvas">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="wrap-anywhere">{s.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      <button onClick={() => setOpen(true)} className="btn-outline mb-6 w-full">🗂 Quản lý môn học</button>

      <div className="mt-auto hidden rounded-xl bg-violet-soft p-3 text-xs md:block">
        <p className="mb-1 font-semibold text-violet">✨ AI hỗ trợ học tập</p>
        <p className="text-muted">Kiểm tra lại nội dung AI trước khi sử dụng.</p>
      </div>
      <p className="mt-3 hidden text-[10px] text-muted md:block">StudyMate AI · v1.4</p>
      </div>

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
      <JobsMenu />
      <span className={`badge ${user.role === "admin" ? "bg-violet-soft text-violet" : "bg-primary-soft text-primary"}`}>
        {user.role === "admin" ? "Quản trị viên" : "Người học"}
      </span>
      <Link href="/account" className="text-sm font-medium wrap-anywhere hover:text-primary hover:underline" title="Hồ sơ, mật khẩu và bảo mật">{user.name}</Link>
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

/** Mật khẩu đặt trước khi có yêu cầu mới (hoặc của tài khoản mẫu) thì nhắc đổi ở mọi trang. */
function WeakPasswordNotice() {
  const { user } = useAuth();
  if (!user?.weakPassword) return null;
  return (
    <p className="border-b border-line bg-red-50 px-6 py-2 text-sm text-danger">
      Mật khẩu của bạn dễ bị đoán. <Link href="/account" className="font-semibold underline">Đổi mật khẩu</Link>
    </p>
  );
}

/** Trang đang mở dở trước khi phải đăng nhập (?next=), chỉ nhận đường dẫn trong chính trang web này. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !URL.canParse(next, window.location.origin)) return null;
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : null;
}

/** Chuyển hướng theo trạng thái đăng nhập và quyền: khách → /login, người học không vào /admin (admin dùng được mọi trang). */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, sessionError, retrySession, signedOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const isReset = pathname === RESET_PATH;
  const isPublic = isReset || PUBLIC_PATHS.includes(pathname);
  const isAdminPath = pathname.startsWith("/admin");

  const target =
    user === undefined ? null
    : user === null ? (isPublic ? null : "/login")
    : isReset ? null
    : isPublic ? (user.role === "admin" ? "/admin" : "/")
    : user.role === "user" && isAdminPath ? "/"
    : null;

  useEffect(() => {
    if (!target) return;
    const { pathname: path, search, hash } = window.location;
    // Phải đăng nhập mới xem được: nhớ trang đang mở để đăng nhập xong quay lại đúng chỗ.
    if (target === "/login") router.replace(signedOut || path === "/" ? target : `${target}?next=${encodeURIComponent(path + search + hash)}`);
    else router.replace((isPublic && nextPath()) || target);
  }, [target, isPublic, signedOut, router]);

  if (user === undefined && sessionError) {
    return (
      <div className="mx-auto mt-20 max-w-sm p-6 text-center">
        <p className="font-semibold">{sessionError}</p>
        <p className="mb-4 mt-1 text-sm text-muted">Bạn vẫn đang đăng nhập. Hãy kiểm tra kết nối rồi thử lại.</p>
        <button onClick={retrySession} className="btn-primary">Thử lại</button>
      </div>
    );
  }
  if (user === undefined || target) {
    return <p className="p-10 text-center text-sm text-muted">Đang tải...</p>;
  }
  if (isPublic) return <main className="flex min-h-screen items-center justify-center p-4">{children}</main>;

  const layout = (sidebar: React.ReactNode) => (
    <div className="flex min-h-screen flex-col md:flex-row">
      {sidebar}
      <div className="min-w-0 flex-1">
        <Header />
        <WeakPasswordNotice />
        <main className="mx-auto max-w-5xl p-6">{children}</main>
      </div>
    </div>
  );
  return <SubjectsProvider><JobsProvider>{layout(<Sidebar />)}</JobsProvider></SubjectsProvider>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <AuthProvider>
        <PageTitle />
        <AuthGate>{children}</AuthGate>
      </AuthProvider>
    </ToastProvider>
  );
}
