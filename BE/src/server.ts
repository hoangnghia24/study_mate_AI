import mongoose from "mongoose";
import { app } from "./app.js";
import { config } from "./config.js";

async function startServer(): Promise<void> {
  await mongoose.connect(config.mongoUri);
  app.listen(config.port, () => {
    console.log(`Study Mate API listening on http://localhost:${config.port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Could not start Study Mate API:", error);
  process.exitCode = 1;
});
