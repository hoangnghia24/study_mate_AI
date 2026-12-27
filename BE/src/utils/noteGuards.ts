import { Note } from "../models/Note.js";
import { ApiError } from "./http.js";

/** AI chạy lâu: ghi chú có thể đã bị xóa trong lúc chờ. Gọi trước khi lưu kết quả để không tạo dữ liệu mồ côi. */
export async function assertNoteStillExists(noteId: unknown) {
  if (!(await Note.exists({ _id: noteId }))) {
    throw new ApiError(404, "NOTE_DELETED", "Ghi chú đã bị xóa trong lúc AI đang xử lý.");
  }
}
