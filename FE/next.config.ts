import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // Ảnh chèn trong ghi chú lưu dạng /files/<tên>, chuyển tiếp sang backend.
  async rewrites() {
    return [{ source: "/files/:name", destination: `${apiUrl}/api/v1/files/:name` }];
  },
};

export default nextConfig;
