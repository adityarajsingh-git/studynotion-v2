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

type Stamps = { course: Types.ObjectId; at: Date }[] | undefined;
const stampAt = (list: Stamps, id: unknown) => list?.find((e) => String(e.course) === String(id))?.at.getTime() ?? 0;

/** "Unread" = posted after the later of when the learner last opened the course's announcements and when they enrolled. */
async function unreadContext(userId: string) {
  const user = await User.findById(userId).select("enrolledCourses enrollments announcementsSeen");
  const courses = await Course.find({ _id: { $in: user?.enrolledCourses ?? [] }, status: "published" }).select("_id title");
  const since = (id: unknown) => new Date(Math.max(stampAt(user?.announcementsSeen, id), stampAt(user?.enrollments, id)));
  return { courses, since };
}

/**
 * Unread announcement counts for the caller's enrolled published courses, as `{ [courseId]: n }`
 * (zero counts omitted). A new learner gets no backlog badge because enrolment is the floor.
 */
export async function unreadAnnouncements(req: Request, res: Response) {
  const { courses, since } = await unreadContext(req.user!.id);
  const entries = await Promise.all(courses.map(async (c) =>
    [String(c._id), await Announcement.countDocuments({ course: c._id, createdAt: { $gt: since(c._id) } })] as const));
  res.json({ success: true, unread: Object.fromEntries(entries.filter(([, n]) => n > 0)) });
}

/**
 * Announcements from every enrolled published course, newest first, each with its course and an
 * `unread` flag (same rule as the badge). Read-only with respect to the seen stamp: glancing at the
 * feed must not hide announcements the learner never opened in their course.
 */
export async function announcementFeed(req: Request, res: Response) {
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit))
    return res.status(400).json({ success: false, message: "Invalid page or limit" });
  const { courses, since } = await unreadContext(req.user!.id);
  const ids = courses.map((c) => c._id);
  const [total, rows] = await Promise.all([
    Announcement.countDocuments({ course: { $in: ids } }),
    Announcement.find({ course: { $in: ids } }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
  ]);
  const title = new Map(courses.map((c) => [String(c._id), c.title]));
  res.json({
    success: true,
    announcements: rows.map((a) => ({
      ...serialize(a),
      course: { _id: a.course, title: title.get(String(a.course)) ?? "" },
      unread: a.createdAt > since(a.course),
    })),
    page, limit, total, hasMore: page * limit < total,
  });
}
