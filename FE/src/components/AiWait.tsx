/** Cho biết việc AI đang chờ tới lượt hay đang chạy lâu; người dùng rời trang được vì việc vẫn nằm ở nút việc nền. */
export function AiWait({ message }: { message: string }) {
  if (!message) return null;
  return <p role="status" className="mt-2 text-xs text-muted">⏳ {message} Bạn có thể sang trang khác, xong sẽ có thông báo.</p>;
}
