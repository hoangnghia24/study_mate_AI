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
  (bấm hoặc phím Space), tự đánh giá Quên/Khó/Được/Dễ, trộn thẻ, chỉ ôn thẻ chưa nhớ. Tiến độ lưu theo từng người.
- **💬 Hỏi AI về ghi chú**: đặt câu hỏi, AI chỉ trả lời dựa trên nội dung ghi chú; nếu ghi chú không có thông tin thì
  báo rõ thay vì bịa. Lịch sử hỏi đáp lưu riêng từng người, xóa được.
- **🎯 Ôn câu sai**: gom các câu trả lời sai ở lần làm gần nhất của mọi quiz. Trả lời lại đúng thì câu được đánh dấu
  đã thuộc; làm lại quiz mà sai lại thì câu hiện lại. Trang Tổng quan nhắc số câu cần ôn.
- Người được chia sẻ ghi chú cũng dùng được cả ba công cụ, dữ liệu riêng của họ. Xóa hẳn ghi chú thì xóa luôn thẻ và lịch sử hỏi đáp.

## Lộ trình ôn và lịch ôn theo ngày thi

Mục **🗺 Lộ trình ôn** (hoặc nút ở trang ghi chú): chọn một hay nhiều ghi chú, AI chia nội dung thành các chặng, mỗi chặng gồm
các chủ đề kèm ý chính và link về ghi chú gốc. Đánh dấu từng chủ đề khi học xong. Tài liệu PDF, Word, trang web... thì nhập thành ghi chú trước.
Mỗi bộ ghi chú chỉ có một lộ trình: lập lại từ đúng các ghi chú đó thì bản mới thay bản cũ, dù đặt tên khác. Tên và ngày thi bỏ trống thì giữ như cũ,
chủ đề đã học được giữ nếu tên không đổi.

- **AI chỉ làm từng việc nhỏ** để model cỡ 3B cũng chạy được: đọc từng phần ~6.000 ký tự, gom chủ đề thành chặng, tóm tắt từng trang web.
  Kết quả AI luôn được mã kiểm tra lại (bỏ ý lặp, đoạn nào bị đọc sót thì cho AI đọc lại). Thứ tự học theo thứ tự tài liệu.
- **🌐 Tìm hiểu thêm trên mạng**: chỉ chạy khi bấm ở một chặng, kết quả được lưu lại. AI đặt từ khóa theo lĩnh vực của chặng,
  mã tìm trang rồi xếp hạng bằng model embedding (`qwen3-embedding:0.6b`, so nghĩa phần mở đầu của trang với chủ đề) để bỏ trang chỉ trùng chữ;
  chưa tải model này thì chỉ so tên trang, dễ lạc đề hơn. AI tóm tắt riêng từng trang nên mỗi ý luôn đi kèm đúng link gốc, và tách riêng với nội dung
  tài liệu. Chỉ từ khóa, tên chặng và tên chủ đề được gửi ra ngoài, không gửi nội dung ghi chú.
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
- **Việc nền**: nút ở đầu trang cho biết việc AI đang chạy và đang chờ, xong thì báo ở mọi trang (xem mục "Hàng đợi AI").
- **Ôn thẻ theo lịch FSRS** (thư viện `ts-fsrs`): mỗi thẻ có lịch riêng, tính từ các lần người học tự đánh giá Quên/Khó/Được/Dễ,
  hẹn lại khi khả năng nhớ còn khoảng 90%, xa nhất một năm. Quên thì ôn lại ngay. Nút đánh giá ghi sẵn số ngày tới lần ôn sau.
  Tham số chung là bộ mặc định của FSRS. Thẻ đã ôn theo lịch cố định trước đây (1, 3, 7, 14, 30, 60 ngày) giữ ngày hẹn và
  chuyển sang FSRS ở lần ôn kế tiếp. Tổng quan nhắc số thẻ tới hạn.
- **Hỏi AI theo môn**: tìm các đoạn liên quan trong mọi ghi chú của môn rồi trả lời, kèm link ghi chú nguồn.
- **Thi thử**: trộn câu từ nhiều ghi chú, đếm giờ theo máy chủ, hết giờ tự nộp.
- **Biểu đồ tiến bộ** 30 ngày hoặc 12 tuần ở Tổng quan, lọc theo môn, nhắc môn giảm từ 5 điểm phần trăm.
- **Xuất file**: ghi chú và quiz (có hoặc không có đáp án) ra Word, hoặc PDF qua hộp thoại in của trình duyệt.
- **Nhập Word, PowerPoint, Excel, PDF ảnh scan, video YouTube và trang web** cùng chỗ với nhập PDF (xem mục "Nguồn tài liệu").
- **Thùng rác**: ghi chú đã xóa giữ 30 ngày, khôi phục thì quiz, thẻ và hỏi đáp trở lại.
- **Menu thu gọn** (☰) trên điện thoại.

## Hàng đợi AI

- **Mỗi lúc AI chỉ làm một việc trọn vẹn** (cả một quiz, cả một tài liệu, cả một lộ trình...), của mọi người dùng cộng lại. Việc gửi sau chờ
  theo thứ tự, không bị từ chối và không ngắt việc đang chạy. Mỗi người có tối đa 20 việc đang chạy và chờ, quá thì trả 429 `AI_QUEUE_FULL`.
- Hạn giờ của mỗi lần gọi AI chỉ tính từ lúc tới lượt, nên chờ lâu không làm việc bị báo quá giờ.
- Nút việc nền ở đầu trang cho biết còn mấy việc phía trước. Bấm **Hủy** để bỏ việc đang chờ, hoặc dừng việc đang chạy cho việc kế tiếp chạy ngay.
  Việc giữ lượt mà 10 phút không có tiến triển thì tự bị dừng.
- Chấm câu trả lời ngắn được xếp lên đầu hàng chờ. Chờ và chấm quá 90 giây thì vẫn nộp được bài, câu chưa chấm để người học tự so đáp án.
- Tóm tắt, thẻ, hỏi đáp, quiz ngắn: có kết quả trong 20 giây thì trả ngay; phải chờ thì API trả 202 `{"data": {"aiTask": {id, message, ahead}}}`,
  hỏi tiếp ở `GET /jobs/tasks/:id` tới khi nhận được kết quả như bình thường.
- Mã: `BE/src/ai/queue.ts` (hàng đợi), `BE/src/ai/aiTask.ts` (việc ngắn). Hàng đợi nằm trong RAM nên backend khởi động lại thì mất, và chỉ chạy một tiến trình backend.

## Dạng câu hỏi và phần yếu

- **Bốn dạng câu hỏi**, chọn một hoặc nhiều khi tạo quiz: trắc nghiệm, đúng/sai, điền từ, trả lời ngắn. Số câu chia đều cho các dạng.
  Mỗi dạng là một lượt gọi AI riêng nên quiz nhiều dạng luôn chạy nền.
- **Chấm điểm**: điền từ so chữ, không phân biệt hoa thường và dấu câu; gõ hoàn toàn không dấu cũng được, gõ sai dấu thì tính là sai.
  Trả lời ngắn do AI so với đáp án mẫu, mỗi câu một lượt. AI tắt hoặc quá 90 giây thì vẫn nộp được bài, câu chưa chấm tạm tính sai và có ghi rõ.
  Người học luôn bấm được "Tính câu này là đúng/sai" ở câu gõ chữ, điểm đổi theo.
- **📉 Phần yếu** (`/review/weak`): AI gắn chủ đề cho mỗi câu khi tạo quiz. Trang này xếp các chủ đề hay sai, tính theo kết quả mới nhất của
  tối đa 10 câu gần đây mỗi chủ đề, dưới 70% đúng là "Cần luyện". Bấm tạo quiz thì AI chỉ hỏi về các chủ đề đã chọn, tránh các câu đã có.
  Câu tạo trước khi có tính năng này chưa có chủ đề, bấm "Để AI xếp chủ đề" để bổ sung.
- Câu đúng/sai: AI viết cả bản đúng và bản sai của một ý, code chọn ngẫu nhiên bản được hỏi. Câu điền từ: AI viết câu đầy đủ, code tạo chỗ trống
  và chỉ nhận đáp án có thật trong ghi chú. Làm vậy vì model nhỏ hay ghi nhầm đáp án của hai dạng này.

## Câu trích nguồn

- Mỗi câu quiz AI tạo và mỗi câu trả lời của "Hỏi AI" kèm **câu trong ghi chú mà nó dựa vào**. Bấm "Xem trong ghi chú" để mở
  đúng đoạn đó (được tô màu). Câu trích của quiz chỉ hiện sau khi nộp bài, ở kết quả, xem lại, Ôn câu sai, Thi thử, trang Sửa câu hỏi và file xuất có đáp án.
- AI chép câu trích, còn backend tự dò câu đó trong ghi chú (`BE/src/ai/quote.ts`) và chỉ lưu chữ thật của ghi chú. AI chép lệch
  vài chữ vẫn được nhận; lệch con số hoặc từ phủ định (không, chưa...) thì không.
- Câu quiz không dò thấy câu trích: AI được gọi thêm một lượt để thay. Vẫn không được thì giữ câu đó kèm cảnh báo ⚠️ để người học tự kiểm tra.
- Câu trích cho biết AI dựa vào đâu, **không chứng minh đáp án đúng**: AI vẫn có thể hiểu sai câu mình trích.
- Quiz và câu trả lời tạo trước khi có tính năng này không có câu trích và không bị cảnh báo.

## Trình soạn thảo ghi chú (v1.3)

- Thanh công cụ: kiểu đoạn (đoạn văn, tiêu đề 1–4), phông chữ, cỡ chữ, màu chữ, tô nền, in đậm/nghiêng/gạch chân/gạch ngang,
  căn lề, danh sách chấm/số, trích dẫn, đường kẻ, **bảng** (thêm/xóa hàng, cột, gộp/tách ô, hàng tiêu đề) và **chèn hình ảnh**
  (PNG/JPG/GIF/WEBP tối đa 5 MB, kéo góc ảnh để đổi kích thước).
- **Công thức toán**: bấm **∑ Công thức** rồi chọn mẫu (phân số, căn, tích phân, ma trận, hệ phương trình, chữ Hy Lạp...)
  hoặc viết LaTeX, có xem trước. Gõ nhanh ngay trong bài: `$x^2$` cho công thức trong dòng, một đoạn chỉ có `$$...$$` cho dòng riêng.
  Bấm vào công thức để sửa. Dán chữ có `$...$`, `\(...\)`, `\[...\]` (từ ChatGPT, file .tex) thì tự thành công thức.
  - Công thức hiện ở ghi chú, quiz, thi thử, thẻ ghi nhớ, tóm tắt và câu trả lời AI; trong các ô nhập khác cũng viết `$...$` được.
  - Xuất Word thì công thức vẫn sửa được bằng công cụ Equation của Word; bản in/PDF giữ nguyên hình.
  - Lưu trong HTML dưới dạng `<span data-math="inline">$...$</span>` và `<p data-math="block">$$...$$</p>`, vẽ bằng KaTeX (`FE/src/lib/math.ts`).
    AI đọc và viết công thức dưới dạng LaTeX đó; `BE/src/utils/mathText.ts` sửa các dấu `\` AI viết thiếu trong JSON.
  - Số tiền như "$5-$7" và câu văn tiếng Việt nằm giữa hai dấu `$` không bị đổi thành công thức.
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

## Bảo mật đăng nhập và tạo tài khoản

- **Mật khẩu** từ 8 ký tự (tối đa 72 byte), không nằm trong danh sách phổ biến (`BE/data/common-passwords.txt`), không phải tên hoặc email.
  Không bắt buộc chữ hoa hay ký hiệu, theo khuyến nghị NIST SP 800-63B. Tài khoản cũ có mật khẩu yếu (kể cả 3 tài khoản mẫu) vẫn
  đăng nhập được, web nhắc đổi. **Đổi mật khẩu các tài khoản mẫu trước khi mở web ra Internet.**
- **Xác minh email khi đăng ký**: có `SMTP_URL` thì tài khoản chỉ được tạo sau khi nhập mã 6 số gửi qua email (hạn 15 phút, sai tối đa
  5 lần). Email đã đăng ký cũng nhận cùng câu trả lời, nên không dò được ai có tài khoản. Chưa có `SMTP_URL` thì đăng ký xong dùng ngay.
- **Xác thực hai bước** (tùy chọn, bật ở trang Hồ sơ): quét QR bằng Google Authenticator hoặc ứng dụng TOTP khác. Có 10 mã khôi phục
  dùng một lần. Link đặt lại mật khẩu cũng không bỏ qua được bước này. Mất cả điện thoại lẫn mã khôi phục thì quản trị viên bấm
  **Tắt hai bước** ở trang Tài khoản; quản trị viên thì chạy lại `npm run create-admin`.
- **Thiết bị đang đăng nhập** (trang Hồ sơ): xem và đăng xuất từng thiết bị. Mỗi lần đăng nhập là một phiên trong MongoDB, hạn 7 ngày;
  đăng xuất hoặc đổi mật khẩu thì token hết hiệu lực ngay trên máy chủ. Frontend lưu token (JWT) trong `localStorage`.
- **Chống dò**: trong 15 phút, sai 5 lần với một email từ một IP, 20 lần với một email từ mọi IP, hoặc 50 lần từ một IP thì phải chờ
  (429 `TOO_MANY_LOGINS`). Mã hai bước: 5 lần mỗi IP, 10 lần mỗi tài khoản. Đăng ký: 5 lần mỗi email, 50 lần mỗi IP. Bộ đếm nằm trong RAM.
- **Khóa ký token**: đặt `JWT_SECRET` trong `BE/.env`. Để trống hoặc để nguyên giá trị mẫu cũ thì backend tự tạo khóa ngẫu nhiên ở
  `BE/.jwt-secret` (không đưa lên Git). Đổi khóa thì mọi người phải đăng nhập lại.

## API (`/api/v1`)

Trừ `/auth/register`, `/auth/register/verify`, `/auth/login`, `/auth/login/2fa`, `/auth/forgot-password` và `/auth/reset-password`, mọi API cần header `Authorization: Bearer <token>`.
Chưa đăng nhập trả 401 `UNAUTHORIZED`, tài khoản bị khóa trả 403 `ACCOUNT_LOCKED`, sai quyền trả 403 `FORBIDDEN`.

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Đăng ký (`name`, `email`, `password` ≥ 8 ký tự) / đăng nhập, trả `{token, user}`. Có SMTP thì đăng ký trả 202 `{verifyEmail, signupId}`; bật xác thực hai bước thì đăng nhập trả `{twoFactor, challenge}` |
| POST | `/auth/register/verify`, `/auth/login/2fa` | `{signupId, code}` tạo tài khoản / `{challenge, code}` hoàn tất đăng nhập, trả `{token, user}` |
| POST | `/auth/logout` | Đăng xuất thiết bị này |
| GET, DELETE | `/auth/sessions`, `/auth/sessions/:id` | Các thiết bị đang đăng nhập / đăng xuất một thiết bị; `DELETE /auth/sessions` đăng xuất mọi thiết bị khác |
| POST | `/auth/2fa/setup`, `/auth/2fa/enable`, `/auth/2fa/disable` | Bật xác thực hai bước: `{password}` lấy khóa, `{code}` xác nhận và nhận mã khôi phục / tắt: `{password, code}` |
| GET, PATCH | `/auth/me` | Tài khoản đang đăng nhập / đổi họ tên `{name}` |
| POST | `/auth/change-password` | `{currentPassword, newPassword}`, trả token mới; token cũ hết hiệu lực |
| POST | `/auth/forgot-password`, `/auth/reset-password` | `{email}` xin đặt lại mật khẩu / `{token, password}` đặt mật khẩu mới |
| GET, POST | `/subjects` | Danh sách / tạo môn học (của riêng mình) |
| PUT, DELETE | `/subjects/:id` | Sửa / xóa môn học (409 `SUBJECT_IN_USE` nếu còn ghi chú) |
| GET, POST | `/notes` | Danh sách (`scope=mine|shared|trash`, `subjectId`, `q`, `page`, `limit`) / tạo ghi chú |
| POST | `/notes/import-pdf` | Tải PDF, `.docx`, `.pptx`, `.xlsx` (multipart: `file`, `subjectId`, `title?`, tối đa 50 MB), trả 202 kèm job xử lý nền. `mode=extract` (web dùng): không cần `subjectId`, không tạo ghi chú mà job trả `content`, `title`, `source` để người học sửa rồi lưu bằng `POST /notes` (kèm `sources`); `targetNoteId?` là ghi chú đang sửa |
| POST | `/notes/import-url` | Nhập từ link video YouTube hoặc trang web: `{url, subjectId, title?, mode?}`, trả 202 kèm job như trên |
| GET | `/notes/import-pdf/:jobId` | Tiến độ job của cả hai cách nhập (`status`, `progress`, `message`, `noteId` hoặc `content` khi xong) |
| POST | `/files/images` | Tải ảnh lên để chèn vào ghi chú (multipart `file`), trả `{url}`; `GET /files/:name` xem ảnh |
| GET, PUT, DELETE | `/notes/:id` | Chi tiết / sửa / chuyển ghi chú vào thùng rác. PUT gửi kèm `updatedAt` lúc mở thì trả 409 `NOTE_CONFLICT` nếu ghi chú đã được sửa ở nơi khác |
| POST, DELETE | `/notes/trash/:id/restore`, `/notes/trash/:id`, `/notes/trash` | Khôi phục / xóa hẳn một ghi chú (kèm quiz, thẻ, ảnh) / dọn sạch thùng rác |
| POST | `/notes/:id/summary` | Tạo lại tóm tắt AI |
| POST | `/notes/:id/share` | Chia sẻ cho tài khoản khác (`{email}`), chỉ chủ ghi chú |
| DELETE | `/notes/:id/share/:userId` | Bỏ chia sẻ (chủ ghi chú, hoặc người nhận tự rời) |
| POST | `/notes/:id/quizzes` | Tạo quiz bằng AI: `{count, types?, topics?}`. `count` 1–100 (mặc định 5); `types` gồm `choice`, `truefalse`, `fill`, `short` (mặc định chỉ `choice`); `topics` = chỉ hỏi các chủ đề này (quiz phần yếu). Đến 10 câu một dạng trả 201 kèm quiz; trên 10 câu hoặc nhiều dạng thì chạy nền, trả 202 kèm job |
| GET | `/notes/quiz-jobs/:jobId` | Tiến độ tạo quiz lớn (`status`, `progress`, `message`, `quizId` khi xong) |
| GET | `/quizzes?noteId=` | Lịch sử quiz của ghi chú |
| GET, DELETE | `/quizzes/:id` | Chi tiết quiz (không có đáp án) / xóa quiz |
| GET | `/quizzes/:id/attempts/:index` | Xem lại một lần làm (có đáp án và giải thích) |
| GET | `/quizzes/:id/questions` | Câu hỏi kèm đáp án, để sửa hoặc xuất file |
| PATCH, DELETE | `/quizzes/:id/questions/:questionId` | Báo sai `{flagged}` hoặc sửa `{question, explanation}` kèm `{options, correctKey}` (trắc nghiệm), `{correctKey}` (đúng/sai), `{acceptedAnswers}` (điền từ, trả lời ngắn) / xóa câu |
| POST | `/quizzes/:id/submit` | Nộp bài, chấm điểm: `{answers: [{questionId, selectedKey}]}`, câu gõ chữ thì gửi `text` thay cho `selectedKey`. Mỗi câu trong kết quả kèm `quote` là câu trích trong ghi chú (null nếu không dò thấy) |
| PATCH | `/quizzes/:id/attempts/:index/answers/:questionId` | Người học tự chấm lại câu gõ chữ `{isCorrect}`; bài thi thử dùng `/exams/:id/questions/:questionId` |
| GET, POST | `/notes/:id/flashcards` | Bộ thẻ ghi nhớ của tôi (null nếu chưa có) / AI tạo bộ thẻ mới `{count}` 5–20 (mặc định 10), thay bộ cũ |
| POST | `/notes/:id/flashcards/cards` | Tự thêm thẻ `{front, back}` |
| PATCH, DELETE | `/notes/:id/flashcards/cards/:cardId` | Tự đánh giá `{rating}`: `again`, `hard`, `good`, `easy` (tính ngày ôn kế tiếp) hoặc sửa `{front, back}` / xóa thẻ |
| GET | `/review/flashcards` | Thẻ tới ngày ôn của mọi ghi chú |
| POST | `/notes/:id/flashcards/reset` | Đặt lại mọi thẻ về "chưa nhớ" |
| GET, POST, DELETE | `/notes/:id/questions` | Lịch sử hỏi đáp (20 câu gần nhất) / hỏi AI `{question}` 3–500 ký tự, trả `{answer, found, quotes: [{noteId, text}]}` / xóa lịch sử |
| GET, POST, DELETE | `/subjects/:id/questions` | Lịch sử / hỏi AI trên cả môn, trả kèm `sources` và `quotes` / xóa lịch sử |
| GET, POST | `/exams` | Các bài thi thử / tạo bài `{noteIds, count, minutes}`; `GET /exams/sources` liệt kê ghi chú có câu hỏi |
| GET, DELETE | `/exams/:id` | Xem / xóa bài thi; `POST /exams/:id/submit` nộp `{answers: {questionId: key hoặc chữ đã gõ}}` |
| GET, POST | `/roadmaps` | Các lộ trình ôn / lập lộ trình `{noteIds, title?, examDate?, weekdays?}` (thay lộ trình cũ của cùng bộ ghi chú), trả 202 kèm job; `GET /roadmaps/sources` liệt kê ghi chú chọn được |
| GET | `/roadmaps/jobs/:jobId` | Tiến độ lập lộ trình hoặc tìm hiểu thêm (`roadmapId` khi xong) |
| GET | `/roadmaps/today` | Việc ôn hôm nay và số việc bị trễ của các lộ trình có ngày thi |
| GET, DELETE | `/roadmaps/:id` | Xem / xóa lộ trình |
| PATCH | `/roadmaps/:id/topics/:topicId` | Đánh dấu chủ đề đã học `{done}` |
| POST | `/roadmaps/:id/stages/:stageId/explore` | Tìm hiểu thêm trên mạng cho một chặng, trả 202 kèm job |
| PUT, DELETE | `/roadmaps/:id/plan` | Đặt ngày thi hoặc xếp lại lịch từ hôm nay `{examDate: "YYYY-MM-DD", weekdays?: [0–6]}` (0 = Chủ nhật) / bỏ lịch |
| PATCH | `/roadmaps/:id/plan/tasks/:taskId` | Đánh dấu một việc trong lịch `{done}` |
| GET, DELETE | `/jobs`, `/jobs/:id` | Việc nền của tôi / bỏ việc đã xong khỏi danh sách |
| GET | `/review/mistakes?noteId=` | Câu đang sai ở lần làm quiz gần nhất (không kèm đáp án), `meta.notes` đếm theo ghi chú |
| POST | `/review/mistakes/:questionId` | Trả lời lại `{selectedKey}` hoặc `{text}`, hoặc tự chấm là đúng `{selfCorrect: true}`; trả đáp án đúng và giải thích; đúng thì câu rời khỏi danh sách |
| GET | `/review/topics?noteId=` | Kết quả theo chủ đề của từng ghi chú (`topic`, `total`, `wrong`, `weak`), `untagged` = số câu chưa có chủ đề |
| POST | `/review/topics/:noteId/classify` | AI xếp chủ đề cho các câu chưa có (tối đa 40 câu mỗi lần) |
| GET | `/stats` | Thống kê cá nhân trang Tổng quan: số ghi chú, quiz, điểm trung bình theo môn, số câu sai cần ôn |
| GET | `/admin/stats` | (admin) Số tài khoản, ghi chú, quiz, lượt làm, biểu đồ 14 ngày, người học tích cực |
| GET | `/admin/users?q=` | (admin) Danh sách / tìm tài khoản |
| POST | `/admin/users/:id/reset-link` | (admin) Tạo link đặt lại mật khẩu, dùng một lần, hạn 24 giờ |
| PATCH, DELETE | `/admin/users/:id` | (admin) Khóa/mở (`{locked}`), đổi quyền (`{role}`), tắt xác thực hai bước (`{twoFactor: false}`) / xóa tài khoản kèm dữ liệu |

Tìm kiếm `q` không phân biệt hoa thường và **không phân biệt dấu tiếng Việt**
(gõ `mang may tinh` vẫn ra "Mạng máy tính"). Nội dung được tìm trên phần chữ (`contentText`), không tìm trong thẻ HTML;
ghi chú cũ được backend tự điền `contentText` ở lần khởi động đầu tiên.

Việc trong hàng đợi AI (đọc tài liệu, quiz, lộ trình ôn, tóm tắt...) chỉ nằm trong RAM: backend khởi động lại thì job mất và trả 404 `JOB_NOT_FOUND`, cần tạo lại.

Postman collection: `BE/postman/StudyMate.postman_collection.json` (import vào Postman rồi
bấm Run; các id được tự lưu vào biến collection).

Thành công trả `{"data": ...}`, lỗi trả `{"error": {"code", "message", "details"}}`.
Backend khởi động sau khi kết nối được MongoDB; lần gọi AI đầu tiên cần mô hình
đã được tải vào Ollama.

## Nguồn tài liệu

Ở trang tạo hoặc sửa ghi chú, thêm được nhiều file và link một lượt (tối đa 10) và thêm tiếp bất cứ lúc nào. AI đọc lần lượt, xong tài liệu nào
thì chèn ý chính vào cuối nội dung đang soạn. Ghi chú **chỉ được tạo khi người học bấm "Lưu ghi chú"**, nên sửa thoải mái trước khi chốt.
Rời trang thì AI vẫn đọc; mở lại từ nút việc nền trong vòng 60 phút. Nút "Bỏ" dừng tài liệu đang chờ hoặc đang đọc.

| Nguồn | AI đọc gì | Giới hạn |
| --- | --- | --- |
| PDF | Chữ của mọi trang; trang scan thì nhận dạng chữ trong ảnh | 50 MB, xem mục "PDF nặng" |
| Word `.docx` | Đoạn văn, công thức, bảng (mỗi hàng một dòng) | Không đọc chữ trong ảnh |
| PowerPoint `.pptx` | Chữ và bảng trên slide theo thứ tự chiếu, ghi chú diễn giả | Không đọc chữ trong ảnh |
| Excel `.xlsx` | Các sheet đang hiện: chữ, số, ngày giờ, phần trăm, kết quả công thức đã lưu | Bỏ sheet ẩn, biểu đồ; tối đa 200 cột |
| Video YouTube | Phụ đề (ưu tiên tiếng Việt, rồi tiếng Anh; bản người viết trước bản tự động) | Video phải có phụ đề, không riêng tư |
| Trang web | Bài viết chính, bỏ menu và quảng cáo | 5 MB, xem được mà không cần đăng nhập hay JavaScript |

- File `.doc`, `.ppt`, `.xls` đời cũ hoặc có mật khẩu: mở bằng Office rồi lưu lại dạng mới.
- Ghi chú tạo từ một tài liệu lưu nguồn ở trường `source` (`kind`, `name`, `url`), link gốc nằm ngay dưới tiêu đề nội dung.
- Nhập từ link cần máy chạy backend có Internet. Nội dung tải về chỉ gửi cho Ollama trên máy.
- Backend từ chối link trỏ về mạng nội bộ (`localhost`, IP LAN, tên miền trỏ về IP nội bộ, chuyển hướng về IP nội bộ).
  HTML được phân tích trong luồng riêng, quá 15 giây thì dừng.
- YouTube không có API công khai cho phụ đề, `BE/src/sources/youtube.ts` dùng địa chỉ của ứng dụng YouTube. Nếu YouTube đổi cách
  hoạt động thì mọi video sẽ báo không có phụ đề; khi đó chỉ cần sửa file này.

## PDF nặng

- File PDF lưu tạm xuống đĩa rồi được xử lý nền, mỗi file là một việc trong hàng đợi AI chung. Frontend hiển thị thanh tiến độ của từng file.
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
cd BE && npm test        # 294 test: API F1–F5, đăng nhập/phân quyền, bảo mật tài khoản, chia sẻ, admin, tài liệu dài, validator AI, lọc câu hỏi AI tạo hỏng, lỗi đã sửa, tính năng v1.4, nguồn tài liệu, công thức toán, câu trích nguồn, lộ trình ôn, dạng câu hỏi, phần yếu, hàng đợi AI
cd BE && npm run build
cd FE && npm run lint && npm run build
```

`npm test` dùng MongoDB trong bộ nhớ (`mongodb-memory-server`, lần đầu tự tải MongoDB
khoảng 70 MB) và một Ollama giả lập, nên không cần chạy Docker hay tải model AI.

Trên PowerShell, chạy từng lệnh `cd` và `npm` riêng biệt.

## Deploy

### Chạy bản chính thức trên laptop Linux (không cần Vercel)

```text
Trình duyệt → Caddy (127.0.0.1:3000) → Next.js (3001)
                                     └→ Express (4000) → MongoDB, Ollama
```

Cần Docker Compose và Ollama cài trực tiếp trên máy (để dùng GPU), đã có hai model ghi trong `BE/.env.example`.

1. Tạo `BE/.env` từ `BE/.env.example` và đặt `JWT_SECRET`.
2. Tạo file `.env` ở thư mục gốc với một dòng `COMPOSE_FILE=compose.yaml:compose.server.yaml`.
3. Tạo thư mục ảnh rồi chạy (chạy lại lệnh thứ hai mỗi khi có code mới):

   ```sh
   mkdir -p BE/uploads
   docker compose up -d --build
   ```

4. Tạo tài khoản quản trị (mật khẩu từ 8 ký tự):

   ```sh
   docker compose exec api node dist/createAdmin.js email@quan.tri 'mat-khau' 'Họ tên'
   ```

Mở http://localhost:3000. Các dịch vụ tự chạy lại khi bật máy và chỉ nghe trên `127.0.0.1`. Muốn mở từ thiết bị khác thì trỏ
tunnel HTTPS vào cổng `3000`; web và API dùng chung một địa chỉ nên không phải build lại. Không chạy `npm run seed` trên bản này:
lệnh đó xóa dữ liệu và tạo tài khoản có mật khẩu công khai. Ghi chú nằm trong volume `mongodb_data`, ảnh nằm ở `BE/uploads`.

#### Tự cập nhật khi có code mới trên `main`

Cài một lần (không cần sudo): `./deploy/install-auto-update.sh`. Từ đó laptop xem nhánh `main` mỗi 3 phút. Có commit mới thì build,
đợi AI làm xong mọi việc đang chạy và đang chờ (tối đa 2 giờ, quá thì để lần sau), rồi mới khởi động lại. Build lỗi thì bản cũ
chạy tiếp và commit đó được thử tối đa 3 lần. Bản mới không chạy được thì tự quay lại bản cũ (web gián đoạn tối đa vài phút) và
chờ commit kế tiếp. Dữ liệu và tài khoản giữ nguyên.

Bản chạy thật nằm trong `.deploy/`, tách khỏi code đang sửa ở thư mục dự án, nên thay đổi chưa commit không bị ghi đè và cũng
không lên web cho tới khi vào `main`. Khi đã cài thì không chạy `docker compose up` ở thư mục gốc nữa. Ổ đĩa còn dưới 5 GB thì bộ
nhớ đệm build của Docker được dọn bớt.

| Việc | Lệnh |
|---|---|
| Xem nhật ký | `tail -n 30 .deploy/update.log` (lỗi build ở `.deploy/build.log`) |
| Cập nhật ngay | `systemctl --user start study-mate-update.service` |
| Tắt / bật lại | `systemctl --user disable --now study-mate-update.timer` / `systemctl --user enable --now study-mate-update.timer` |

### Frontend trên Vercel, backend trên laptop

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
