import { Request, Response } from "express";
import { Types } from "mongoose";
import { Course, ICourse } from "../models/Course";
import { Announcement } from "../models/Announcement";
import { User } from "../models/User";
import { stampCourse } from "../utils/stamp";

const notFound = (res: Response, what = "Course") => res.status(404).json({ success: false, message: `${what} not found` });

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
/** Positive-integer query param: undefined when absent, NaN when malformed (same rule as reviews). */
function positiveInt(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  return /^[1-9]\d{0,8}$/.test(String(v)) ? Number(v) : NaN;
}

const serialize = (a: any) => ({ _id: a._id, title: a.title, body: a.body, createdAt: a.createdAt });

/**
 * Announcements are for the people in the course: the owner and enrolled learners.
 * A stranger gets 404 on a draft and 403 on a published course, mirroring ownershipDenial,
 * so a hidden course's existence is never confirmed.
 */
async function courseFor(req: Request, res: Response, ownerOnly: boolean): Promise<ICourse | null> {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  if (!course) { notFound(res); return null; }
  const me = req.user!.id;
  const isOwner = String(course.instructor) === me;
  const isMember = isOwner || (!ownerOnly && course.students.some((s) => String(s) === me));
  if (isMember) return course;
  if (course.status === "draft") { notFound(res); return null; }
  res.status(403).json({
    success: false,
    message: ownerOnly ? "Only the course instructor can post announcements" : "Enroll in this course to read its announcements",
  });
  return null;
}

export async function listAnnouncements(req: Request, res: Response) {
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit))
    return res.status(400).json({ success: false, message: "Invalid page or limit" });
  const course = await courseFor(req, res, false);
  if (!course) return;
  const [total, rows] = await Promise.all([
    Announcement.countDocuments({ course: course._id }),
    Announcement.find({ course: course._id }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
  ]);
  res.json({ success: true, announcements: rows.map(serialize), page, limit, total, hasMore: page * limit < total });
}

export async function createAnnouncement(req: Request, res: Response) {
  const course = await courseFor(req, res, true);
  if (!course) return;
  const { title, body } = req.body ?? {};
  if (typeof title !== "string" || !title.trim())
    return res.status(400).json({ success: false, message: "Title is required" });
  if (typeof body !== "string" || !body.trim())
    return res.status(400).json({ success: false, message: "Message is required" });
  if (title.trim().length > 100)
    return res.status(400).json({ success: false, message: "Title must be at most 100 characters" });
  if (body.trim().length > 2000)
    return res.status(400).json({ success: false, message: "Message must be at most 2000 characters" });
  const a = await Announcement.create({ course: course._id, title, body });
  res.status(201).json({ success: true, announcement: serialize(a) });
}

export async function deleteAnnouncement(req: Request, res: Response) {
  const course = await courseFor(req, res, true);
  if (!course) return;
  const gone = Types.ObjectId.isValid(req.params.announcementId)
    ? await Announcement.findOneAndDelete({ _id: req.params.announcementId, course: course._id })
    : null;
  if (!gone) return notFound(res, "Announcement");
  res.json({ success: true });
}

/** Marks a course's announcements as read for the caller (clears its unread badge). */
export async function markAnnouncementsSeen(req: Request, res: Response) {
  const course = await courseFor(req, res, false);
  if (!course) return;
  await stampCourse(req.user!.id, "announcementsSeen", course._id);
  res.json({ success: true });
}

/**
 * Unread announcement counts for the caller's enrolled published courses, as `{ [courseId]: n }`
 * (zero counts omitted). "Unread" = posted after the later of when the learner last opened the
 * course's announcements and when they enrolled, so a new learner gets no backlog badge.
 */
export async function unreadAnnouncements(req: Request, res: Response) {
  const user = await User.findById(req.user!.id).select("enrolledCourses enrollments announcementsSeen");
  const courses = await Course.find({ _id: { $in: user?.enrolledCourses ?? [] }, status: "published" }).select("_id");
  const stamp = (list: { course: Types.ObjectId; at: Date }[] | undefined, id: unknown) =>
    list?.find((e) => String(e.course) === String(id))?.at.getTime() ?? 0;
  const entries = await Promise.all(courses.map(async (c) => {
    const since = new Date(Math.max(stamp(user?.announcementsSeen, c._id), stamp(user?.enrollments, c._id)));
    return [String(c._id), await Announcement.countDocuments({ course: c._id, createdAt: { $gt: since } })] as const;
  }));
  res.json({ success: true, unread: Object.fromEntries(entries.filter(([, n]) => n > 0)) });
}
