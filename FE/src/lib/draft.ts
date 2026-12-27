// Bản nháp lưu trong localStorage, để F5, đóng tab hay rời trang không làm mất nội dung đang làm dở.
// Khóa luôn kèm id tài khoản vì nhiều người có thể dùng chung một trình duyệt.

const PREFIX = "studymate_draft:";

export function readDraft<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Trả về false nếu trình duyệt không cho lưu (hết dung lượng, chặn localStorage). */
export function saveDraft(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Không truy cập được localStorage thì cũng không có bản nháp nào để xóa.
  }
}
