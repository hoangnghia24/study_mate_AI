import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "StudyMate AI",
  description: "Lưu ghi chú, tóm tắt bằng AI, chia sẻ và luyện tập với quiz do AI tạo.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
