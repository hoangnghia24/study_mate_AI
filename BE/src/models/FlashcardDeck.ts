import { model, Schema } from "mongoose";

const cardSchema = new Schema({
  front: { type: String, required: true },
  back: { type: String, required: true },
  // Lần ôn gần nhất người học có nhớ thẻ không.
  known: { type: Boolean, default: false },
  // Lịch ôn FSRS (utils/schedule.ts). dueAt = null: thẻ mới, chưa ôn lần nào.
  dueAt: { type: Date, default: null },
  stability: { type: Number, default: null },
  difficulty: { type: Number, default: null },
  reviewedAt: { type: Date, default: null },
  // Nấc của lịch cố định cũ, chỉ còn đọc để chuyển thẻ đã ôn trước đây sang FSRS.
  box: { type: Number, default: 0 },
});

/** Bộ thẻ ghi nhớ AI tạo từ một ghi chú. Mỗi người một bộ cho mỗi ghi chú (tạo lại thì thay bộ cũ). */
const deckSchema = new Schema(
  {
    note: { type: Schema.Types.ObjectId, ref: "Note", required: true },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    cards: [cardSchema],
    model: String,
  },
  { timestamps: true },
);

deckSchema.index({ note: 1, owner: 1 }, { unique: true });

export const FlashcardDeck = model("FlashcardDeck", deckSchema);
