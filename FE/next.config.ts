import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Không cho trang khác nhúng web này vào khung để lừa bấm, và không gửi đường dẫn (có link đặt lại mật khẩu) sang trang khác.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    }];
  },
  // Ảnh chèn trong ghi chú lưu dạng /files/<tên>, chuyển tiếp sang backend.
  async rewrites() {
    return [{ source: "/files/:name", destination: `${apiUrl}/api/v1/files/:name` }];
  },
};

export default nextConfig;
