import { type InferSchemaType, model, Schema } from "mongoose";

/** Một chủ đề AI rút ra từ ghi chú. Người học đánh dấu từng chủ đề khi học xong. */
const topicSchema = new Schema({
  title: { type: String, required: true },
  points: [String],
  // Từ khóa để tìm trên mạng (chỉ từ khóa, tên chặng và tên chủ đề được gửi đi, không gửi nội dung ghi chú).
  keyword: { type: String, default: "" },
  keywordEn: { type: String, default: "" },
  note: { type: Schema.Types.ObjectId, ref: "Note", required: true },
  // Thời gian học ước tính, tính từ độ dài tài liệu (không hỏi AI).
  minutes: { type: Number, required: true },
  doneAt: { type: Date, default: null },
});

/** Thông tin thêm từ một trang web. Mỗi nguồn được tóm tắt riêng nên ý nào cũng biết chắc lấy từ trang nào. */
const webSourceSchema = new Schema({ title: String, url: String, points: [String] }, { _id: false });

const stageSchema = new Schema({
  title: { type: String, required: true },
  goal: { type: String, default: "" },
  topics: [topicSchema],
  // null: chưa tìm; sources rỗng: đã tìm nhưng không có trang nào phù hợp.
  web: {
    type: new Schema({ sources: [webSourceSchema], searchedAt: Date }, { _id: false }),
    default: null,
  },
});

export const TASK_KINDS = ["study", "review", "mistakes", "cards", "exam"] as const;

/** Một việc trong lịch ôn. "study" xong khi chủ đề được đánh dấu đã học; các việc khác có dấu xong riêng. */
const taskSchema = new Schema({
  date: { type: String, required: true },
  kind: { type: String, enum: TASK_KINDS, required: true },
  topic: { type: Schema.Types.ObjectId, default: null },
  stage: { type: Schema.Types.ObjectId, default: null },
  minutes: { type: Number, required: true },
  doneAt: { type: Date, default: null },
});

/** Lộ trình ôn AI lập từ một hoặc nhiều ghi chú, kèm lịch ôn theo ngày thi (tùy chọn). */
const roadmapSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, maxlength: 150 },
    notes: { type: [{ type: Schema.Types.ObjectId, ref: "Note" }], index: true },
    stages: [stageSchema],
    // Ngày dạng YYYY-MM-DD theo giờ Việt Nam; weekdays: 0 = Chủ nhật ... 6 = Thứ bảy.
    plan: {
      type: new Schema({ examDate: { type: String, required: true }, weekdays: [Number], tasks: [taskSchema] }, { _id: false }),
      default: null,
    },
    model: String,
  },
  { timestamps: true },
);

export const Roadmap = model("Roadmap", roadmapSchema);
export type RoadmapDoc = InstanceType<typeof Roadmap>;
export type Topic = InferSchemaType<typeof topicSchema>;
