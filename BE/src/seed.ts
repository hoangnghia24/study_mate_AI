/**
 * Seed dữ liệu demo (BE-12). Chạy: npm run seed (xóa dữ liệu cũ).
 * Tài khoản: admin@studymate.local / admin123 (quản trị), an@studymate.local và binh@studymate.local / 123456 (người học).
 * An có 2 môn, 4 ghi chú, 1 quiz mẫu và chia sẻ 1 ghi chú cho Bình.
 */
import mongoose from "mongoose";
import { config } from "./config.js";
import { Exam } from "./models/Exam.js";
import { FlashcardDeck } from "./models/FlashcardDeck.js";
import { Note } from "./models/Note.js";
import { NoteIndex } from "./models/NoteIndex.js";
import { NoteQuestion } from "./models/NoteQuestion.js";
import { SubjectQuestion } from "./models/SubjectQuestion.js";
import { PendingSignup } from "./models/PendingSignup.js";
import { Quiz } from "./models/Quiz.js";
import { Roadmap } from "./models/Roadmap.js";
import { Session } from "./models/Session.js";
import { Subject } from "./models/Subject.js";
import { User } from "./models/User.js";
import { hashPassword } from "./utils/auth.js";

const opts = (a: string, b: string, c: string, d: string) =>
  [a, b, c, d].map((text, i) => ({ key: "ABCD"[i], text }));

async function seed() {
  await mongoose.connect(config.mongoUri);
  await Promise.all([Quiz.deleteMany({}), Note.deleteMany({}), FlashcardDeck.deleteMany({}), NoteQuestion.deleteMany({}), NoteIndex.deleteMany({}), SubjectQuestion.deleteMany({}), Exam.deleteMany({}), Roadmap.deleteMany({}), Subject.deleteMany({}), User.deleteMany({}), Session.deleteMany({}), PendingSignup.deleteMany({})]);
  await Subject.syncIndexes();

  const [, an, binh] = await User.create([
    { name: "Quản trị viên", email: "admin@studymate.local", passwordHash: await hashPassword("admin123"), role: "admin" },
    { name: "Nguyễn Văn An", email: "an@studymate.local", passwordHash: await hashPassword("123456") },
    { name: "Trần Thị Bình", email: "binh@studymate.local", passwordHash: await hashPassword("123456") },
  ]);

  const [ml, db] = await Subject.create([
    { owner: an._id, name: "Machine Learning", color: "#7045B5" },
    { owner: an._id, name: "Cơ sở dữ liệu", color: "#3B82F6" },
  ]);
  const [os] = await Subject.create([{ owner: binh._id, name: "Hệ điều hành", color: "#3A7D50" }]);

  const [mlNote] = await Note.create([
    {
      title: "Các mô hình Machine Learning",
      owner: an._id,
      subject: ml._id,
      sharedWith: [binh._id],
      content:
        "Supervised learning học từ dữ liệu có nhãn và gồm hai nhóm chính: hồi quy (dự đoán giá trị liên tục) và phân loại (dự đoán nhãn rời rạc). " +
        "Unsupervised learning làm việc với dữ liệu không nhãn, ví dụ phân cụm K-means. " +
        "Dữ liệu thường được chia thành tập huấn luyện và tập kiểm thử để đánh giá mô hình. Accuracy là tỷ lệ dự đoán đúng trên tổng số mẫu.",
    },
    {
      title: "Đánh giá mô hình",
      owner: an._id,
      subject: ml._id,
      content:
        "Precision đo tỷ lệ dự đoán dương đúng trong tất cả dự đoán dương. Recall đo tỷ lệ mẫu dương được tìm thấy. " +
        "F1-score là trung bình điều hòa của precision và recall. Overfitting xảy ra khi mô hình học thuộc tập huấn luyện.",
    },
    {
      title: "SQL và truy vấn dữ liệu",
      owner: an._id,
      subject: db._id,
      content:
        "SELECT dùng để lấy dữ liệu, WHERE để lọc, JOIN để kết hợp bảng theo khóa. GROUP BY gom nhóm và thường đi với hàm COUNT, SUM, AVG. " +
        "ORDER BY sắp xếp kết quả tăng hoặc giảm dần.",
    },
    {
      title: "Chuẩn hóa cơ sở dữ liệu",
      owner: an._id,
      subject: db._id,
      content:
        "Chuẩn hóa giúp giảm dư thừa dữ liệu. 1NF yêu cầu giá trị nguyên tố, 2NF loại bỏ phụ thuộc bộ phận, 3NF loại bỏ phụ thuộc bắc cầu.",
    },
  ]);

  await Note.create({
    title: "Tiến trình và luồng",
    owner: binh._id,
    subject: os._id,
    content:
      "Tiến trình là chương trình đang chạy, có không gian địa chỉ riêng. Luồng là đơn vị thực thi nhỏ hơn trong tiến trình và dùng chung bộ nhớ của tiến trình. " +
      "Bộ lập lịch CPU chọn tiến trình chạy tiếp theo bằng các thuật toán như FCFS, SJF và Round Robin.",
  });

  await Quiz.create({
    note: mlNote._id,
    owner: an._id,
    model: "seed",
    questions: [
      { question: "Supervised learning học từ loại dữ liệu nào?", options: opts("Dữ liệu không nhãn", "Dữ liệu có nhãn", "Chỉ dữ liệu ảnh", "Dữ liệu ngẫu nhiên"), correctKey: "B", explanation: "Supervised learning dùng dữ liệu đã có nhãn để học." },
      { question: "Hồi quy dự đoán loại kết quả nào?", options: opts("Giá trị liên tục", "Nhãn rời rạc", "Cụm dữ liệu", "Không dự đoán gì"), correctKey: "A", explanation: "Hồi quy dự đoán giá trị số liên tục." },
      { question: "K-means thuộc nhóm phương pháp nào?", options: opts("Hồi quy", "Phân loại", "Unsupervised learning", "Supervised learning"), correctKey: "C", explanation: "K-means phân cụm dữ liệu không nhãn." },
      { question: "Tập kiểm thử dùng để làm gì?", options: opts("Tăng số lượng dữ liệu", "Gán nhãn dữ liệu", "Huấn luyện thêm", "Đánh giá mô hình"), correctKey: "D", explanation: "Tập kiểm thử dùng để đánh giá mô hình sau khi huấn luyện." },
      { question: "Accuracy biểu thị điều gì?", options: opts("Tỷ lệ dự đoán đúng", "Tỷ lệ dữ liệu thiếu", "Số cụm dữ liệu", "Thời gian huấn luyện"), correctKey: "A", explanation: "Accuracy là tỷ lệ dự đoán đúng trên tổng số mẫu." },
    ],
  });

  console.log("Đã seed 3 tài khoản (admin@studymate.local / admin123; an@ và binh@studymate.local / 123456), 3 môn, 5 ghi chú, 1 quiz.");
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
