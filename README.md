# Study Mate AI

Ứng dụng giúp sinh viên lưu ghi chú theo môn học, tóm tắt bài học bằng AI và
làm quiz do AI tạo (tự chọn số câu), có đăng nhập, ghi chú riêng từng người và chia sẻ ghi chú. Next.js ở frontend, Express REST API ở backend,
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

## Công cụ học tập (v1.2)

- **🃏 Thẻ ghi nhớ AI**: ở trang ghi chú, AI tạo 5–20 thẻ hai mặt (khái niệm ↔ định nghĩa). Trang ôn thẻ cho lật thẻ
  (bấm hoặc phím Space), đánh dấu "Đã nhớ"/"Chưa nhớ", trộn thẻ, chỉ ôn thẻ chưa nhớ. Tiến độ lưu theo từng người.
- **💬 Hỏi AI về ghi chú**: đặt câu hỏi, AI chỉ trả lời dựa trên nội dung ghi chú; nếu ghi chú không có thông tin thì
  báo rõ thay vì bịa. Lịch sử hỏi đáp lưu riêng từng người, xóa được.
- **🎯 Ôn câu sai**: gom các câu trả lời sai ở lần làm gần nhất của mọi quiz. Trả lời lại đúng thì câu được đánh dấu
  đã thuộc; làm lại quiz mà sai lại thì câu hiện lại. Trang Tổng quan nhắc số câu cần ôn.
- Người được chia sẻ ghi chú cũng dùng được cả ba công cụ, dữ liệu riêng của họ. Xóa ghi chú thì xóa luôn thẻ và lịch sử hỏi đáp.

## Trình soạn thảo ghi chú (v1.3)

- Thanh công cụ: kiểu đoạn (đoạn văn, tiêu đề 1–4), phông chữ, cỡ chữ, màu chữ, tô nền, in đậm/nghiêng/gạch chân/gạch ngang,
  căn lề, danh sách chấm/số, trích dẫn, đường kẻ, **bảng** (thêm/xóa hàng, cột, gộp/tách ô, hàng tiêu đề) và **chèn hình ảnh**
  (PNG/JPG/GIF/WEBP tối đa 5 MB, kéo góc ảnh để đổi kích thước).
- Nội dung lưu dạng HTML (backend lọc bỏ script, thuộc tính lạ). Giới hạn 20.000 ký tự tính trên phần chữ; AI chỉ nhận phần chữ.
  Ghi chú cũ dạng chữ thường vẫn hiển thị và sửa được bình thường.
- Ảnh lưu ở `BE/uploads/images` (đổi bằng `UPLOAD_DIR`), frontend chuyển tiếp `/files/...` sang backend.
- Nội dung AI tạo từ PDF có bố cục: tiêu đề, danh sách ý chính, khái niệm in đậm, từng phần có tiêu đề riêng.
- Trang xem ghi chú: mỗi tiêu đề hoặc dòng in đậm có nút ▾/▸ để thu gọn/mở rộng phần bên dưới, kèm nút "Thu gọn tất cả".

## Tài khoản và phân quyền

- `npm run seed` tạo sẵn 3 tài khoản:
  - `admin@studymate.local` / `admin123`: **quản trị viên**: dùng mọi chức năng của người học (ghi chú riêng, quiz, chia sẻ)
    và có thêm trang thống kê toàn trang và quản lý tài khoản (khóa/mở khóa, cấp/bỏ quyền quản trị, xóa tài khoản kèm dữ liệu).
    Người học được cấp quyền quản trị vẫn giữ và dùng ghi chú cũ của mình.
  - `an@studymate.local`, `binh@studymate.local` / `123456`: **người học**. An đã chia sẻ 1 ghi chú cho Bình.
- Đăng ký trên web **luôn tạo tài khoản người học**. Tài khoản quản trị tạo riêng bằng lệnh (trong thư mục `BE`):
  `npm run create-admin -- email@quan.tri matkhau "Họ tên"`. Nếu email đã có thì tài khoản đó được chuyển thành
  quản trị và đặt lại mật khẩu. Admin có thể cấp/bỏ quyền quản trị cho tài khoản khác ở trang Tài khoản.
- Mỗi người học có môn học, ghi chú và quiz riêng. Chủ ghi chú bấm **Chia sẻ** và nhập email người nhận:
  người nhận thấy ghi chú ở mục "Được chia sẻ", xem và tự làm quiz được, nhưng không sửa/xóa/tóm tắt.
- Dữ liệu tạo trước khi có đăng nhập (chưa có chủ) sẽ bị ẩn. Muốn giữ lại thì đăng ký một tài khoản người học rồi chạy
  `npm run claim-old-data -- email@cua.ban` trong thư mục `BE` để gán toàn bộ dữ liệu cũ cho tài khoản đó.
- Đăng nhập dùng JWT (hạn 7 ngày), frontend lưu token trong `localStorage`. Đặt `JWT_SECRET` trong `BE/.env`.

## API (`/api/v1`)

Trừ `/auth/register` và `/auth/login`, mọi API cần header `Authorization: Bearer <token>`.
Chưa đăng nhập trả 401 `UNAUTHORIZED`, tài khoản bị khóa trả 403 `ACCOUNT_LOCKED`, sai quyền trả 403 `FORBIDDEN`.

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Đăng ký (`name`, `email`, `password` ≥ 6 ký tự) / đăng nhập, trả `{token, user}` |
| GET | `/auth/me` | Tài khoản đang đăng nhập |
| GET, POST | `/subjects` | Danh sách / tạo môn học (của riêng mình) |
| PUT, DELETE | `/subjects/:id` | Sửa / xóa môn học (409 `SUBJECT_IN_USE` nếu còn ghi chú) |
| GET, POST | `/notes` | Danh sách (`scope=mine|shared`, `subjectId`, `q`, `page`, `limit`) / tạo ghi chú |
| POST | `/notes/import-pdf` | Tải PDF (multipart: `file`, `subjectId`, `title?`, tối đa 50 MB), trả 202 kèm job xử lý nền. `mode=extract` (dùng khi sửa ghi chú): không cần `subjectId`, job trả `content` để chèn vào ghi chú thay vì tạo ghi chú mới |
| GET | `/notes/import-pdf/:jobId` | Tiến độ job (`status`, `progress`, `message`, `noteId` hoặc `content` khi xong) |
| POST | `/files/images` | Tải ảnh lên để chèn vào ghi chú (multipart `file`), trả `{url}`; `GET /files/:name` xem ảnh |
| GET, PUT, DELETE | `/notes/:id` | Chi tiết / sửa / xóa ghi chú (xóa kèm quiz) |
| POST | `/notes/:id/summary` | Tạo lại tóm tắt AI |
| POST | `/notes/:id/share` | Chia sẻ cho tài khoản khác (`{email}`), chỉ chủ ghi chú |
| DELETE | `/notes/:id/share/:userId` | Bỏ chia sẻ (chủ ghi chú, hoặc người nhận tự rời) |
| POST | `/notes/:id/quizzes` | Tạo quiz bằng AI, `{count}` = số câu 1–100 (mặc định 5). Đến 10 câu trả 201 kèm quiz; trên 10 câu chạy nền, trả 202 kèm job |
| GET | `/notes/quiz-jobs/:jobId` | Tiến độ tạo quiz lớn (`status`, `progress`, `message`, `quizId` khi xong) |
| GET | `/quizzes?noteId=` | Lịch sử quiz của ghi chú |
| GET | `/quizzes/:id` | Chi tiết quiz (không có đáp án) |
| POST | `/quizzes/:id/submit` | Nộp bài, chấm điểm |
| GET, POST | `/notes/:id/flashcards` | Bộ thẻ ghi nhớ của tôi (null nếu chưa có) / AI tạo bộ thẻ mới `{count}` 5–20 (mặc định 10), thay bộ cũ |
| PATCH | `/notes/:id/flashcards/cards/:cardId` | Đánh dấu thẻ `{known: true/false}` |
| POST | `/notes/:id/flashcards/reset` | Đặt lại mọi thẻ về "chưa nhớ" |
| GET, POST, DELETE | `/notes/:id/questions` | Lịch sử hỏi đáp (20 câu gần nhất) / hỏi AI `{question}` 3–500 ký tự, trả `{answer, found}` / xóa lịch sử |
| GET | `/review/mistakes?noteId=` | Câu đang sai ở lần làm quiz gần nhất (không kèm đáp án), `meta.notes` đếm theo ghi chú |
| POST | `/review/mistakes/:questionId` | Trả lời lại `{selectedKey}`, trả đáp án đúng và giải thích; đúng thì câu rời khỏi danh sách |
| GET | `/stats` | Thống kê cá nhân trang Tổng quan: số ghi chú, quiz, điểm trung bình theo môn, số câu sai cần ôn |
| GET | `/admin/stats` | (admin) Số tài khoản, ghi chú, quiz, lượt làm, biểu đồ 14 ngày, người học tích cực |
| GET | `/admin/users?q=` | (admin) Danh sách / tìm tài khoản |
| PATCH, DELETE | `/admin/users/:id` | (admin) Khóa/mở (`{locked}`), đổi quyền (`{role}`) / xóa tài khoản kèm dữ liệu |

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
- Backend đọc chữ **toàn bộ** các trang theo lô 10 trang và nhường event loop, nên server vẫn trả lời request khác.
- Chữ được cắt thành các phần ~12.000 ký tự theo thứ tự trang. AI rút ý chính từng phần; nếu nhiều hơn
  8 phần thì gộp vài phần liền nhau thành ý chính của từng "chương", rồi gộp các chương thành ý chính cả tài liệu.
  Ghi chú tạo ra gồm ý chính chung và chi tiết theo từng phần (kèm số trang).
- `PDF_MAX_PARTS` (mặc định 40 ≈ 480.000 ký tự) đủ đọc hết PDF ~100–200 trang. Giáo trình dài hơn thì AI đọc
  40 phần rải đều từ đầu tới cuối (ghi chú có ghi rõ). Tăng `PDF_MAX_PARTS` để đọc hết sách dày (chậm hơn).
- Thời gian tham khảo với `qwen3.5:9b` trên RTX 4080: mỗi phần ~10–20 giây, PDF 100 trang (~20 phần) ~5–10 phút.
- `PDF_MAX_MB` (mặc định 50) giới hạn dung lượng file. PDF ảnh scan không có chữ sẽ báo
  `PDF_NO_TEXT`, PDF có mật khẩu báo `PDF_UNREADABLE`.

## Kiểm tra

```sh
cd BE && npm test        # 60 test: API F1–F5, đăng nhập/phân quyền, chia sẻ, admin, PDF dài, validator AI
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
