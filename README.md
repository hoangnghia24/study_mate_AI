# Study Mate AI

Ứng dụng giúp sinh viên lưu ghi chú theo môn học, tóm tắt bài học bằng AI và
làm quiz 5 câu do AI tạo. Next.js ở frontend, Express REST API ở backend,
MongoDB lưu dữ liệu và Ollama chạy mô hình AI trực tiếp trên laptop. Backend
chỉ gọi Ollama local; không tích hợp API AI bên ngoài.

```text
Trình duyệt → Next.js (Vercel) → HTTPS tunnel → Express → MongoDB
                                                   └→ Ollama (cùng laptop)
```

## Chạy local

Yêu cầu Node.js 20.19+, npm và Docker Compose.

1. Khởi chạy MongoDB và Ollama:

   ```sh
   docker compose up -d
   ```

2. Tải mô hình vào Ollama (chỉ tải một lần; lựa chọn mô hình tùy cấu hình máy):

   ```sh
   docker compose exec ollama ollama pull qwen2.5:3b
   ```

3. Trong terminal thứ nhất, tạo `BE/.env` từ `BE/.env.example`, rồi chạy
   (`npm run seed` tạo 2 môn, 4 ghi chú và 1 quiz mẫu; lệnh này xóa dữ liệu cũ):

   ```sh
   cd BE
   npm install
   npm run seed
   npm run dev
   ```

4. Trong terminal thứ hai, tạo `FE/.env.local` từ `FE/.env.example`, rồi chạy:

   ```sh
   cd FE
   npm install
   npm run dev
   ```

Mở http://localhost:3000. REST API mặc định chạy ở http://localhost:4000/api/v1.

## API (`/api/v1`)

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET, POST | `/subjects` | Danh sách / tạo môn học |
| PUT, DELETE | `/subjects/:id` | Sửa / xóa môn học (409 `SUBJECT_IN_USE` nếu còn ghi chú) |
| GET, POST | `/notes` | Danh sách (`subjectId`, `q`, `page`, `limit`) / tạo ghi chú |
| POST | `/notes/import-pdf` | Tải PDF (multipart: `file`, `subjectId`, `title?`, tối đa 50 MB), trả 202 kèm job xử lý nền |
| GET | `/notes/import-pdf/:jobId` | Tiến độ job (`status`, `progress`, `message`, `noteId` khi xong) |
| GET, PUT, DELETE | `/notes/:id` | Chi tiết / sửa / xóa ghi chú (xóa kèm quiz) |
| POST | `/notes/:id/summary` | Tạo lại tóm tắt AI |
| POST | `/notes/:id/quizzes` | Tạo quiz 5 câu bằng AI |
| GET | `/quizzes?noteId=` | Lịch sử quiz của ghi chú |
| GET | `/quizzes/:id` | Chi tiết quiz (không có đáp án) |
| POST | `/quizzes/:id/submit` | Nộp bài, chấm điểm |
| GET | `/stats` | Thống kê trang Tổng quan: số ghi chú, quiz, điểm trung bình theo môn |

Tìm kiếm `q` không phân biệt hoa thường và **không phân biệt dấu tiếng Việt**
(gõ `mang may tinh` vẫn ra "Mạng máy tính").

Postman collection: `BE/postman/StudyMate.postman_collection.json` (import vào Postman rồi
bấm Run; các id được tự lưu vào biến collection).

Thành công trả `{"data": ...}`, lỗi trả `{"error": {"code", "message", "details"}}`.
Backend khởi động sau khi kết nối được MongoDB; lần gọi AI đầu tiên cần mô hình
đã được tải vào Ollama.

## PDF nặng

- File PDF lưu tạm xuống đĩa rồi được xử lý nền, mỗi lúc 1 file (tối đa 3 file chờ, quá thì
  trả 429 `PDF_BUSY`). Frontend hiển thị thanh tiến độ và tự mở ghi chú khi xong.
- Backend đọc chữ theo lô 5 trang và nhường event loop, nên server vẫn trả lời request khác.
- Tài liệu được chia thành tối đa `PDF_MAX_PARTS` phần (mặc định 6) rải đều theo số trang,
  mỗi phần ~8.000 ký tự. AI rút ý chính từng phần rồi gộp lại, nên sách vài trăm trang vẫn
  được đọc từ đầu tới cuối thay vì chỉ vài trang đầu. Tăng `PDF_MAX_PARTS` để AI đọc kỹ hơn
  (chậm hơn, mỗi phần thêm 1 lần gọi AI).
- `PDF_MAX_MB` (mặc định 50) giới hạn dung lượng file. PDF ảnh scan không có chữ sẽ báo
  `PDF_NO_TEXT`, PDF có mật khẩu báo `PDF_UNREADABLE`.

## Kiểm tra

```sh
cd BE && npm test        # 43 test: API F1–F5, nhập PDF, validator AI, tìm không dấu
cd BE && npm run build
cd FE && npm run lint && npm run build
```

`npm test` dùng MongoDB trong bộ nhớ (`mongodb-memory-server`, lần đầu tự tải MongoDB
khoảng 70 MB) và một Ollama giả lập, nên không cần chạy Docker hay tải model AI.

Trên PowerShell, chạy từng lệnh `cd` và `npm` riêng biệt.

## Deploy

- **Vercel:** đặt Root Directory là `FE`, cấu hình `NEXT_PUBLIC_API_URL` thành
  URL HTTPS công khai của backend.
- **Backend:** chạy `BE` trên laptop/host nhóm; đặt `FRONTEND_ORIGIN` thành
  domain Vercel chính xác và `MONGODB_URI` theo nơi chạy MongoDB.
- Dùng tunnel HTTPS để chuyển tiếp **chỉ cổng backend** (mặc định `4000`).
  Không mở cổng MongoDB `27017` hoặc Ollama `11434` ra Internet.
- `OLLAMA_BASE_URL` chỉ chấp nhận địa chỉ loopback (`localhost`, `127.0.0.1`,
  hoặc `::1`) để backend không thể cấu hình gọi dịch vụ AI từ xa.

Frontend gọi trực tiếp REST API; backend và Ollama cần hoạt động trên máy có
thể truy cập được qua tunnel khi người dùng gửi tin nhắn.
