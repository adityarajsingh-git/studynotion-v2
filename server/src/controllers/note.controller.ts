import { Request, Response } from "express";
import { Types } from "mongoose";
import { enrolledCourseOr } from "./course.controller";
import { Note } from "../models/Note";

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
