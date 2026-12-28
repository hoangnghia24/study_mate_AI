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
   docker compose exec ollama ollama pull qwen3-embedding:0.6b
   ```

   Model thứ hai chỉ dùng cho "Hỏi AI theo môn". Muốn nhập PDF ảnh scan thì `OLLAMA_MODEL` phải là model
   đọc được ảnh, ví dụ `qwen3.5:9b`.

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
- Người được chia sẻ ghi chú cũng dùng được cả ba công cụ, dữ liệu riêng của họ. Xóa hẳn ghi chú thì xóa luôn thẻ và lịch sử hỏi đáp.

## Lộ trình ôn và lịch ôn theo ngày thi

Mục **🗺 Lộ trình ôn** (hoặc nút ở trang ghi chú): chọn một hay nhiều ghi chú, AI chia nội dung thành các chặng, mỗi chặng gồm
các chủ đề kèm ý chính và link về ghi chú gốc. Đánh dấu từng chủ đề khi học xong. Tài liệu PDF, Word, trang web... thì nhập thành ghi chú trước.

- **AI chỉ làm từng việc nhỏ** để model cỡ 3B cũng chạy được: đọc từng phần ~6.000 ký tự, gom chủ đề thành chặng, tóm tắt từng trang web.
  Kết quả AI luôn được mã kiểm tra lại (bỏ ý lặp, thêm chủ đề bị sót). Thứ tự học theo thứ tự tài liệu.
- **🌐 Tìm hiểu thêm trên mạng**: chỉ chạy khi bấm ở một chặng, kết quả được lưu lại. Mã tìm trang theo từ khóa, AI tóm tắt riêng từng trang nên
  mỗi ý luôn đi kèm đúng link gốc, và tách riêng với nội dung tài liệu. Chỉ từ khóa được gửi ra ngoài, không gửi nội dung ghi chú.
- **📅 Lịch ôn theo ngày thi**: đặt ngày thi và các ngày học trong tuần, chủ đề chưa học được chia đều; mỗi chặng ôn lại sau khoảng 2 và 7 ngày;
  khoảng 1/5 số ngày cuối (tối đa 7 ngày) để thi thử, ôn câu sai và thẻ. Lịch do mã tính, không hỏi AI. Trễ việc thì bấm **Xếp lại từ hôm nay**.
  Trang Tổng quan nhắc việc của hôm nay.

Nguồn tìm kiếm (đặt trong `BE/.env`):

| Nguồn | Cách bật | Chi phí |
| --- | --- | --- |
| Wikipedia tiếng Việt và tiếng Anh | Mặc định | Miễn phí, không cần khóa |
| SearXNG tự chạy, tìm trên cả web | `docker compose --profile search up -d`, rồi đặt `SEARXNG_URL=http://127.0.0.1:8080` | Miễn phí; đôi khi bị Google, Bing... chặn tạm thời |
| Tavily, tìm trên cả web | Đặt `TAVILY_API_KEY` | 1.000 lượt miễn phí mỗi tháng (12/2026), mỗi chặng dùng tối đa 6 lượt |

SearXNG hoặc Tavily lỗi thì tự chuyển sang Wikipedia. `WEB_SEARCH=off` để tắt. Máy mạnh hơn thì đổi `OLLAMA_MODEL` sang model lớn và tăng
`ROADMAP_MAX_PARTS`, `WEB_SOURCES_PER_STAGE`, không phải sửa mã.

## Tính năng mới (v1.4)

- **Tài khoản**: bấm tên ở góc trên để đổi họ tên, đổi mật khẩu (các thiết bị khác bị đăng xuất). "Quên mật khẩu?" ở trang
  đăng nhập: có `SMTP_URL` thì gửi link qua email; chưa có thì quản trị viên thấy yêu cầu ở trang Tài khoản, bấm
  **Link đặt lại mật khẩu** rồi gửi cho người dùng. Link dùng một lần, hạn 24 giờ.
- **Xem lại từng lần làm quiz**: bấm vào điểm trong lịch sử của ghi chú.
- **Sửa, xóa, báo sai** câu hỏi (trang "Sửa câu hỏi") và thẻ ghi nhớ ("Xem và sửa" dưới bộ thẻ, tự thêm thẻ được).
  Câu bị báo sai không còn trong Ôn câu sai và Thi thử. Sửa đáp án không đổi điểm các lần đã làm.
- **Việc nền**: nút ở đầu trang cho biết tiến độ đọc tài liệu và tạo quiz lớn, xong thì báo ở mọi trang.
- **Ôn thẻ theo lịch**: thẻ đã nhớ quay lại sau 1, 3, 7, 14, 30 rồi 60 ngày; chưa nhớ thì ôn lại ngay. Tổng quan nhắc số thẻ tới hạn.
- **Hỏi AI theo môn**: tìm các đoạn liên quan trong mọi ghi chú của môn rồi trả lời, kèm link ghi chú nguồn.
- **Thi thử**: trộn câu từ nhiều ghi chú, đếm giờ theo máy chủ, hết giờ tự nộp.
- **Biểu đồ tiến bộ** 30 ngày hoặc 12 tuần ở Tổng quan, lọc theo môn, nhắc môn giảm từ 5 điểm phần trăm.
- **Xuất file**: ghi chú và quiz (có hoặc không có đáp án) ra Word, hoặc PDF qua hộp thoại in của trình duyệt.
- **Nhập Word, PowerPoint, Excel, PDF ảnh scan, video YouTube và trang web** cùng chỗ với nhập PDF (xem mục "Nguồn tài liệu").
- **Thùng rác**: ghi chú đã xóa giữ 30 ngày, khôi phục thì quiz, thẻ và hỏi đáp trở lại.
- **Menu thu gọn** (☰) trên điện thoại.

## Trình soạn thảo ghi chú (v1.3)

- Thanh công cụ: kiểu đoạn (đoạn văn, tiêu đề 1–4), phông chữ, cỡ chữ, màu chữ, tô nền, in đậm/nghiêng/gạch chân/gạch ngang,
  căn lề, danh sách chấm/số, trích dẫn, đường kẻ, **bảng** (thêm/xóa hàng, cột, gộp/tách ô, hàng tiêu đề) và **chèn hình ảnh**
  (PNG/JPG/GIF/WEBP tối đa 5 MB, kéo góc ảnh để đổi kích thước).
- Nội dung lưu dạng HTML (backend lọc bỏ script, thuộc tính lạ). Giới hạn 20.000 ký tự tính trên phần chữ; AI chỉ nhận phần chữ.
  Ghi chú cũ dạng chữ thường vẫn hiển thị và sửa được bình thường.
- Ảnh lưu ở `BE/uploads/images` (đổi bằng `UPLOAD_DIR`), frontend chuyển tiếp `/files/...` sang backend. Xóa hẳn ghi chú (hoặc tài khoản)
  thì xóa luôn ảnh không còn ghi chú nào dùng.
- Nội dung AI tạo từ PDF có bố cục: tiêu đề, danh sách ý chính, khái niệm in đậm, từng phần có tiêu đề riêng.
- Nội dung đang soạn và bài quiz đang làm dở được **tự lưu nháp** trong `localStorage` (riêng từng tài khoản), mở lại trang thì
  khôi phục. Lưu ghi chú, nộp bài hoặc bấm Hủy thì nháp bị xóa.
- Bộ đếm ký tự ở frontend (`htmlText`) và backend (`visibleText`) phải giống hệt nhau; `BE/test/fixes.test.ts` kiểm tra điều này.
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
- Đăng nhập sai 5 lần với một email (hoặc 50 lần từ một địa chỉ IP) trong 15 phút thì phải chờ, trả 429 `TOO_MANY_LOGINS`.

## API (`/api/v1`)

Trừ `/auth/register`, `/auth/login`, `/auth/forgot-password` và `/auth/reset-password`, mọi API cần header `Authorization: Bearer <token>`.
Chưa đăng nhập trả 401 `UNAUTHORIZED`, tài khoản bị khóa trả 403 `ACCOUNT_LOCKED`, sai quyền trả 403 `FORBIDDEN`.

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Đăng ký (`name`, `email`, `password` ≥ 6 ký tự) / đăng nhập, trả `{token, user}` |
| GET, PATCH | `/auth/me` | Tài khoản đang đăng nhập / đổi họ tên `{name}` |
| POST | `/auth/change-password` | `{currentPassword, newPassword}`, trả token mới; token cũ hết hiệu lực |
| POST | `/auth/forgot-password`, `/auth/reset-password` | `{email}` xin đặt lại mật khẩu / `{token, password}` đặt mật khẩu mới |
| GET, POST | `/subjects` | Danh sách / tạo môn học (của riêng mình) |
| PUT, DELETE | `/subjects/:id` | Sửa / xóa môn học (409 `SUBJECT_IN_USE` nếu còn ghi chú) |
| GET, POST | `/notes` | Danh sách (`scope=mine|shared|trash`, `subjectId`, `q`, `page`, `limit`) / tạo ghi chú |
| POST | `/notes/import-pdf` | Tải PDF, `.docx`, `.pptx`, `.xlsx` (multipart: `file`, `subjectId`, `title?`, tối đa 50 MB), trả 202 kèm job xử lý nền. `mode=extract` (dùng khi sửa ghi chú): không cần `subjectId`, job trả `content` để chèn vào ghi chú thay vì tạo ghi chú mới |
| POST | `/notes/import-url` | Nhập từ link video YouTube hoặc trang web: `{url, subjectId, title?, mode?}`, trả 202 kèm job như trên |
| GET | `/notes/import-pdf/:jobId` | Tiến độ job của cả hai cách nhập (`status`, `progress`, `message`, `noteId` hoặc `content` khi xong) |
| POST | `/files/images` | Tải ảnh lên để chèn vào ghi chú (multipart `file`), trả `{url}`; `GET /files/:name` xem ảnh |
| GET, PUT, DELETE | `/notes/:id` | Chi tiết / sửa / chuyển ghi chú vào thùng rác. PUT gửi kèm `updatedAt` lúc mở thì trả 409 `NOTE_CONFLICT` nếu ghi chú đã được sửa ở nơi khác |
| POST, DELETE | `/notes/trash/:id/restore`, `/notes/trash/:id`, `/notes/trash` | Khôi phục / xóa hẳn một ghi chú (kèm quiz, thẻ, ảnh) / dọn sạch thùng rác |
| POST | `/notes/:id/summary` | Tạo lại tóm tắt AI |
| POST | `/notes/:id/share` | Chia sẻ cho tài khoản khác (`{email}`), chỉ chủ ghi chú |
| DELETE | `/notes/:id/share/:userId` | Bỏ chia sẻ (chủ ghi chú, hoặc người nhận tự rời) |
| POST | `/notes/:id/quizzes` | Tạo quiz bằng AI, `{count}` = số câu 1–100 (mặc định 5). Đến 10 câu trả 201 kèm quiz; trên 10 câu chạy nền, trả 202 kèm job |
| GET | `/notes/quiz-jobs/:jobId` | Tiến độ tạo quiz lớn (`status`, `progress`, `message`, `quizId` khi xong) |
| GET | `/quizzes?noteId=` | Lịch sử quiz của ghi chú |
| GET, DELETE | `/quizzes/:id` | Chi tiết quiz (không có đáp án) / xóa quiz |
| GET | `/quizzes/:id/attempts/:index` | Xem lại một lần làm (có đáp án và giải thích) |
| GET | `/quizzes/:id/questions` | Câu hỏi kèm đáp án, để sửa hoặc xuất file |
| PATCH, DELETE | `/quizzes/:id/questions/:questionId` | Báo sai `{flagged}` hoặc sửa `{question, options, correctKey, explanation}` / xóa câu |
| POST | `/quizzes/:id/submit` | Nộp bài, chấm điểm |
| GET, POST | `/notes/:id/flashcards` | Bộ thẻ ghi nhớ của tôi (null nếu chưa có) / AI tạo bộ thẻ mới `{count}` 5–20 (mặc định 10), thay bộ cũ |
| POST | `/notes/:id/flashcards/cards` | Tự thêm thẻ `{front, back}` |
| PATCH, DELETE | `/notes/:id/flashcards/cards/:cardId` | Đánh dấu `{known}` (tính ngày ôn kế tiếp) hoặc sửa `{front, back}` / xóa thẻ |
| GET | `/review/flashcards` | Thẻ tới ngày ôn của mọi ghi chú |
| POST | `/notes/:id/flashcards/reset` | Đặt lại mọi thẻ về "chưa nhớ" |
| GET, POST, DELETE | `/notes/:id/questions` | Lịch sử hỏi đáp (20 câu gần nhất) / hỏi AI `{question}` 3–500 ký tự, trả `{answer, found}` / xóa lịch sử |
| GET, POST, DELETE | `/subjects/:id/questions` | Lịch sử / hỏi AI trên cả môn, trả kèm `sources` / xóa lịch sử |
| GET, POST | `/exams` | Các bài thi thử / tạo bài `{noteIds, count, minutes}`; `GET /exams/sources` liệt kê ghi chú có câu hỏi |
| GET, DELETE | `/exams/:id` | Xem / xóa bài thi; `POST /exams/:id/submit` nộp `{answers: {questionId: key}}` |
| GET, POST | `/roadmaps` | Các lộ trình ôn / lập lộ trình `{noteIds, title?, examDate?, weekdays?}`, trả 202 kèm job; `GET /roadmaps/sources` liệt kê ghi chú chọn được |
| GET | `/roadmaps/jobs/:jobId` | Tiến độ lập lộ trình hoặc tìm hiểu thêm (`roadmapId` khi xong) |
| GET | `/roadmaps/today` | Việc ôn hôm nay và số việc bị trễ của các lộ trình có ngày thi |
| GET, DELETE | `/roadmaps/:id` | Xem / xóa lộ trình |
| PATCH | `/roadmaps/:id/topics/:topicId` | Đánh dấu chủ đề đã học `{done}` |
| POST | `/roadmaps/:id/stages/:stageId/explore` | Tìm hiểu thêm trên mạng cho một chặng, trả 202 kèm job |
| PUT, DELETE | `/roadmaps/:id/plan` | Đặt ngày thi hoặc xếp lại lịch từ hôm nay `{examDate: "YYYY-MM-DD", weekdays?: [0–6]}` (0 = Chủ nhật) / bỏ lịch |
| PATCH | `/roadmaps/:id/plan/tasks/:taskId` | Đánh dấu một việc trong lịch `{done}` |
| GET, DELETE | `/jobs`, `/jobs/:id` | Việc nền của tôi / bỏ việc đã xong khỏi danh sách |
| GET | `/review/mistakes?noteId=` | Câu đang sai ở lần làm quiz gần nhất (không kèm đáp án), `meta.notes` đếm theo ghi chú |
| POST | `/review/mistakes/:questionId` | Trả lời lại `{selectedKey}`, trả đáp án đúng và giải thích; đúng thì câu rời khỏi danh sách |
| GET | `/stats` | Thống kê cá nhân trang Tổng quan: số ghi chú, quiz, điểm trung bình theo môn, số câu sai cần ôn |
| GET | `/admin/stats` | (admin) Số tài khoản, ghi chú, quiz, lượt làm, biểu đồ 14 ngày, người học tích cực |
| GET | `/admin/users?q=` | (admin) Danh sách / tìm tài khoản |
| POST | `/admin/users/:id/reset-link` | (admin) Tạo link đặt lại mật khẩu, dùng một lần, hạn 24 giờ |
| PATCH, DELETE | `/admin/users/:id` | (admin) Khóa/mở (`{locked}`), đổi quyền (`{role}`) / xóa tài khoản kèm dữ liệu |

Tìm kiếm `q` không phân biệt hoa thường và **không phân biệt dấu tiếng Việt**
(gõ `mang may tinh` vẫn ra "Mạng máy tính"). Nội dung được tìm trên phần chữ (`contentText`), không tìm trong thẻ HTML;
ghi chú cũ được backend tự điền `contentText` ở lần khởi động đầu tiên.

Tiến trình nền (đọc tài liệu, quiz lớn, lộ trình ôn) chỉ nằm trong RAM: backend khởi động lại thì job mất và trả 404 `JOB_NOT_FOUND`, cần tạo lại.

Postman collection: `BE/postman/StudyMate.postman_collection.json` (import vào Postman rồi
bấm Run; các id được tự lưu vào biến collection).

Thành công trả `{"data": ...}`, lỗi trả `{"error": {"code", "message", "details"}}`.
Backend khởi động sau khi kết nối được MongoDB; lần gọi AI đầu tiên cần mô hình
đã được tải vào Ollama.

## Nguồn tài liệu

| Nguồn | AI đọc gì | Giới hạn |
| --- | --- | --- |
| PDF | Chữ của mọi trang; trang scan thì nhận dạng chữ trong ảnh | 50 MB, xem mục "PDF nặng" |
| Word `.docx` | Đoạn văn, công thức, bảng (mỗi hàng một dòng) | Không đọc chữ trong ảnh |
| PowerPoint `.pptx` | Chữ và bảng trên slide theo thứ tự chiếu, ghi chú diễn giả | Không đọc chữ trong ảnh |
| Excel `.xlsx` | Các sheet đang hiện: chữ, số, ngày giờ, phần trăm, kết quả công thức đã lưu | Bỏ sheet ẩn, biểu đồ; tối đa 200 cột |
| Video YouTube | Phụ đề (ưu tiên tiếng Việt, rồi tiếng Anh; bản người viết trước bản tự động) | Video phải có phụ đề, không riêng tư |
| Trang web | Bài viết chính, bỏ menu và quảng cáo | 5 MB, xem được mà không cần đăng nhập hay JavaScript |

- File `.doc`, `.ppt`, `.xls` đời cũ hoặc có mật khẩu: mở bằng Office rồi lưu lại dạng mới.
- Ghi chú lưu nguồn ở trường `source` (`kind`, `name`, `url`), link gốc nằm ngay dưới tiêu đề nội dung.
- Nhập từ link cần máy chạy backend có Internet. Nội dung tải về chỉ gửi cho Ollama trên máy.
- Backend từ chối link trỏ về mạng nội bộ (`localhost`, IP LAN, tên miền trỏ về IP nội bộ, chuyển hướng về IP nội bộ).
  HTML được phân tích trong luồng riêng, quá 15 giây thì dừng.
- YouTube không có API công khai cho phụ đề, `BE/src/sources/youtube.ts` dùng địa chỉ của ứng dụng YouTube. Nếu YouTube đổi cách
  hoạt động thì mọi video sẽ báo không có phụ đề; khi đó chỉ cần sửa file này.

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
- `PDF_MAX_MB` (mặc định 50) giới hạn dung lượng file. PDF ảnh scan được AI đọc chữ từng trang,
  tối đa `OCR_MAX_PAGES` (mặc định 30) trang; không thấy chữ thì báo `PDF_NO_TEXT`, PDF có mật khẩu báo `PDF_UNREADABLE`.

## Kiểm tra

```sh
cd BE && npm test        # 180 test: API F1–F5, đăng nhập/phân quyền, chia sẻ, admin, tài liệu dài, validator AI, lỗi đã sửa, tính năng v1.4, nguồn tài liệu, lộ trình ôn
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
