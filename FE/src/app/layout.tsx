import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Study Mate AI",
  description: "Trợ lý học tập AI chạy local với Ollama.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
