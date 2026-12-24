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

const SEARCH_CAP = 100;

/**
 * Search the caller's notes across every course they are currently enrolled in
 * (published only, so each result's player link works). `q` is a
 * case-insensitive substring; empty/missing lists the most recently edited.
 * ponytail: regex scan over the user's own notes (indexed by user), capped at
 * SEARCH_CAP with no paging; add a text index / paging if people write thousands.
 */
export async function searchNotes(req: Request, res: Response) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (req.query.q !== undefined && typeof req.query.q !== "string")
    return res.status(400).json({ success: false, message: "q must be a string" });
  if (q.length > 100) return res.status(400).json({ success: false, message: "q must be at most 100 characters" });
  const courses = await Course.find({ students: req.user!.id, status: "published" }).select("title lessons");
  const byId = new Map(courses.map((c) => [String(c._id), c]));
  const notes = await Note.find({
    user: req.user!.id,
    course: { $in: [...byId.keys()] },
    ...(q && { text: { $regex: escapeRegex(q), $options: "i" } }),
  }).sort({ updatedAt: -1, _id: -1 }).limit(SEARCH_CAP);
  const results = notes.flatMap((n) => {
    const course = byId.get(String(n.course));
    const lesson = course?.lessons.find((l) => String(l._id) === String(n.lesson));
    return course && lesson
      ? [{ ...serialize(n), courseId: String(course._id), courseTitle: course.title, lessonTitle: lesson.title }]
      : [];
  });
  res.json({ success: true, notes: results, capped: notes.length === SEARCH_CAP });
}
