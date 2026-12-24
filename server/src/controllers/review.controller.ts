import { Request, Response } from "express";
import { Types } from "mongoose";
import { Course, ICourse } from "../models/Course";
import { Review } from "../models/Review";

const notFound = (res: Response) => res.status(404).json({ success: false, message: "Course not found" });

/** Reviews are public, so only published courses have them (draft → 404 like everywhere else). */
async function publishedCourse(id: string): Promise<ICourse | null> {
  const course = Types.ObjectId.isValid(id) ? await Course.findById(id) : null;
  return course && course.status === "published" ? course : null;
}

async function summary(courseId: Types.ObjectId) {
  const [agg] = await Review.aggregate([
    { $match: { course: courseId } },
    { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  return { average: agg ? Math.round(agg.avg * 10) / 10 : 0, count: agg?.count ?? 0 };
}

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
/** Positive-integer query param: undefined when absent, NaN when malformed (same rule as listCourses). */
function positiveInt(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  return /^[1-9]\d{0,8}$/.test(String(v)) ? Number(v) : NaN;
}

const serialize = (r: any) => ({
  _id: r._id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, updatedAt: r.updatedAt,
  user: { _id: r.user._id, name: r.user.name },
  reply: r.reply?.text ? { text: r.reply.text, at: r.reply.at } : null,
});

export async function listReviews(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit))
    return res.status(400).json({ success: false, message: "Invalid page or limit" });
  const sum = await summary(course._id);
  const reviews = await Review.find({ course: course._id })
    .sort({ updatedAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate("user", "name");
  // Looked up on its own so the caller's review is found even when it sits on a later page.
  const mine = req.user ? await Review.findOne({ course: course._id, user: req.user.id }).populate("user", "name") : null;
  res.json({
    success: true,
    ...sum,
    reviews: reviews.map(serialize),
    page, limit, hasMore: page * limit < sum.count,
    mine: mine ? serialize(mine) : null,
  });
}

/** Create-or-update the caller's review. Only enrolled learners may review; owners cannot be enrolled. */
export async function upsertReview(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  if (!course.students.some((s) => String(s) === req.user!.id))
    return res.status(403).json({ success: false, message: "Enroll in this course to review it" });

  const { rating, comment } = req.body ?? {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5" });
  if (comment !== undefined && typeof comment !== "string")
    return res.status(400).json({ success: false, message: "Comment must be text" });
  if ((comment ?? "").length > 1000)
    return res.status(400).json({ success: false, message: "Comment must be at most 1000 characters" });

  const review = await Review.findOneAndUpdate(
    { course: course._id, user: req.user!.id },
    { $set: { rating, comment: (comment ?? "").trim() } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
  ).populate("user", "name");
  res.json({ success: true, review: serialize(review), ...(await summary(course._id)) });
}

export async function deleteReview(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  await Review.deleteOne({ course: course._id, user: req.user!.id });
  res.json({ success: true, ...(await summary(course._id)) });
}

/**
 * Owner-only: set or replace the single reply under a review. A non-owner gets 403 —
 * the course is already known to be published here, so there is nothing to hide.
 */
export async function replyToReview(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  if (String(course.instructor) !== req.user!.id)
    return res.status(403).json({ success: false, message: "Only the course instructor can reply to reviews" });
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim())
    return res.status(400).json({ success: false, message: "Reply text is required" });
  if (text.trim().length > 1000)
    return res.status(400).json({ success: false, message: "Reply must be at most 1000 characters" });
  const review = Types.ObjectId.isValid(req.params.reviewId)
    ? await Review.findOneAndUpdate(
        { _id: req.params.reviewId, course: course._id },
        { $set: { reply: { text: text.trim(), at: new Date() } } },
        { new: true, runValidators: true }
      ).populate("user", "name")
    : null;
  if (!review) return res.status(404).json({ success: false, message: "Review not found" });
  res.json({ success: true, review: serialize(review) });
}

export async function deleteReply(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  if (String(course.instructor) !== req.user!.id)
    return res.status(403).json({ success: false, message: "Only the course instructor can reply to reviews" });
  const review = Types.ObjectId.isValid(req.params.reviewId)
    ? await Review.findOneAndUpdate({ _id: req.params.reviewId, course: course._id }, { $unset: { reply: 1 } }, { new: true }).populate("user", "name")
    : null;
  if (!review) return res.status(404).json({ success: false, message: "Review not found" });
  res.json({ success: true, review: serialize(review) });
}

/**
 * Instructor inbox: reviews across all of the caller's published courses, newest first.
 * `filter=needs-reply` keeps only reviews with no reply yet. `needsReply` is the unfiltered
 * unreplied count so the UI can show it next to the filter.
 */
export async function reviewInbox(req: Request, res: Response) {
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  const filter = req.query.filter;
  if (Number.isNaN(page) || Number.isNaN(limit) || (filter !== undefined && filter !== "" && filter !== "needs-reply"))
    return res.status(400).json({ success: false, message: "Invalid page, limit or filter" });
  const courses = await Course.find({ instructor: req.user!.id, status: "published" }).select("title");
  const titles = new Map(courses.map((c) => [String(c._id), c.title]));
  const base = { course: { $in: courses.map((c) => c._id) } };
  const match = filter === "needs-reply" ? { ...base, "reply.text": { $exists: false } } : base;
  const [total, needsReply, rows] = await Promise.all([
    Review.countDocuments(match),
    Review.countDocuments({ ...base, "reply.text": { $exists: false } }),
    Review.find(match).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate("user", "name"),
  ]);
  res.json({
    success: true,
    reviews: rows.map((r) => ({ ...serialize(r), course: { _id: r.course, title: titles.get(String(r.course)) ?? "" } })),
    page, limit, total, needsReply, hasMore: page * limit < total,
  });
}
