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

const serialize = (r: any) => ({
  _id: r._id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, updatedAt: r.updatedAt,
  user: { _id: r.user._id, name: r.user.name },
});

export async function listReviews(req: Request, res: Response) {
  const course = await publishedCourse(req.params.id);
  if (!course) return notFound(res);
  const reviews = await Review.find({ course: course._id }).sort({ updatedAt: -1 }).limit(50).populate("user", "name");
  const mine = req.user && reviews.find((r) => String((r.user as any)._id) === req.user!.id);
  res.json({
    success: true,
    ...(await summary(course._id)),
    reviews: reviews.map(serialize),
    // Lets the client prefill the form without scanning the (capped) list.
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
