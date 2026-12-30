import { Request, Response } from "express";
import { Types } from "mongoose";
import { Course, ICourse } from "../models/Course";
import { Question } from "../models/Question";
import { User } from "../models/User";
import { stampCourse } from "../utils/stamp";

const notFound = (res: Response, what = "Course") => res.status(404).json({ success: false, message: `${what} not found` });
const bad = (res: Response, message: string) => res.status(400).json({ success: false, message });

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
/** Positive-integer query param: undefined when absent, NaN when malformed (same rule as reviews). */
function positiveInt(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  return /^[1-9]\d{0,8}$/.test(String(v)) ? Number(v) : NaN;
}

/**
 * Q&A is for the people in the course: the owner and enrolled learners. A stranger gets 404 on a
 * draft and 403 on a published course, mirroring ownershipDenial, so a hidden course is never confirmed.
 * `ownerOnly` is for answering; `learnerOnly` is for asking (the owner answers, they don't ask).
 */
async function courseFor(req: Request, res: Response, who: "member" | "owner" | "learner"): Promise<{ course: ICourse; isOwner: boolean } | null> {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  if (!course) { notFound(res); return null; }
  const me = req.user!.id;
  const isOwner = String(course.instructor) === me;
  const enrolled = course.students.some((s) => String(s) === me);
  if (who === "owner" ? isOwner : who === "learner" ? enrolled && !isOwner : isOwner || enrolled) return { course, isOwner };
  if (course.status === "draft" && !isOwner) { notFound(res); return null; }
  res.status(403).json({
    success: false,
    message: who === "owner" ? "Only the course instructor can answer questions"
      : who === "learner" ? "Enroll in this course to ask a question" : "Enroll in this course to read its questions",
  });
  return null;
}

const serialize = (q: any, course: ICourse, me: string) => ({
  _id: q._id,
  body: q.body,
  createdAt: q.createdAt,
  author: { name: q.author?.name ?? "Former learner" },
  mine: String(q.author?._id ?? q.author) === me,
  lesson: q.lesson ? { _id: q.lesson, title: course.lessons.find((l) => String(l._id) === String(q.lesson))?.title ?? "Removed lesson" } : null,
  answer: q.answer ? { text: q.answer.text, at: q.answer.at } : null,
});

export async function listQuestions(req: Request, res: Response) {
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit)) return bad(res, "Invalid page or limit");
  const ctx = await courseFor(req, res, "member");
  if (!ctx) return;
  const unanswered = req.query.unanswered === "1";
  // `mine=1` narrows to the caller's own questions (learners; for the owner it is simply empty).
  const mine = req.query.mine === "1";
  const filter = { course: ctx.course._id, ...(unanswered ? { answer: { $exists: false } } : {}), ...(mine ? { author: req.user!.id } : {}) };
  const [total, openCount, rows] = await Promise.all([
    Question.countDocuments(filter),
    Question.countDocuments({ course: ctx.course._id, answer: { $exists: false } }),
    Question.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate("author", "name"),
  ]);
  res.json({
    success: true,
    questions: rows.map((q) => serialize(q, ctx.course, req.user!.id)),
    lessons: ctx.course.lessons.map((l) => ({ _id: l._id, title: l.title })),
    isOwner: ctx.isOwner,
    unanswered: openCount,
    page, limit, total, hasMore: page * limit < total,
  });
}

export async function askQuestion(req: Request, res: Response) {
  const ctx = await courseFor(req, res, "learner");
  if (!ctx) return;
  const { body, lessonId } = req.body ?? {};
  if (typeof body !== "string" || !body.trim()) return bad(res, "Question is required");
  if (body.trim().length > 1000) return bad(res, "Question must be at most 1000 characters");
  if (lessonId !== undefined && lessonId !== null && lessonId !== "") {
    if (typeof lessonId !== "string" || !ctx.course.lessons.some((l) => String(l._id) === lessonId))
      return bad(res, "Lesson not found in this course");
  }
  const q = await Question.create({ course: ctx.course._id, author: req.user!.id, body, lesson: lessonId || undefined });
  await q.populate("author", "name");
  res.status(201).json({ success: true, question: serialize(q, ctx.course, req.user!.id) });
}

/** The asker may retract their own question; the course owner may remove any (moderation). */
export async function deleteQuestion(req: Request, res: Response) {
  const ctx = await courseFor(req, res, "member");
  if (!ctx) return;
  const q = Types.ObjectId.isValid(req.params.questionId)
    ? await Question.findOne({ _id: req.params.questionId, course: ctx.course._id })
    : null;
  if (!q) return notFound(res, "Question");
  if (!ctx.isOwner && String(q.author) !== req.user!.id)
    return res.status(403).json({ success: false, message: "You can only delete your own questions" });
  await q.deleteOne();
  res.json({ success: true });
}

/** One answer per question; PUT again to edit it. */
export async function answerQuestion(req: Request, res: Response) {
  const ctx = await courseFor(req, res, "owner");
  if (!ctx) return;
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) return bad(res, "Answer is required");
  if (text.length > 2000) return bad(res, "Answer must be at most 2000 characters");
  const q = Types.ObjectId.isValid(req.params.questionId)
    ? await Question.findOneAndUpdate({ _id: req.params.questionId, course: ctx.course._id }, { answer: { text, at: new Date() } }, { new: true }).populate("author", "name")
    : null;
  if (!q) return notFound(res, "Question");
  res.json({ success: true, question: serialize(q, ctx.course, req.user!.id) });
}

export async function deleteAnswer(req: Request, res: Response) {
  const ctx = await courseFor(req, res, "owner");
  if (!ctx) return;
  const q = Types.ObjectId.isValid(req.params.questionId)
    ? await Question.findOneAndUpdate({ _id: req.params.questionId, course: ctx.course._id }, { $unset: { answer: 1 } }, { new: true }).populate("author", "name")
    : null;
  if (!q) return notFound(res, "Question");
  res.json({ success: true, question: serialize(q, ctx.course, req.user!.id) });
}

/**
 * Instructor inbox: questions on all of the caller's own courses, newest first, each with its course.
 * Drafts are included — an owner can answer on their own draft. `unanswered` is the total waiting, regardless of the filter.
 */
export async function questionInbox(req: Request, res: Response) {
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit)) return bad(res, "Invalid page or limit");
  const courses = await Course.find({ instructor: req.user!.id }).select("title lessons");
  const ids = courses.map((c) => c._id);
  const byId = new Map(courses.map((c) => [String(c._id), c]));
  const filter = { course: { $in: ids }, ...(req.query.unanswered === "1" ? { answer: { $exists: false } } : {}) };
  const [total, unanswered, rows] = await Promise.all([
    Question.countDocuments(filter),
    Question.countDocuments({ course: { $in: ids }, answer: { $exists: false } }),
    Question.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate("author", "name"),
  ]);
  res.json({
    success: true,
    questions: rows.map((q) => {
      const c = byId.get(String(q.course))!;
      return { ...serialize(q, c, req.user!.id), course: { _id: c._id, title: c.title } };
    }),
    unanswered, page, limit, total, hasMore: page * limit < total,
  });
}

/** Unanswered question counts per course the caller owns, as `{ [courseId]: n }` (zeros omitted). */
export async function openQuestionCounts(req: Request, res: Response) {
  const ids = (await Course.find({ instructor: req.user!.id }).select("_id")).map((c) => c._id);
  const rows = await Question.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { course: { $in: ids }, answer: { $exists: false } } },
    { $group: { _id: "$course", n: { $sum: 1 } } },
  ]);
  res.json({ success: true, open: Object.fromEntries(rows.map((r) => [String(r._id), r.n])) });
}

/**
 * How many of the caller's own questions got an answer since they last opened that course's Q&A,
 * as `{ [courseId]: n }`. Opening the page stamps `questionsSeen` (markQuestionsSeen), which clears it.
 */
export async function answeredQuestionCounts(req: Request, res: Response) {
  const user = await User.findById(req.user!.id).select("questionsSeen");
  const rows = await Question.aggregate<{ _id: Types.ObjectId; at: Date[] }>([
    { $match: { author: new Types.ObjectId(req.user!.id), "answer.at": { $exists: true } } },
    { $group: { _id: "$course", at: { $push: "$answer.at" } } },
  ]);
  const answered: Record<string, number> = {};
  for (const r of rows) {
    const seen = user?.questionsSeen?.find((e) => String(e.course) === String(r._id))?.at.getTime() ?? 0;
    const n = r.at.filter((d) => d.getTime() > seen).length;
    if (n > 0) answered[String(r._id)] = n;
  }
  res.json({ success: true, answered });
}

export async function markQuestionsSeen(req: Request, res: Response) {
  const ctx = await courseFor(req, res, "member");
  if (!ctx) return;
  await stampCourse(req.user!.id, "questionsSeen", ctx.course._id);
  res.json({ success: true });
}
