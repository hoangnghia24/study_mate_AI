"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useToast } from "@/components/ToastProvider";
import { AdminUser, api, errorText, formatDate, formatDateTime } from "@/lib/api";

/** Quản lý tài khoản: tìm, khóa/mở khóa, đổi quyền, xóa. */
export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (q: string) => {
    try {
      setUsers((await api<AdminUser[]>(`/admin/users?q=${encodeURIComponent(q)}`)).data);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search, load]);

  async function update(u: AdminUser, body: { locked?: boolean; role?: string }, done: string) {
    try {
      await api(`/admin/users/${u.id}`, { method: "PATCH", body });
      toast(done);
      await load(search.trim());
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function remove(u: AdminUser) {
    if (!confirm(`Xóa tài khoản ${u.email}? Toàn bộ ghi chú, môn học và quiz của người này cũng bị xóa.`)) return;
    try {
      await api(`/admin/users/${u.id}`, { method: "DELETE" });
      toast("Đã xóa tài khoản.");
      await load(search.trim());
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
        onChange={(e) => setSearch(e.target.value)}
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
                            onClick={() => update(u, { locked: !u.locked }, u.locked ? "Đã mở khóa tài khoản." : "Đã khóa tài khoản.")}
                          >
                            {u.locked ? "Mở khóa" : "Khóa"}
                          </button>
                          <button
                            className="btn-outline px-2.5 py-1 text-xs"
                            onClick={() =>
                              update(u, { role: u.role === "admin" ? "user" : "admin" }, "Đã đổi quyền tài khoản.")
                            }
                          >
                            {u.role === "admin" ? "Bỏ quyền quản trị" : "Cấp quyền quản trị"}
                          </button>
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
    </div>
  );
}
