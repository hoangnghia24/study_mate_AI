import { isValidObjectId } from "mongoose";

/** Lỗi nghiệp vụ trả về theo format {"error": {code, message, details}} (mục 2.2). */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = null,
  ) {
    super(message);
  }
}

export const notFound = (resource: string) =>
  new ApiError(404, "NOT_FOUND", `Không tìm thấy ${resource}.`, { resource });

/** Tiến trình nền chỉ nằm trong RAM: server khởi động lại (hoặc quá 1 giờ) thì không còn. */
export const jobNotFound = () =>
  new ApiError(404, "JOB_NOT_FOUND", "Việc này đã bị hủy, hoặc bị gián đoạn vì máy chủ khởi động lại. Hãy tạo lại.");

export const validationError = (details: Record<string, string>) =>
  new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", details);

export function assertObjectId(id: string, resource: string): void {
  if (!isValidObjectId(id)) throw notFound(resource);
}

/** Chuyển document Mongo sang JSON: _id → id, bỏ __v. */
export function toJson<T extends { toObject: () => Record<string, unknown> }>(
  doc: T,
): Record<string, unknown> {
  const { _id, __v, ...rest } = doc.toObject();
  void __v;
  return { id: String(_id), ...rest };
}
