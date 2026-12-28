import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Note } from "../models/Note.js";
import { IMAGE_DIR } from "../routes/files.js";

const IMAGE_NAME = /\/files\/([0-9a-f-]{36}\.(?:png|jpg|gif|webp))/g;

/** Xóa file ảnh của các ghi chú vừa bị xóa hẳn. Ảnh còn được ghi chú khác dùng (do sao chép nội dung) thì giữ lại. */
export async function deleteUnusedImages(deletedContents: string[]) {
  const names = new Set(deletedContents.flatMap((content) => [...content.matchAll(IMAGE_NAME)].map((m) => m[1])));
  for (const name of names) {
    if (await Note.exists({ content: { $regex: name } }).setOptions({ withDeleted: true })) continue;
    await rm(join(IMAGE_DIR, name), { force: true }).catch((error) => console.warn(`Could not delete image ${name}:`, error));
  }
}
