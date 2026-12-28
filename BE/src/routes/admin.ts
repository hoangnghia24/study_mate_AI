import { Router } from "express";
import { Note } from "../models/Note.js";
import { FlashcardDeck } from "../models/FlashcardDeck.js";
import { NoteQuestion } from "../models/NoteQuestion.js";
import { Exam } from "../models/Exam.js";
import { SubjectQuestion } from "../models/SubjectQuestion.js";
import { Quiz } from "../models/Quiz.js";
import { Roadmap } from "../models/Roadmap.js";
import { Session } from "../models/Session.js";
import { Subject } from "../models/Subject.js";
import { User } from "../models/User.js";
import { clearTwoFactor, createResetLink, publicUser } from "../utils/auth.js";
import { ApiError, assertObjectId, notFound, validationError } from "../utils/http.js";
import { DAY, dayKey } from "../utils/schedule.js";
import { accentInsensitiveRegex } from "../utils/search.js";
import { purgeNotes } from "../utils/trash.js";

/** Quản trị: thống kê toàn trang và quản lý tài khoản. */
export const adminRouter = Router();

const percent = (score: number, total: number) => (total ? Math.round((score / total) * 100) : null);

adminRouter.get("/stats", async (_req, res) => {
  const [users, notes, quizzes, subjects] = await Promise.all([
    User.find({}, { name: 1, email: 1, role: 1, locked: 1, createdAt: 1, lastLoginAt: 1 }).lean(),
    Note.find({}, { owner: 1, fromPdf: 1, sharedWith: 1, aiSummary: 1, createdAt: 1 }).lean(),
    Quiz.find({}, { owner: 1, attempts: 1, createdAt: 1, "questions._id": 1 }).lean(),
    Subject.countDocuments(),
  ]);

  // 14 ngày gần nhất: số tài khoản mới, ghi chú mới, lượt làm quiz.
  const days = Array.from({ length: 14 }, (_, i) => dayKey(new Date(Date.now() - (13 - i) * DAY)));
  const daily = new Map(days.map((date) => [date, { date, users: 0, notes: 0, attempts: 0 }]));
  for (const u of users) { const row = daily.get(dayKey(u.createdAt)); if (row) row.users++; }
  for (const n of notes) { const row = daily.get(dayKey(n.createdAt)); if (row) row.notes++; }

  const perUser = new Map(users.map((u) => [String(u._id), { notes: 0, quizzes: 0, attempts: 0 }]));
  for (const n of notes) { const row = perUser.get(String(n.owner)); if (row) row.notes++; }

  let attempts = 0, score = 0, total = 0, questions = 0;
  for (const q of quizzes) {
    questions += q.questions.length;
    const row = perUser.get(String(q.owner));
    if (row) { row.quizzes++; row.attempts += q.attempts.length; }
    for (const a of q.attempts) {
      attempts++;
      score += a.score ?? 0;
      total += a.total ?? 0;
      const day = a.submittedAt ? daily.get(dayKey(a.submittedAt)) : undefined;
      if (day) day.attempts++;
    }
  }

  const weekAgo = Date.now() - 7 * DAY;
  const learners = users.filter((u) => u.role === "user");
  res.json({
    data: {
      totals: {
        users: users.length,
        learners: learners.length,
        admins: users.length - learners.length,
        lockedUsers: users.filter((u) => u.locked).length,
        activeUsers7d: users.filter((u) => u.lastLoginAt && u.lastLoginAt.getTime() >= weekAgo).length,
        subjects,
        notes: notes.length,
        pdfNotes: notes.filter((n) => n.fromPdf).length,
        sharedNotes: notes.filter((n) => n.sharedWith?.length).length,
        notesWithSummary: notes.filter((n) => n.aiSummary).length,
        quizzes: quizzes.length,
        questions,
        attempts,
        averageScore: percent(score, total),
      },
      daily: [...daily.values()],
      // Admin cũng có thể học nên xếp hạng mọi tài khoản.
      topUsers: users
        .map((u) => ({ id: String(u._id), name: u.name, email: u.email, ...perUser.get(String(u._id))! }))
        .sort((a, b) => b.notes + b.attempts - (a.notes + a.attempts))
        .slice(0, 5),
    },
  });
});

adminRouter.get("/users", async (req, res) => {
  const { q } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filter = typeof q === "string" && q.trim()
    ? { $or: [{ name: accentInsensitiveRegex(q) }, { email: accentInsensitiveRegex(q) }] }
    : {};
  const [users, total, noteCounts] = await Promise.all([
    // Thêm _id để thứ tự luôn cố định, các trang không lặp hay sót người tạo cùng lúc.
    User.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
    Note.aggregate<{ _id: unknown; count: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: "$owner", count: { $sum: 1 } } },
    ]),
  ]);
  const counts = new Map(noteCounts.map((c) => [String(c._id), c.count]));
  res.json({ data: users.map((u) => ({
      ...publicUser(u),
      notes: counts.get(String(u._id)) ?? 0,
      // Đang chờ quản trị viên gửi link đặt lại mật khẩu.
      resetRequestedAt: u.resetRequestedAt,
    })), meta: { page, limit, total } });
});

async function findOtherUser(id: string, me: string) {
  assertObjectId(id, "user");
  if (id === me) throw new ApiError(400, "CANNOT_CHANGE_SELF", "Không thể khóa, đổi quyền hoặc xóa chính tài khoản của bạn.");
  const user = await User.findById(id);
  if (!user) throw notFound("user");
  return user;
}

/** Khóa/mở khóa ({locked}), đổi quyền ({role}) hoặc tắt xác thực hai bước cho người mất điện thoại ({twoFactor: false}). */
adminRouter.patch("/users/:id", async (req, res) => {
  const user = await findOtherUser(String(req.params.id), String(req.user!._id));
  const { locked, role, twoFactor } = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (locked !== undefined && typeof locked !== "boolean") errors.locked = "locked phải là true/false.";
  if (role !== undefined && role !== "user" && role !== "admin") errors.role = "role phải là user hoặc admin.";
  if (twoFactor !== undefined && twoFactor !== false) errors.twoFactor = "Chỉ tắt được xác thực hai bước, không bật thay người dùng.";
  if (Object.keys(errors).length) throw validationError(errors);
  if (twoFactor === false) clearTwoFactor(user);
  if (typeof locked === "boolean") user.locked = locked;
  if (role === "user" || role === "admin") user.role = role;
  await user.save();
  res.json({ data: publicUser(user) });
});

/** Tạo link đặt lại mật khẩu (dùng một lần, hạn 24 giờ) để quản trị viên gửi cho người dùng. */
adminRouter.post("/users/:id/reset-link", async (req, res) => {
  const user = await findOtherUser(String(req.params.id), String(req.user!._id));
  user.resetRequestedAt = null;
  res.status(201).json({ data: { link: await createResetLink(user, 24) } });
});

/** Xóa tài khoản kèm toàn bộ dữ liệu của người đó. */
adminRouter.delete("/users/:id", async (req, res) => {
  const user = await findOtherUser(String(req.params.id), String(req.user!._id));
  const mine = { owner: user._id };
  await purgeNotes(mine);
  // Dữ liệu người này tạo trên ghi chú được chia sẻ.
  await Promise.all([
    Quiz.deleteMany(mine),
    FlashcardDeck.deleteMany(mine),
    NoteQuestion.deleteMany(mine),
    SubjectQuestion.deleteMany(mine),
    Exam.deleteMany(mine),
    Roadmap.deleteMany(mine),
    Session.deleteMany({ user: user._id }),
  ]);
  await Note.updateMany({ sharedWith: user._id }, { $pull: { sharedWith: user._id } }, { timestamps: false })
    .setOptions({ withDeleted: true });
  await Subject.deleteMany(mine);
  await user.deleteOne();
  res.status(204).end();
});
