import { model, Schema } from "mongoose";

const subjectSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 50 },
    color: { type: String, default: "#3B82F6", match: /^#[0-9A-Fa-f]{6}$/ },
  },
  { timestamps: true },
);

// Mỗi người có danh sách môn riêng; tên môn duy nhất trong tài khoản, không phân biệt hoa thường.
subjectSchema.index(
  { owner: 1, name: 1 },
  { unique: true, collation: { locale: "vi", strength: 2 } },
);

export const Subject = model("Subject", subjectSchema);
