import mongoose from "mongoose";
import { app } from "./app.js";
import { config } from "./config.js";
import { Subject } from "./models/Subject.js";

async function startServer(): Promise<void> {
  await mongoose.connect(config.mongoUri);
  // Cập nhật index (môn học đổi từ "tên duy nhất toàn hệ thống" sang "duy nhất trong mỗi tài khoản").
  await Subject.syncIndexes();
  app.listen(config.port, () => {
    console.log(`Study Mate API listening on http://localhost:${config.port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Could not start Study Mate API:", error);
  process.exitCode = 1;
});
