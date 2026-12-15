/**
 * Dữ liệu tạo trước khi có đăng nhập (môn học, ghi chú, quiz chưa có chủ) sẽ bị ẩn.
 * Lệnh này gán toàn bộ dữ liệu đó cho một tài khoản người học:
 *   npm run claim-old-data -- email@cua.ban
 */
import mongoose from "mongoose";
import { config } from "./config.js";
import { Note } from "./models/Note.js";
import { Quiz } from "./models/Quiz.js";
import { Subject } from "./models/Subject.js";
import { User } from "./models/User.js";

async function claim() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Cách dùng: npm run claim-old-data -- email@cua.ban");
  await mongoose.connect(config.mongoUri);
  const user = await User.findOne({ email, role: "user" });
  if (!user) throw new Error(`Không có tài khoản người học với email ${email}.`);
  await Subject.syncIndexes();
  const noOwner = { owner: { $exists: false } };
  const [subjects, notes, quizzes] = await Promise.all([
    Subject.updateMany(noOwner, { owner: user._id }),
    Note.updateMany(noOwner, { owner: user._id }),
    Quiz.updateMany(noOwner, { owner: user._id }),
  ]);
  console.log(`Đã gán cho ${email}: ${subjects.modifiedCount} môn, ${notes.modifiedCount} ghi chú, ${quizzes.modifiedCount} quiz.`);
}

claim()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
