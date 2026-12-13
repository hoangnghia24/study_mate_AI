import { model, Schema } from "mongoose";

const noteSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    content: { type: String, required: true, maxlength: 20000 },
    subject: { type: Schema.Types.ObjectId, ref: "Subject", required: true, index: true },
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
