import { model, Schema } from "mongoose";
import { searchText } from "../utils/noteContent.js";

/** Tài liệu mà AI đã đọc để tạo ghi chú. `url` chỉ có với video YouTube và trang web. */
export const SOURCE_KINDS = ["pdf", "docx", "pptx", "xlsx", "youtube", "web"] as const;
export type NoteSource = { kind: (typeof SOURCE_KINDS)[number]; name: string; url: string | null };

const noteSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    // HTML từ trình soạn thảo (giới hạn 20.000 ký tự chữ kiểm tra ở route) hoặc chữ thường ở ghi chú cũ.
    content: { type: String, required: true, maxlength: 300000 },
    // Phần chữ của content, chỉ dùng để tìm kiếm (tự cập nhật khi lưu, không trả về cho frontend).
    contentText: { type: String, select: false },
    subject: { type: Schema.Types.ObjectId, ref: "Subject", required: true, index: true },
    // Người được chia sẻ (chỉ xem và luyện quiz, không sửa/xóa).
    sharedWith: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], index: true },
    // Thời điểm bỏ vào thùng rác; null = đang dùng.
    deletedAt: { type: Date, default: null, index: true },
    // true nếu ghi chú được AI tạo từ tài liệu (file, video YouTube, trang web).
    fromPdf: { type: Boolean, default: false },
    // null nếu tự viết, gộp từ nhiều tài liệu, hoặc nhập trước khi có trường này.
    source: {
      type: new Schema<NoteSource>({ kind: String, name: String, url: { type: String, default: null } }, { _id: false }),
      default: null,
    },
    aiSummary: {
      type: new Schema(
        { points: [String], generatedAt: Date, model: String },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

// Ghi chú trong thùng rác coi như không tồn tại với mọi truy vấn, trừ khi ghi rõ { withDeleted: true }.
noteSchema.pre(["find", "findOne", "countDocuments", "updateOne", "updateMany"], function () {
  if (!this.getOptions().withDeleted) this.where({ deletedAt: null });
});

noteSchema.pre("save", function () {
  if (this.isModified("content")) this.contentText = searchText(this.content);
});

export const Note = model("Note", noteSchema);

/** Ghi chú tạo trước khi có contentText: điền một lần khi server khởi động (không đổi updatedAt). */
export async function fillMissingContentText() {
  const notes = Note.find({ contentText: { $exists: false } }, { content: 1 }, { withDeleted: true }).lean().cursor();
  for await (const note of notes) {
    await Note.updateOne({ _id: note._id }, { contentText: searchText(note.content) }, { timestamps: false }).setOptions({ withDeleted: true });
  }
}
