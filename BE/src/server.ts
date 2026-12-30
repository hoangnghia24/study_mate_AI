import mongoose from "mongoose";
import { app } from "./app.js";
import { config } from "./config.js";
import { fillMissingContentText } from "./models/Note.js";
import { Subject } from "./models/Subject.js";
import { purgeOldTrash } from "./utils/trash.js";

async function startServer(): Promise<void> {
  // MongoDB ngừng thì báo lỗi sau 5 giây thay vì để người dùng chờ 30 giây.
  mongoose.set("bufferTimeoutMS", 5000);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  // Cập nhật index (môn học đổi từ "tên duy nhất toàn hệ thống" sang "duy nhất trong mỗi tài khoản").
  await Subject.syncIndexes();
  await fillMissingContentText();
  // Dọn thùng rác lúc khởi động và mỗi ngày một lần.
  await purgeOldTrash();
  setInterval(() => purgeOldTrash().catch((error) => console.error("Could not purge trash:", error)), 24 * 60 * 60 * 1000).unref();
  const onListening = () => console.log(`Study Mate API listening on http://localhost:${config.port}`);
  if (config.host) app.listen(config.port, config.host, onListening);
  else app.listen(config.port, onListening);
}

startServer().catch((error: unknown) => {
  console.error("Could not start Study Mate API:", error);
  process.exitCode = 1;
});
