import { model, Schema } from "mongoose";

const chatMessageSchema = new Schema(
  {
    userMessage: { type: String, required: true, maxlength: 4000 },
    assistantMessage: { type: String, required: true },
  },
  { timestamps: true },
);

export const ChatMessage = model("ChatMessage", chatMessageSchema);
