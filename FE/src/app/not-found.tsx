import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card p-10 text-center">
      <p className="text-4xl">🧭</p>
      <h1 className="mt-3 text-xl font-bold">Không có trang này</h1>
      <p className="mt-1 text-sm text-muted">Đường dẫn bị gõ sai hoặc trang đã được dời đi.</p>
      <Link href="/" className="btn-primary mt-5">Về Tổng quan</Link>
    </div>
  );
}
