"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const APP = "StudyMate AI";

/** Tên từng trang trên thẻ trình duyệt; trang chi tiết tự đặt tên cụ thể hơn bằng useTitle. */
const TITLES: [RegExp, string][] = [
  [/^\/$/, "Tổng quan"],
  [/^\/login$/, "Đăng nhập"],
  [/^\/register$/, "Đăng ký"],
  [/^\/(forgot|reset)-password$/, "Đặt lại mật khẩu"],
  [/^\/account$/, "Tài khoản"],
  [/^\/notes$/, "Ghi chú"],
  [/^\/notes\/new$/, "Tạo ghi chú"],
  [/^\/notes\/[^/]+\/edit$/, "Sửa ghi chú"],
  [/^\/notes\/[^/]+\/flashcards$/, "Thẻ ghi nhớ"],
  [/^\/quizzes\/[^/]+\/edit$/, "Sửa quiz"],
  [/^\/quizzes\//, "Quiz"],
  [/^\/ask$/, "Hỏi AI theo môn"],
  [/^\/roadmaps/, "Lộ trình ôn"],
  [/^\/review$/, "Ôn câu sai"],
  [/^\/review\/weak$/, "Phần yếu"],
  [/^\/review\/flashcards$/, "Ôn thẻ hôm nay"],
  [/^\/exams/, "Thi thử"],
  [/^\/trash$/, "Thùng rác"],
  [/^\/admin$/, "Thống kê hệ thống"],
  [/^\/admin\/users/, "Quản lý tài khoản"],
];

/** Đặt tên thẻ trình duyệt theo nội dung đang xem, ví dụ tên ghi chú. Chưa tải xong thì giữ tên chung của trang. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · ${APP}`;
  }, [title]);
}

export function PageTitle() {
  const pathname = usePathname();
  const title = TITLES.find(([path]) => path.test(pathname))?.[1] ?? "Ghi chú học tập";
  // Đặt lại cả khi hai trang liền nhau có cùng tên chung, vì trang trước có thể đã đổi sang tên cụ thể.
  useEffect(() => {
    document.title = `${title} · ${APP}`;
  }, [title, pathname]);
  return <title>{`${title} · ${APP}`}</title>;
}
