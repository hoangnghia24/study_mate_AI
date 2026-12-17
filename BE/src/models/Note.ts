import { model, Schema } from "mongoose";

const noteSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    // HTML từ trình soạn thảo (giới hạn 20.000 ký tự chữ kiểm tra ở route) hoặc chữ thường ở ghi chú cũ.
    content: { type: String, required: true, maxlength: 300000 },
    subject: { type: Schema.Types.ObjectId, ref: "Subject", required: true, index: true },
    // Người được chia sẻ (chỉ xem và luyện quiz, không sửa/xóa).
    sharedWith: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], index: true },
    // true nếu ghi chú được AI tạo từ file PDF.
    fromPdf: { type: Boolean, default: false },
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

export const Note = model("Note", noteSchema);
