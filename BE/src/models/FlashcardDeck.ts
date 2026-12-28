import { model, Schema } from "mongoose";

const cardSchema = new Schema({
  front: { type: String, required: true },
  back: { type: String, required: true },
  // Người học tự đánh dấu "đã nhớ" khi ôn thẻ.
  known: { type: Boolean, default: false },
  // Lịch ôn lặp lại ngắt quãng (utils/schedule.ts). dueAt = null: thẻ mới, chưa ôn lần nào.
  box: { type: Number, default: 0 },
  dueAt: { type: Date, default: null },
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
