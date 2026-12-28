"use client";

import { useCallback, useEffect, useState } from "react";
import { Backdrop } from "@/components/Backdrop";
import { useAuth } from "@/components/AuthProvider";
import { useToast } from "@/components/ToastProvider";
import { AdminUser, api, errorText, formatDate, formatDateTime, ListMeta } from "@/lib/api";

const LIMIT = 20;

/** Quản lý tài khoản: tìm, khóa/mở khóa, đổi quyền, xóa. */
export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [meta, setMeta] = useState<ListMeta>({ page: 1, limit: LIMIT, total: 0 });
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  // Link đặt lại mật khẩu vừa tạo, để quản trị viên gửi cho người dùng.
  const [reset, setReset] = useState<{ email: string; link: string } | null>(null);

  const load = useCallback(async (q: string, at: number) => {
    try {
      const res = await api<AdminUser[]>(`/admin/users?q=${encodeURIComponent(q)}&page=${at}&limit=${LIMIT}`);
      // Vừa xóa tài khoản cuối cùng của trang cuối thì lùi về trang trước.
      if (!res.data.length && res.meta!.total) return setPage(Math.ceil(res.meta!.total / LIMIT));
      setUsers(res.data);
      setMeta(res.meta!);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(search.trim(), page), 300);
    return () => clearTimeout(timer);
  }, [search, page, load]);

  async function update(u: AdminUser, body: { locked?: boolean; role?: string; twoFactor?: false }, done: string) {
    try {
      await api(`/admin/users/${u.id}`, { method: "PATCH", body });
      toast(done);
      await load(search.trim(), page);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  function toggleLock(u: AdminUser) {
    if (!u.locked && !confirm(`Khóa tài khoản ${u.email}? Người này bị đăng xuất ngay và không đăng nhập được cho tới khi mở khóa.`)) return;
    update(u, { locked: !u.locked }, u.locked ? "Đã mở khóa tài khoản." : "Đã khóa tài khoản.");
  }

  function toggleRole(u: AdminUser) {
    const demote = u.role === "admin";
    if (!confirm(demote ? `Bỏ quyền quản trị của ${u.email}?` : `Cấp quyền quản trị cho ${u.email}? Người này sẽ khóa, xóa được mọi tài khoản khác.`)) return;
    update(u, { role: demote ? "user" : "admin" }, "Đã đổi quyền tài khoản.");
  }

  function disableTwoFactor(u: AdminUser) {
    if (!confirm(`Tắt xác thực hai bước của ${u.email}? Chỉ làm khi chắc chắn đúng người đó mất điện thoại và mã khôi phục.`)) return;
    update(u, { twoFactor: false }, "Đã tắt xác thực hai bước.");
  }

  async function createResetLink(u: AdminUser) {
    if (!confirm(`Tạo link đặt lại mật khẩu cho ${u.email}? Ai có link này đều đặt được mật khẩu mới, chỉ gửi cho đúng người.`)) return;
    try {
      setReset({ email: u.email, link: (await api<{ link: string }>(`/admin/users/${u.id}/reset-link`, { method: "POST" })).data.link });
      await load(search.trim(), page);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(reset!.link);
      toast("Đã sao chép link.");
    } catch {
      toast("Trình duyệt không cho sao chép, hãy bôi đen link và sao chép.", "error");
    }
  }

  async function remove(u: AdminUser) {
    if (!confirm(`Xóa tài khoản ${u.email}? Toàn bộ ghi chú, môn học và quiz của người này cũng bị xóa.`)) return;
    try {
      await api(`/admin/users/${u.id}`, { method: "DELETE" });
      toast("Đã xóa tài khoản.");
      await load(search.trim(), page);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  return (
    <div>
      <h1 className="text-3xl font-bold">Quản lý tài khoản</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Khóa tài khoản vi phạm, cấp quyền quản trị (vẫn dùng ghi chú như bình thường) hoặc xóa tài khoản.</p>

      <input
        className="input mb-4 max-w-sm"
        placeholder="🔍 Tìm theo tên hoặc email..."
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
      />
      {error && <p className="card mb-4 bg-red-50 p-4 text-sm text-danger">{error}</p>}
      {!users && !error && <p className="text-sm text-muted">Đang tải...</p>}
      {users && users.length === 0 && <p className="card p-6 text-sm text-muted">Không tìm thấy tài khoản.</p>}

      {users && users.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted">
                <th className="p-3">Tài khoản</th>
                <th className="p-3">Quyền</th>
                <th className="p-3">Trạng thái</th>
                <th className="p-3 text-right">Ghi chú</th>
                <th className="p-3">Ngày tạo · Đăng nhập gần nhất</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.id === me?.id;
                return (
                  <tr key={u.id} className="border-t border-line">
                    <td className="p-3">
                      <p className="font-medium">{u.name} {isMe && <span className="text-xs text-muted">(bạn)</span>}</p>
                      <p className="text-xs text-muted">{u.email}</p>
                      {u.resetRequestedAt && <p className="mt-1 text-xs font-semibold text-warning">🔑 Xin đặt lại mật khẩu ({formatDateTime(u.resetRequestedAt)})</p>}
                    </td>
                    <td className="p-3">
                      <span className={`badge ${u.role === "admin" ? "bg-violet-soft text-violet" : "bg-primary-soft text-primary"}`}>
                        {u.role === "admin" ? "Quản trị" : "Người học"}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={`badge ${u.locked ? "bg-red-50 text-danger" : "bg-canvas text-success"}`}>
                        {u.locked ? "🔒 Đã khóa" : "● Hoạt động"}
                      </span>
                      {u.twoFactor && <p className="mt-1 text-xs text-muted">Hai bước: bật</p>}
                    </td>
                    <td className="p-3 text-right">{u.notes}</td>
                    <td className="p-3 text-xs text-muted">
                      {formatDate(u.createdAt)} · {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "chưa đăng nhập"}
                    </td>
                    <td className="p-3">
                      {!isMe && (
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            className="btn-outline px-2.5 py-1 text-xs"
                            onClick={() => toggleLock(u)}
                          >
                            {u.locked ? "Mở khóa" : "Khóa"}
                          </button>
                          <button
                            className="btn-outline px-2.5 py-1 text-xs"
                            onClick={() => toggleRole(u)}
                          >
                            {u.role === "admin" ? "Bỏ quyền quản trị" : "Cấp quyền quản trị"}
                          </button>
                          <button className="btn-outline px-2.5 py-1 text-xs" onClick={() => createResetLink(u)}>Link đặt lại mật khẩu</button>
                          {u.twoFactor && <button className="btn-outline px-2.5 py-1 text-xs" onClick={() => disableTwoFactor(u)}>Tắt hai bước</button>}
                          <button className="btn-outline px-2.5 py-1 text-xs text-danger" onClick={() => remove(u)}>
                            Xóa
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {meta.total > LIMIT && (
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-muted">Trang {page} / {Math.ceil(meta.total / LIMIT)} · {meta.total} tài khoản</span>
          <div className="flex gap-2">
            <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
            <button className="btn-outline" disabled={page * LIMIT >= meta.total} onClick={() => setPage(page + 1)}>Sau</button>
          </div>
        </div>
      )}
      {reset && (
        <Backdrop onClose={() => setReset(null)}>
          <div className="card w-full max-w-md p-6" role="dialog" aria-modal="true" aria-labelledby="reset-title">
            <h2 id="reset-title" className="text-lg font-bold">Link đặt lại mật khẩu</h2>
            <p className="mb-3 mt-1 text-sm text-muted wrap-anywhere">Gửi link này cho {reset.email}. Link dùng một lần, hết hạn sau 24 giờ và chỉ hiện ở đây một lần.</p>
            <input className="input" readOnly value={reset.link} onFocus={(e) => e.target.select()} aria-label="Link đặt lại mật khẩu" />
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-outline" onClick={() => setReset(null)}>Đóng</button>
              <button className="btn-primary" onClick={copyLink}>Sao chép</button>
            </div>
          </div>
        </Backdrop>
      )}
    </div>
  );
}
