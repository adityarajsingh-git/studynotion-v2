import { Request, Response } from "express";
import { Types } from "mongoose";
import { enrolledCourseOr, escapeRegex } from "./course.controller";
import { Note } from "../models/Note";
import { Course } from "../models/Course";

const MAX_LEN = 5000;

/**
 * Notes are private to their author and only exist for enrolled learners
 * (`enrolledCourseOr` gives the same 404/403 rules as progress). Owners
 * previewing their own course are not enrolled, so they get 403 — the client
 * hides the notes panel for them.
 */
async function lessonOr(req: Request, res: Response) {
  const course = await enrolledCourseOr(req, res);
  if (!course) return null;
  const lesson = Types.ObjectId.isValid(req.params.lessonId)
    ? course.lessons.find((l) => String(l._id) === req.params.lessonId)
    : undefined;
  if (!lesson) {
    res.status(404).json({ success: false, message: "Lesson not found" });
    return null;
  }
  return { course, lesson };
}

const serialize = (n: { lesson: unknown; text: string; updatedAt: Date }) =>
  ({ lessonId: String(n.lesson), text: n.text, updatedAt: n.updatedAt });

/** The caller's note on one lesson; `note: null` when they haven't written one. */
export async function getNote(req: Request, res: Response) {
  const hit = await lessonOr(req, res);
  if (!hit) return;
  const note = await Note.findOne({ user: req.user!.id, lesson: hit.lesson._id });
  res.json({ success: true, note: note ? serialize(note) : null });
}

/** Create-or-replace (upsert), so saving twice or from two tabs never conflicts. */
export async function saveNote(req: Request, res: Response) {
  const hit = await lessonOr(req, res);
  if (!hit) return;
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim())
    return res.status(400).json({ success: false, message: "Note text is required" });
  if (text.trim().length > MAX_LEN)
    return res.status(400).json({ success: false, message: `Note must be at most ${MAX_LEN} characters` });
  const note = await Note.findOneAndUpdate(
    { user: req.user!.id, lesson: hit.lesson._id },
    { $set: { text: text.trim(), course: hit.course._id } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.json({ success: true, note: serialize(note!) });
}

/** Idempotent: deleting a note that doesn't exist is still a success. */
export async function deleteNote(req: Request, res: Response) {
  const hit = await lessonOr(req, res);
  if (!hit) return;
  await Note.deleteOne({ user: req.user!.id, lesson: hit.lesson._id });
  res.json({ success: true });
}

/**
 * All of the caller's notes in a course, in lesson order, each with its lesson
 * title. Notes whose lesson no longer exists are skipped (deleteLesson also
 * removes them, this covers anything that slipped through).
 */
export async function listNotes(req: Request, res: Response) {
  const course = await enrolledCourseOr(req, res);
  if (!course) return;
  const notes = await Note.find({ user: req.user!.id, course: course._id });
  const byLesson = new Map(notes.map((n) => [String(n.lesson), n]));
  const items = course.lessons.flatMap((l) => {
    const n = byLesson.get(String(l._id));
    return n ? [{ ...serialize(n), lessonTitle: l.title }] : [];
  });
  res.json({ success: true, notes: items });
}

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
/** Positive-integer query param: undefined when absent, NaN when malformed (same rule as reviews). */
function positiveInt(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  return /^[1-9]\d{0,8}$/.test(String(v)) ? Number(v) : NaN;
}
const SORTS = ["newest", "oldest", "course"] as const;

/**
 * Search the caller's notes across every course they are currently enrolled in
 * (published only, so each result's player link works). `q` is a
 * case-insensitive substring; empty/missing lists the most recently edited.
 * `course` narrows to one course (an id the caller isn't enrolled in simply
 * yields nothing); `sort` is newest (default) | oldest | course (course title,
 * then lesson order). The response also lists the enrolled courses so the
 * client can fill its filter without a second request.
 * Paged with `page` / `limit` (default 20, max 50); the response carries `total` and `hasMore`.
 * ponytail: regex scan over ALL the user's matching notes (indexed by user), sliced in
 * memory after the lesson-exists filter and the course sort, so totals and ordering are
 * exact; move paging into the query / add a text index if people write many thousands.
 */
export async function searchNotes(req: Request, res: Response) {
  const bad = (message: string) => res.status(400).json({ success: false, message });
  const { q: rawQ, course: rawCourse, sort: rawSort } = req.query;
  if ([rawQ, rawCourse, rawSort].some((v) => v !== undefined && typeof v !== "string"))
    return bad("q, course and sort must be strings");
  const q = ((rawQ as string | undefined) ?? "").trim();
  if (q.length > 100) return bad("q must be at most 100 characters");
  const sort = ((rawSort as string | undefined) || "newest") as (typeof SORTS)[number];
  if (!SORTS.includes(sort)) return bad(`sort must be one of ${SORTS.join(", ")}`);
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? PAGE_SIZE, MAX_PAGE_SIZE);
  if (Number.isNaN(page) || Number.isNaN(limit)) return bad("page and limit must be positive whole numbers");
  const courseId = (rawCourse as string | undefined) || "";
  if (courseId && !Types.ObjectId.isValid(courseId)) return bad("course must be a valid id");

  const courses = await Course.find({ students: req.user!.id, status: "published" }).select("title lessons");
  const byId = new Map(courses.map((c) => [String(c._id), c]));
  const scope = courseId ? (byId.has(courseId) ? [courseId] : []) : [...byId.keys()];
  const notes = await Note.find({
    user: req.user!.id,
    course: { $in: scope },
    ...(q && { text: { $regex: escapeRegex(q), $options: "i" } }),
  }).sort({ updatedAt: sort === "oldest" ? 1 : -1, _id: sort === "oldest" ? 1 : -1 });
  const results = notes.flatMap((n) => {
    const course = byId.get(String(n.course));
    const idx = course ? course.lessons.findIndex((l) => String(l._id) === String(n.lesson)) : -1;
    return course && idx >= 0
      ? [{ order: idx, item: { ...serialize(n), courseId: String(course._id), courseTitle: course.title, lessonTitle: course.lessons[idx].title } }]
      : [];
  });
  if (sort === "course")
    results.sort((a, b) => a.item.courseTitle.localeCompare(b.item.courseTitle) || a.order - b.order);
  res.json({
    success: true,
    notes: results.slice((page - 1) * limit, page * limit).map((r) => r.item),
    page, limit, total: results.length, hasMore: page * limit < results.length,
    courses: courses.map((c) => ({ _id: String(c._id), title: c.title })).sort((a, b) => a.title.localeCompare(b.title)),
  });
}
