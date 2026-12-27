import { Request, Response } from "express";
import { Types } from "mongoose";
import { Course } from "../models/Course";
import { Review } from "../models/Review";
import { User } from "../models/User";

/**
 * Public instructor profile. Exposes only the name, join date and aggregates
 * over PUBLISHED courses — never the email, and drafts never count, so the
 * numbers cannot hint at unpublished work. The course list itself comes from
 * the catalog endpoint (`GET /courses?instructor=`), which already pages.
 * A learner id answers 404 like an unknown id, so ids can't be probed for roles.
 */
export async function getInstructorProfile(req: Request, res: Response) {
  const notFound = () => res.status(404).json({ success: false, message: "Instructor not found" });
  if (!Types.ObjectId.isValid(req.params.id)) return notFound();
  const user = await User.findOne({ _id: req.params.id, role: "instructor" }).select("name createdAt");
  if (!user) return notFound();

  const courses = await Course.find({ instructor: user._id, status: "published" }).select("students");
  const learners = new Set(courses.flatMap((c) => c.students.map(String)));
  const [stats] = await Review.aggregate<{ count: number; avg: number }>([
    { $match: { course: { $in: courses.map((c) => c._id) } } },
    { $group: { _id: null, count: { $sum: 1 }, avg: { $avg: "$rating" } } },
  ]);
  res.json({
    success: true,
    instructor: {
      _id: user._id,
      name: user.name,
      joinedAt: user.createdAt,
      courses: courses.length,
      students: learners.size,
      reviews: stats?.count ?? 0,
      averageRating: stats ? Math.round(stats.avg * 10) / 10 : null,
    },
  });
}
