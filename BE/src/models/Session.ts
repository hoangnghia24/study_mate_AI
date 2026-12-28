import { model, Schema } from "mongoose";

/** Một lần đăng nhập trên một thiết bị. Xóa bản ghi thì token của thiết bị đó hết hiệu lực ngay. */
const sessionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  userAgent: { type: String, default: "" },
  ip: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  // MongoDB tự xóa phiên đã hết hạn.
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Session = model("Session", sessionSchema);
export type SessionDoc = InstanceType<typeof Session>;
