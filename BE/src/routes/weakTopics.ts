import { Router } from "express";
import { isValidObjectId } from "mongoose";
import { replyWithAi } from "../ai/aiTask.js";
import { assertTurnActive } from "../ai/queue.js";
import { classifyTopics } from "../ai/questionTypes.js";
import { Quiz } from "../models/Quiz.js";
import { knownTopics, topicStats } from "../quiz/weakTopics.js";
import { notFound } from "../utils/http.js";
import { aiRateLimit } from "../utils/rateLimit.js";

/** Phần yếu: chủ đề hay sai theo từng ghi chú. Tạo quiz mới cho chủ đề yếu bằng POST /notes/:id/quizzes {topics}. */
export const weakTopicsRouter = Router();

/** Số câu xếp chủ đề trong một lần bấm (AI làm từng lượt 20 câu). */
const CLASSIFY_MAX = 40;
const CLASSIFY_BATCH = 20;

/** GET /review/topics?noteId=: ghi chú nhiều câu sai nhất trước. */
weakTopicsRouter.get("/", async (req, res) => {
  const noteId = typeof req.query.noteId === "string" && req.query.noteId ? req.query.noteId : undefined;
  if (noteId && !isValidObjectId(noteId)) throw notFound("note");
  const notes = await topicStats(req.user!._id, noteId);
  const weakness = (n: (typeof notes)[number]) => n.topics.filter((t) => t.weak).reduce((sum, t) => sum + t.wrong, 0);
  notes.sort((a, b) => weakness(b) - weakness(a) || a.noteTitle.localeCompare(b.noteTitle, "vi"));
  res.json({
    data: notes.map((n) => ({
      noteId: n.noteId,
      noteTitle: n.noteTitle,
      topics: n.topics.map(({ topic, total, wrong, weak }) => ({ topic, total, wrong, weak })),
      untagged: n.untagged.length,
    })),
  });
});

/** POST /review/topics/:noteId/classify: nhờ AI xếp chủ đề cho các câu đã làm trước khi có tính năng này. */
weakTopicsRouter.post("/:noteId/classify", aiRateLimit, async (req, res) => {
  const { noteId } = req.params;
  if (typeof noteId !== "string" || !isValidObjectId(noteId)) throw notFound("note");
  const owner = req.user!._id;
  const [stats] = await topicStats(owner, noteId);
  if (!stats) throw notFound("note");

  await replyWithAi(req, res, { kind: "topics", title: stats.noteTitle, noteId }, async () => {
    const todo = stats.untagged.slice(0, CLASSIFY_MAX);
    const known = await knownTopics(owner, noteId);
    for (let i = 0; i < todo.length; i += CLASSIFY_BATCH) {
      const batch = todo.slice(i, i + CLASSIFY_BATCH);
      const topics = await classifyTopics(batch.map((q) => q.question), known);
      assertTurnActive();
      // Ghi riêng trường topic để không đè lên lần làm bài hay chỉnh sửa diễn ra trong lúc chờ AI.
      await Quiz.bulkWrite(
        batch.map((q, n) => ({
          updateOne: {
            filter: { _id: q.quizId, "questions._id": q.questionId },
            update: { $set: { "questions.$.topic": topics[n] } },
          },
        })),
      );
      for (const topic of topics) if (!known.includes(topic)) known.push(topic);
    }
    return { status: 200, data: { classified: todo.length, remaining: stats.untagged.length - todo.length } };
  });
});
