import { Request, Response } from "express";
import { HydratedDocument, Types } from "mongoose";
import { Category } from "../models/Category";
import { Course, ICourse, ILesson } from "../models/Course";
import { User } from "../models/User";
import { Review } from "../models/Review";
import { Question } from "../models/Question";
import { Announcement } from "../models/Announcement";
import { Note } from "../models/Note";
import { stampCourse } from "../utils/stamp";

// User-supplied search text is fed into a MongoDB $regex below. Escaping the
// regex metacharacters turns the input into a literal substring match — this
// keeps results intuitive AND prevents ReDoS: a term like "(a+)+$" would
// otherwise compile to a catastrophic-backtracking pattern that pins the event
// loop and takes the whole server down.
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The single course shape the API hands to clients. It deliberately DROPS the
 * `students` array — the raw list of enrolled-user ObjectIds — and exposes only
 * its size as `studentCount`. Serializing that array leaked the identity of
 * every enrolled user to any anonymous caller (and listCourses fanned it out
 * across the whole catalog in one request). Every course-returning endpoint
 * funnels through here, so a new handler can't reintroduce the leak by shaping
 * its own response — the same discipline serializeUser() enforces for auth.
 */
function serializeCourse(course: ICourse, { lessonContent = false } = {}) {
  const { students, lessons, ...rest } = course.toObject();
  return {
    ...rest,
    // Lesson bodies are the paid part of a course: they leave the server only
    // through the owner's getCourse or the gated lesson endpoint, never the
    // public catalog/course payloads.
    lessons: (lessons ?? []).map(({ content, ...l }: ILesson) => (lessonContent ? { ...l, content } : l)),
    studentCount: Array.isArray(students) ? students.length : 0,
  };
}

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;

/** Parses a positive-integer query param; undefined when absent, NaN when malformed. */
function positiveInt(v: unknown): number | undefined {
  if (v === undefined || v === "") return undefined;
  return /^[1-9]\d{0,8}$/.test(String(v)) ? Number(v) : NaN;
}

export async function listCourses(req: Request, res: Response) {
  const { category, search } = req.query;
  const page = positiveInt(req.query.page) ?? 1;
  // Capped so one request can't pull the whole catalog back through the limit knob.
  const limit = Math.min(positiveInt(req.query.limit) ?? DEFAULT_LIMIT, MAX_LIMIT);
  if (Number.isNaN(page) || Number.isNaN(limit))
    return res.status(400).json({ success: false, message: "Invalid page or limit" });
  // The public catalog only ever shows published courses. Drafts are the
  // instructor's private work-in-progress — they're reachable solely through
  // getCourse, which gates per-course access to the owning instructor.
  const filter: Record<string, unknown> = { status: "published" };

  if (category) {
    if (!Types.ObjectId.isValid(String(category)))
      return res.status(400).json({ success: false, message: "Invalid category filter" });
    filter.category = category;
  }
  if (search) filter.title = { $regex: escapeRegex(String(search)), $options: "i" };

  // `instructor` + `exclude` power "More from this instructor" on the course page.
  // Both only narrow the already-published filter, so drafts stay unreachable.
  const { instructor, exclude } = req.query;
  if (instructor !== undefined && instructor !== "") {
    if (!Types.ObjectId.isValid(String(instructor)))
      return res.status(400).json({ success: false, message: "Invalid instructor filter" });
    filter.instructor = String(instructor);
  }
  if (exclude !== undefined && exclude !== "") {
    if (!Types.ObjectId.isValid(String(exclude)))
      return res.status(400).json({ success: false, message: "Invalid exclude filter" });
    filter._id = { $ne: String(exclude) };
  }

  // Price filter: `price=free|paid`, plus optional `minPrice` / `maxPrice` bounds (whole rupees).
  const priceMode = req.query.price === undefined || req.query.price === "" ? "" : String(req.query.price);
  if (priceMode !== "" && priceMode !== "free" && priceMode !== "paid")
    return res.status(400).json({ success: false, message: "Invalid price filter" });
  const maxPrice = req.query.maxPrice === undefined || req.query.maxPrice === ""
    ? undefined
    : /^\d{1,9}$/.test(String(req.query.maxPrice)) ? Number(req.query.maxPrice) : NaN;
  if (Number.isNaN(maxPrice))
    return res.status(400).json({ success: false, message: "Invalid maxPrice" });
  const minPrice = req.query.minPrice === undefined || req.query.minPrice === ""
    ? undefined
    : /^\d{1,9}$/.test(String(req.query.minPrice)) ? Number(req.query.minPrice) : NaN;
  if (Number.isNaN(minPrice))
    return res.status(400).json({ success: false, message: "Invalid minPrice" });
  const priceRange: Record<string, number> = {};
  if (priceMode === "free") priceRange.$lte = 0;
  if (priceMode === "paid") priceRange.$gt = 0;
  if (maxPrice !== undefined) priceRange.$lte = Math.min(maxPrice, priceRange.$lte ?? maxPrice);
  if (minPrice !== undefined) priceRange.$gte = minPrice; // min > max simply matches nothing
  if (Object.keys(priceRange).length) filter.price = priceRange;

  const sort = req.query.sort === undefined || req.query.sort === "" ? "newest" : String(req.query.sort);
  if (sort !== "newest" && sort !== "rating")
    return res.status(400).json({ success: false, message: "Invalid sort" });

  // _id is the tiebreaker: courses created in the same millisecond would
  // otherwise have no stable order, and a page boundary could repeat or skip one.
  let total: number;
  let courses: HydratedDocument<ICourse>[];
  if (sort === "rating") {
    // ponytail: ranks the whole filtered set in memory (ids + one grouped query);
    // fine for a small catalog, move to a $lookup pipeline if it grows large.
    const all = await Course.find(filter).select("_id createdAt").sort({ createdAt: -1, _id: -1 });
    const avgs = await Review.aggregate([
      { $match: { course: { $in: all.map((c) => c._id) } } },
      { $group: { _id: "$course", avg: { $avg: "$rating" } } },
    ]);
    const avgOf = new Map(avgs.map((r) => [String(r._id), r.avg as number]));
    // Unreviewed courses rank last; the newest-first input order is the stable tiebreaker.
    const ranked = [...all].sort((a, b) => (avgOf.get(String(b._id)) ?? 0) - (avgOf.get(String(a._id)) ?? 0));
    total = ranked.length;
    const pageIds = ranked.slice((page - 1) * limit, page * limit).map((c) => c._id);
    const docs = await Course.find({ _id: { $in: pageIds } }).populate("instructor", "name").populate("category", "name");
    const byId = new Map(docs.map((c) => [String(c._id), c]));
    courses = pageIds.map((id) => byId.get(String(id))).filter((c): c is HydratedDocument<ICourse> => !!c);
  } else {
    [total, courses] = await Promise.all([
      Course.countDocuments(filter),
      Course.find(filter)
        .populate("instructor", "name")
        .populate("category", "name")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
    ]);
  }
  // One grouped query for the whole page (not one per card) feeds the rating badge.
  const ids = courses.map((c) => c._id);
  const ratings = await Review.aggregate([
    { $match: { course: { $in: ids } } },
    { $group: { _id: "$course", avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  const byCourse = new Map(ratings.map((r) => [String(r._id), r]));
  res.json({
    success: true,
    courses: courses.map((c) => {
      const r = byCourse.get(String(c._id));
      return { ...serializeCourse(c), rating: { average: r ? Math.round(r.avg * 10) / 10 : 0, count: r?.count ?? 0 } };
    }),
    page, limit, total,
    hasMore: page * limit < total,
  });
}

/**
 * The instructor's own dashboard list. Unlike the public catalog this includes
 * drafts — they're the caller's own work-in-progress, so there's nothing to
 * hide — but it NEVER widens beyond `instructor: req.user.id`. The ownership
 * filter lives in the query itself (not a post-fetch check) so another
 * instructor's courses can't even be fetched, let alone leak through a
 * serialization slip.
 */
export async function getMyCourses(req: Request, res: Response) {
  const courses = await Course.find({ instructor: req.user!.id })
    .populate("instructor", "name")
    .populate("category", "name")
    .sort("-createdAt");
  res.json({ success: true, courses: courses.map((c) => serializeCourse(c)) });
}

/**
 * Instructor dashboard strip: course counts, distinct learners across all own
 * courses, and review stats. Reviews only count on published courses (the same
 * scope as the review inbox), so `needsReply` matches the inbox badge.
 */
export async function getOverview(req: Request, res: Response) {
  const courses = await Course.find({ instructor: req.user!.id }).select("status students");
  const published = courses.filter((c) => c.status === "published");
  const learners = new Set(courses.flatMap((c) => c.students.map(String)));
  const [stats] = await Review.aggregate<{ count: number; avg: number; unreplied: number }>([
    { $match: { course: { $in: published.map((c) => c._id) } } },
    { $group: {
      _id: null, count: { $sum: 1 }, avg: { $avg: "$rating" },
      unreplied: { $sum: { $cond: [{ $ifNull: ["$reply.text", false] }, 0, 1] } },
    } },
  ]);
  res.json({
    success: true,
    overview: {
      courses: { total: courses.length, published: published.length, draft: courses.length - published.length },
      students: learners.size,
      reviews: stats?.count ?? 0,
      averageRating: stats ? Math.round(stats.avg * 10) / 10 : null,
      needsReply: stats?.unreplied ?? 0,
    },
  });
}

export async function getCourse(req: Request, res: Response) {
  // A non-ObjectId can never match a document, so treat it as "not found"
  // rather than letting Mongoose raise a CastError.
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });

  const course = await Course.findById(req.params.id)
    .populate("instructor", "name")
    .populate("category", "name");
  if (!course) return res.status(404).json({ success: false, message: "Course not found" });

  // A draft is visible ONLY to its own instructor (the route runs optionalAuth,
  // so req.user is set when a valid token came along). Everyone else gets the
  // same 404 as a nonexistent id — a 403 would confirm to anyone probing ids
  // that a hidden course exists.
  if (course.status !== "published") {
    // `instructor` is populated above, so the ObjectId lives at `_id`.
    const owner = course.instructor as unknown as { _id?: unknown } | null;
    const ownerId = owner?._id ? String(owner._id) : null;
    if (!req.user || !ownerId || req.user.id !== ownerId)
      return res.status(404).json({ success: false, message: "Course not found" });
  }

  const owner = course.instructor as unknown as { _id?: unknown } | null;
  const isOwner = !!req.user && !!owner?._id && String(owner._id) === req.user.id;
  res.json({ success: true, course: serializeCourse(course, { lessonContent: isOwner }) });
}

/**
 * `category` is an ObjectId ref, and Mongoose will happily store a dangling
 * one — populate() then yields null and the UI shows an empty category badge.
 * listCourses already validates its filter this way; both write paths must do
 * the same before a course can be bound to a category that doesn't exist.
 * Malformed strings and valid-but-nonexistent ids are the same client error.
 */
async function categoryMissing(id: unknown): Promise<boolean> {
  return !Types.ObjectId.isValid(String(id)) || !(await Category.exists({ _id: id }));
}

export async function createCourse(req: Request, res: Response) {
  const { title, description, category, price, thumbnailColor, lessons } = req.body ?? {};
  if (!title || !description || !category || price === undefined)
    return res.status(400).json({ success: false, message: "title, description, category and price are required" });

  if (await categoryMissing(category))
    return res.status(400).json({ success: false, message: "Category not found" });

  const course = await Course.create({
    title, description, category,
    price: Number(price),
    thumbnailColor: thumbnailColor || "#d9a54f",
    lessons: Array.isArray(lessons) ? lessons : [],
    instructor: req.user!.id,
  });
  res.status(201).json({ success: true, course: serializeCourse(course) });
}

/**
 * Copies a course the caller owns into a new draft. Deliberately copies only
 * authored content (title, description, category, price, thumbnail, lessons) —
 * never students, reviews or status, so the copy starts as clean private work.
 * Same ownership gate as update/delete (draft → 404, published → 403).
 */
export async function duplicateCourse(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });

  const src = await Course.findById(req.params.id);
  if (!src) return res.status(404).json({ success: false, message: "Course not found" });

  const denial = ownershipDenial(src, req.user!.id);
  if (denial === 404) return res.status(404).json({ success: false, message: "Course not found" });
  if (denial === 403) return res.status(403).json({ success: false, message: "You do not own this course" });

  const suffix = " (copy)";
  const copy = await Course.create({
    // Title is capped at 120; trim the original so the suffix always fits.
    title: src.title.slice(0, 120 - suffix.length) + suffix,
    description: src.description,
    category: src.category,
    price: src.price,
    thumbnailColor: src.thumbnailColor,
    lessons: src.lessons.map((l) => ({ title: l.title, durationMin: l.durationMin, content: l.content })),
    instructor: req.user!.id,
    status: "draft",
  });
  res.status(201).json({ success: true, course: serializeCourse(copy) });
}

/**
 * The fields a PATCH is allowed to touch — a whitelist, so everything else in
 * req.body is silently ignored (REST convention: unknown members are not an
 * error). Piping req.body straight into an update would be mass assignment:
 * PATCH { instructor: "<attacker-id>" } would steal the course outright, and
 * PATCH { students: [...] } would forge enrollments without touching the
 * enroll endpoint. `lessons` stays blocked until the course-builder roadmap
 * item lands; `_id`/`createdAt`/`updatedAt` are Mongoose's to manage.
 *
 * `status` IS updatable on purpose — flipping it between "draft" and
 * "published" is the publish/unpublish flow.
 */
const UPDATABLE_FIELDS = ["title", "description", "category", "price", "thumbnailColor", "status"] as const;

/**
 * requireRole("instructor") only proves the caller is SOME instructor —
 * without this second check any instructor could edit or delete a rival's
 * course (broken access control). The denial status depends on visibility:
 * a draft is private, so a non-owner gets the same 404 as a nonexistent id
 * (a 403 would confirm a hidden course exists — same discipline as
 * getCourse/enroll); a published course is already public in the catalog,
 * so a 404 would be a lie — 403 is the honest answer.
 */
function ownershipDenial(course: ICourse, userId: string): 403 | 404 | null {
  if (String(course.instructor) === userId) return null;
  return course.status === "published" ? 403 : 404;
}

export async function updateCourse(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });

  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ success: false, message: "Course not found" });

  const denial = ownershipDenial(course, req.user!.id);
  if (denial === 404) return res.status(404).json({ success: false, message: "Course not found" });
  if (denial === 403) return res.status(403).json({ success: false, message: "You do not own this course" });

  const body = req.body ?? {};

  // status doubles as the publish switch, so reject anything outside the enum
  // up front with a clear message rather than a raw Mongoose enum error.
  if (body.status !== undefined && body.status !== "draft" && body.status !== "published")
    return res.status(400).json({ success: false, message: 'status must be "draft" or "published"' });

  // Same dangling-ref guard as createCourse — verified BEFORE the whitelist
  // loop writes anything, so a rejected PATCH leaves the course untouched.
  if (body.category !== undefined && (await categoryMissing(body.category)))
    return res.status(400).json({ success: false, message: "Category not found" });

  for (const field of UPDATABLE_FIELDS)
    if (body[field] !== undefined) course.set(field, body[field]);

  // save() runs the schema validators, so a bad category id / negative price /
  // overlong title still surfaces as a ValidationError → 400 via errorHandler.
  await course.save();
  res.json({ success: true, course: serializeCourse(course) });
}

const BULK_STATUS_MAX = 50;

/**
 * Publish or unpublish several own courses in one call. Each id is judged on
 * its own (never all-or-nothing) and the response lists a per-course result,
 * so the dashboard can say exactly which ones failed. Ownership reuses
 * ownershipDenial, so a rival's draft looks like a missing id and a rival's
 * published course says 403 — same disclosure rules as updateCourse.
 */
export async function bulkSetStatus(req: Request, res: Response) {
  const { ids, status } = req.body ?? {};
  if (status !== "draft" && status !== "published")
    return res.status(400).json({ success: false, message: 'status must be "draft" or "published"' });
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((i) => typeof i !== "string"))
    return res.status(400).json({ success: false, message: "ids must be a non-empty array of course ids" });
  const unique = [...new Set(ids as string[])];
  if (unique.length > BULK_STATUS_MAX)
    return res.status(400).json({ success: false, message: `At most ${BULK_STATUS_MAX} courses at a time` });

  const results: { id: string; ok: boolean; status?: string; message?: string }[] = [];
  for (const id of unique) {
    const course = Types.ObjectId.isValid(id) ? await Course.findById(id) : null;
    const denial = course ? ownershipDenial(course, req.user!.id) : 404;
    if (!course || denial === 404) { results.push({ id, ok: false, message: "Course not found" }); continue; }
    if (denial === 403) { results.push({ id, ok: false, message: "You do not own this course" }); continue; }
    course.status = status;
    await course.save();
    results.push({ id, ok: true, status });
  }
  res.json({ success: true, results });
}

export async function deleteCourse(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });

  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ success: false, message: "Course not found" });

  const denial = ownershipDenial(course, req.user!.id);
  if (denial === 404) return res.status(404).json({ success: false, message: "Course not found" });
  if (denial === 403) return res.status(403).json({ success: false, message: "You do not own this course" });

  // Referential integrity: every enrolled user's User.enrolledCourses points
  // at this id. Deleting would orphan those references and make the dashboard
  // populate() come back null. Unpublishing hides the course without breaking
  // anyone's library, so steer the instructor there instead.
  if (course.students.length > 0)
    return res.status(409).json({
      success: false,
      message: "Cannot delete a course with enrolled students — unpublish it instead",
    });

  await course.deleteOne();
  await Review.deleteMany({ course: course._id });
  await Announcement.deleteMany({ course: course._id });
  await Question.deleteMany({ course: course._id });
  res.json({ success: true, message: "Course deleted" });
}

/**
 * Shared preamble for the lesson endpoints: resolve the course and run it
 * through the SAME ownership gate as updateCourse/deleteCourse — the denial
 * semantics (draft → 404, published → 403) live in ownershipDenial and are
 * not duplicated here. Writes the error response itself and returns null so
 * each handler needs only a one-line guard.
 */
async function findOwnedCourse(req: Request, res: Response): Promise<ICourse | null> {
  if (!Types.ObjectId.isValid(req.params.id)) {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }
  const course = await Course.findById(req.params.id);
  if (!course) {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }
  const denial = ownershipDenial(course, req.user!.id);
  if (denial === 404) {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }
  if (denial === 403) {
    res.status(403).json({ success: false, message: "You do not own this course" });
    return null;
  }
  return course;
}

/**
 * Validates the only three fields a lesson payload may set — everything else in
 * the body is ignored (same whitelist discipline as UPDATABLE_FIELDS, so a
 * lesson can never smuggle arbitrary keys into the document). `title` is
 * mandatory on create but optional on edit; `durationMin` is always optional
 * (create defaults it to 0).
 */
function lessonPayloadError(body: Record<string, unknown>, requireTitle: boolean): string | null {
  const { title, durationMin, content } = body;
  if (content !== undefined && (typeof content !== "string" || content.length > 10000))
    return "content must be a string of at most 10000 characters";
  if (title === undefined) {
    if (requireTitle) return "title is required";
  } else if (typeof title !== "string" || !title.trim()) {
    return "title must be a non-empty string";
  } else if (title.trim().length > 200) {
    return "title must be at most 200 characters";
  }
  if (
    durationMin !== undefined &&
    (typeof durationMin !== "number" || !Number.isInteger(durationMin) || durationMin < 0)
  )
    return "durationMin must be a non-negative integer";
  return null;
}

export async function addLesson(req: Request, res: Response) {
  const course = await findOwnedCourse(req, res);
  if (!course) return;

  const body = req.body ?? {};
  const error = lessonPayloadError(body, true);
  if (error) return res.status(400).json({ success: false, message: error });

  course.lessons.push({
    title: (body.title as string).trim(),
    durationMin: (body.durationMin as number | undefined) ?? 0,
    content: (body.content as string | undefined) ?? "",
  } as ILesson);
  await course.save();

  // Mongoose assigned the _id during push — hand the subdocument back so the
  // client can immediately target the new lesson for edit/delete/reorder.
  const lesson = course.lessons[course.lessons.length - 1];
  res.status(201).json({ success: true, lesson });
}

export async function updateLesson(req: Request, res: Response) {
  const course = await findOwnedCourse(req, res);
  if (!course) return;

  // Lookup by string comparison: a malformed lessonId simply matches nothing,
  // so it collapses into the same 404 as a nonexistent one (no CastError).
  const lesson = course.lessons.find((l) => String(l._id) === req.params.lessonId);
  if (!lesson) return res.status(404).json({ success: false, message: "Lesson not found" });

  const body = req.body ?? {};
  const error = lessonPayloadError(body, false);
  if (error) return res.status(400).json({ success: false, message: error });

  if (body.title !== undefined) lesson.title = (body.title as string).trim();
  if (body.durationMin !== undefined) lesson.durationMin = body.durationMin as number;
  if (body.content !== undefined) lesson.content = body.content as string;
  await course.save();
  res.json({ success: true, lesson });
}

export async function deleteLesson(req: Request, res: Response) {
  const course = await findOwnedCourse(req, res);
  if (!course) return;

  const index = course.lessons.findIndex((l) => String(l._id) === req.params.lessonId);
  if (index === -1) return res.status(404).json({ success: false, message: "Lesson not found" });

  course.lessons.splice(index, 1);
  await course.save();
  await Note.deleteMany({ lesson: req.params.lessonId }); // notes on a removed lesson are unreachable
  res.json({ success: true, lessons: course.lessons });
}

export async function reorderLessons(req: Request, res: Response) {
  const course = await findOwnedCourse(req, res);
  if (!course) return;

  const { order } = req.body ?? {};
  if (!Array.isArray(order))
    return res.status(400).json({ success: false, message: "order must be an array of lesson ids" });

  // `order` must be an EXACT permutation of the current lesson ids. Anything
  // looser corrupts the course: a short list silently drops lessons, unknown
  // ids invent holes, duplicates clone entries. Checked BEFORE any mutation,
  // so a rejected reorder leaves the lessons array untouched.
  const current = course.lessons.map((l) => String(l._id));
  const requested = order.map(String);
  const isPermutation =
    requested.length === current.length &&
    new Set(requested).size === requested.length &&
    requested.every((id) => current.includes(id));
  if (!isPermutation)
    return res.status(400).json({
      success: false,
      message: "order must be an exact permutation of the course's lesson ids",
    });

  const byId = new Map(course.lessons.map((l) => [String(l._id), l]));
  course.lessons = requested.map((id) => byId.get(id)!);
  await course.save();
  res.json({ success: true, lessons: course.lessons });
}

export async function enroll(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });

  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ success: false, message: "Course not found" });

  // Drafts aren't enrollable. Same 404 as a nonexistent id (never 403) so an
  // authenticated user can't probe ids to learn a hidden course exists.
  if (course.status !== "published")
    return res.status(404).json({ success: false, message: "Course not found" });

  const userId = req.user!.id;
  // An instructor already has full access to their own course; enrolling would
  // inflate its student count and put it on their own learner dashboard.
  if (String(course.instructor) === userId)
    return res.status(409).json({ success: false, message: "You can't enroll in your own course" });
  if (course.students.some((s) => String(s) === userId))
    return res.status(409).json({ success: false, message: "Already enrolled" });

  course.students.push(userId as never);
  await course.save();

  await User.findByIdAndUpdate(userId, {
    $addToSet: { enrolledCourses: course._id },
    $push: { enrollments: { course: course._id, at: new Date() } },
    $pull: { wishlist: course._id }, // enrolled courses leave the wishlist
  });

  res.json({ success: true, message: "Enrolled — payment flow lands in Week 3 (see ROADMAP.md)" });
}

/**
 * Leave a course. Membership is the only gate — a learner enrolled in a course
 * that has since been unpublished must still be able to leave it, and the
 * caller's own membership is the one thing they're allowed to know about.
 * Progress, completions, notes and reviews are deliberately KEPT so re-enrolling
 * restores them; only the roster entry, the enrolment timestamp and the
 * dashboard link go (the timestamp, so a re-enrol doesn't leave two entries).
 */
export async function unenroll(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });
  const userId = req.user!.id;

  // Atomic: the filter only matches while the learner is still on the roster,
  // so two concurrent calls can't both succeed.
  const done = await Course.updateOne({ _id: req.params.id, students: userId }, { $pull: { students: userId } });
  if (done.modifiedCount === 0) {
    const exists = await Course.exists({ _id: req.params.id });
    return res.status(exists ? 409 : 404).json({ success: false, message: exists ? "You're not enrolled in this course" : "Course not found" });
  }
  await User.findByIdAndUpdate(userId, {
    $pull: { enrolledCourses: req.params.id, enrollments: { course: req.params.id } },
  });
  res.json({ success: true, message: "You've left the course. Your progress and notes are kept if you re-enroll." });
}

/**
 * Loads a course for a learner's progress call. Returns the course, or sends
 * the error response and returns null. Missing, malformed-id and draft all
 * give the same 404 (like `enroll`) so ids can't be probed; a published course
 * the caller isn't enrolled in is a 403 — it is visible in the public catalog,
 * so there is nothing to hide.
 */
export async function enrolledCourseOr(req: Request, res: Response): Promise<ICourse | null> {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  if (!course || course.status !== "published") {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }
  if (!course.students.some((s) => String(s) === req.user!.id)) {
    res.status(403).json({ success: false, message: "Enroll in this course to track progress" });
    return null;
  }
  return course;
}

/**
 * Progress is computed against the course's CURRENT lessons: completed ids of
 * lessons an instructor later deleted are ignored, so percent never exceeds 100.
 */
async function progressPayload(course: ICourse, userId: string) {
  const user = await User.findById(userId);
  const done = new Set((user?.completedLessons ?? []).map(String));
  const completedLessonIds = course.lessons.map((l) => String(l._id)).filter((id) => done.has(id));
  const total = course.lessons.length;
  const percent = total ? Math.round((completedLessonIds.length / total) * 100) : 0;
  // Stamp the first time a learner hits 100%; drop the stamp when they fall
  // below it. Lazy (done here, not in the toggle) so lessons an instructor
  // adds or removes later are judged against the current lesson list.
  const stamp = user?.completions?.find((c) => String(c.course) === String(course._id));
  let completedAt: Date | null = stamp?.at ?? null;
  if (percent === 100 && !stamp) {
    completedAt = new Date();
    await User.updateOne({ _id: userId }, { $push: { completions: { course: course._id, at: completedAt } } });
  } else if (percent < 100 && stamp) {
    completedAt = null;
    await User.updateOne({ _id: userId }, { $pull: { completions: { course: course._id } } });
  }
  return {
    success: true,
    completedLessonIds,
    completed: completedLessonIds.length,
    total,
    percent,
    completedAt: percent === 100 ? completedAt : null,
  };
}

export async function getProgress(req: Request, res: Response) {
  const course = await enrolledCourseOr(req, res);
  if (!course) return;
  res.json(await progressPayload(course, req.user!.id));
}

/** Idempotent mark/unmark ($addToSet / $pull), so repeated clicks are harmless. */
export const setLessonCompletion = (complete: boolean) => async (req: Request, res: Response) => {
  const course = await enrolledCourseOr(req, res);
  if (!course) return;
  const lesson = Types.ObjectId.isValid(req.params.lessonId)
    ? course.lessons.find((l) => String(l._id) === req.params.lessonId)
    : undefined;
  if (!lesson) return res.status(404).json({ success: false, message: "Lesson not found" });
  await User.findByIdAndUpdate(req.user!.id, {
    [complete ? "$addToSet" : "$pull"]: { completedLessons: lesson._id },
  });
  await stampCourse(req.user!.id, "activity", course._id);
  res.json(await progressPayload(course, req.user!.id));
};

/**
 * One lesson with its body, for the course player. Readable by the course's
 * owner (any status) and by enrolled learners (published only). Same denial
 * rules as the progress endpoints: drafts 404 for non-owners, a published
 * course you haven't enrolled in is 403.
 */
export async function getLesson(req: Request, res: Response) {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  const userId = req.user!.id;
  const isOwner = !!course && String(course.instructor) === userId;
  if (!course || (course.status !== "published" && !isOwner))
    return res.status(404).json({ success: false, message: "Course not found" });
  if (!isOwner && !course.students.some((s) => String(s) === userId))
    return res.status(403).json({ success: false, message: "Enroll in this course to watch its lessons" });
  const lesson = course.lessons.find((l) => String(l._id) === req.params.lessonId);
  if (!lesson) return res.status(404).json({ success: false, message: "Lesson not found" });
  res.json({ success: true, lesson });
}

/**
 * Batch progress for the dashboard: one call for every course the caller is
 * enrolled in, instead of one /progress request per card. Draft courses and
 * ids of deleted courses are skipped, matching what `enrolledCourseOr` hides.
 */
export async function getMyProgress(req: Request, res: Response) {
  const user = await User.findById(req.user!.id);
  const done = new Set((user?.completedLessons ?? []).map(String));
  const courses = await Course.find({ _id: { $in: user?.enrolledCourses ?? [] }, status: "published" });
  const progress: Record<string, { completed: number; total: number; percent: number }> = {};
  for (const c of courses) {
    const total = c.lessons.length;
    const completed = c.lessons.filter((l) => done.has(String(l._id))).length;
    progress[String(c._id)] = { completed, total, percent: total ? Math.round((completed / total) * 100) : 0 };
  }
  res.json({ success: true, progress });
}

/**
 * Saved courses, newest save first. Only published courses are returned: a
 * course unpublished or deleted after being saved silently drops out instead
 * of leaking a draft through the wishlist.
 */
export async function getWishlist(req: Request, res: Response) {
  const user = await User.findById(req.user!.id);
  const ids = (user?.wishlist ?? []).map(String);
  const found = await Course.find({ _id: { $in: ids }, status: "published" })
    .populate("instructor", "name")
    .populate("category", "name");
  const byId = new Map(found.map((c) => [String(c._id), c]));
  const courses = ids.reverse().flatMap((id) => (byId.has(id) ? [serializeCourse(byId.get(id)!)] : []));
  res.json({ success: true, courses });
}

/**
 * Idempotent save. Drafts 404 like everywhere else (no id probing); you can't
 * save your own course or one you're already enrolled in — a wishlist is for
 * courses you still want.
 */
export async function saveToWishlist(req: Request, res: Response) {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  if (!course || course.status !== "published")
    return res.status(404).json({ success: false, message: "Course not found" });
  const userId = req.user!.id;
  if (String(course.instructor) === userId)
    return res.status(409).json({ success: false, message: "You can't save your own course" });
  if (course.students.some((s) => String(s) === userId))
    return res.status(409).json({ success: false, message: "You're already enrolled in this course" });
  await User.findByIdAndUpdate(userId, { $addToSet: { wishlist: course._id } });
  res.json({ success: true, saved: true });
}

/** Idempotent remove; works for any id, including courses that no longer exist. */
export async function removeFromWishlist(req: Request, res: Response) {
  if (!Types.ObjectId.isValid(req.params.id))
    return res.status(404).json({ success: false, message: "Course not found" });
  await User.findByIdAndUpdate(req.user!.id, { $pull: { wishlist: req.params.id } });
  res.json({ success: true, saved: false });
}

const ENROLMENT_RANGES = [7, 30, 90];

/**
 * Owner-only course analytics. Progress lives on User.completedLessons, so one
 * $unwind + $group over the enrolled users yields per-lesson counts; finishers
 * are a single countDocuments with $all. Counts cover CURRENTLY enrolled
 * learners only. `enrolments` is a zero-filled series (`?days=` 7 / 30 / 90,
 * default 30) built from User.enrollments, with `previousTotal` for the window
 * just before it so the page can show a trend; enrolments that predate the timestamp are counted in
 * `undated`, not guessed into a day.
 * ponytail: computed per request; cache or denormalise if courses get thousands of students.
 */
export async function getAnalytics(req: Request, res: Response) {
  const course = Types.ObjectId.isValid(req.params.id) ? await Course.findById(req.params.id) : null;
  if (!course) return res.status(404).json({ success: false, message: "Course not found" });
  const denial = ownershipDenial(course, req.user!.id);
  if (denial) {
    return res.status(denial).json({
      success: false,
      message: denial === 404 ? "Course not found" : "You can only view analytics for your own courses",
    });
  }
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!ENROLMENT_RANGES.includes(days))
    return res.status(400).json({ success: false, message: `days must be one of ${ENROLMENT_RANGES.join(", ")}` });
  const lessonIds = course.lessons.map((l) => l._id);
  const enrolled = course.students.length;
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));
  const [perLesson, finishers, ratings, dated] = await Promise.all([
    lessonIds.length
      ? User.aggregate([
          { $match: { _id: { $in: course.students } } },
          { $unwind: "$completedLessons" },
          { $match: { completedLessons: { $in: lessonIds } } },
          { $group: { _id: "$completedLessons", count: { $sum: 1 } } },
        ])
      : [],
    lessonIds.length
      ? User.countDocuments({ _id: { $in: course.students }, completedLessons: { $all: lessonIds } })
      : 0,
    Review.aggregate([
      { $match: { course: course._id } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { _id: { $in: course.students } } },
      { $unwind: "$enrollments" },
      { $match: { "enrollments.course": course._id } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$enrollments.at", timezone: "UTC" } }, count: { $sum: 1 } } },
    ]),
  ]);
  const perDay = new Map<string, number>(dated.map((r: { _id: string; count: number }) => [r._id, r.count]));
  const datedTotal = [...perDay.values()].reduce((n, c) => n + c, 0);
  const enrolments = Array.from({ length: days }, (_, i) => {
    const d = new Date(since);
    d.setUTCDate(d.getUTCDate() + i);
    const date = d.toISOString().slice(0, 10);
    return { date, count: perDay.get(date) ?? 0 };
  });
  // Same-length window directly before the series; string compare works on YYYY-MM-DD.
  const prevStart = new Date(since);
  prevStart.setUTCDate(prevStart.getUTCDate() - days);
  const [prevFrom, prevTo] = [prevStart.toISOString().slice(0, 10), since.toISOString().slice(0, 10)];
  let previousTotal = 0;
  for (const [date, count] of perDay) if (date >= prevFrom && date < prevTo) previousTotal += count;
  const counts = new Map<string, number>(perLesson.map((r: { _id: Types.ObjectId; count: number }) => [String(r._id), r.count]));
  const histogram = [1, 2, 3, 4, 5].map((rating) => ({
    rating,
    count: ratings.find((r: { _id: number; count: number }) => r._id === rating)?.count ?? 0,
  }));
  const reviewCount = histogram.reduce((n, h) => n + h.count, 0);
  const average = reviewCount
    ? Math.round((histogram.reduce((n, h) => n + h.rating * h.count, 0) / reviewCount) * 10) / 10
    : 0;
  res.json({
    success: true,
    analytics: {
      enrolled,
      completed: finishers,
      completionRate: enrolled ? Math.round((finishers / enrolled) * 100) : 0,
      lessons: course.lessons.map((l) => {
        const done = counts.get(String(l._id)) ?? 0;
        return { _id: l._id, title: l.title, completed: done, percent: enrolled ? Math.round((done / enrolled) * 100) : 0 };
      }),
      reviews: { average, count: reviewCount, histogram },
      days,
      enrolments,
      previousTotal,
      undated: Math.max(0, enrolled - datedTotal),
    },
  });
}

const ROSTER_SORTS = ["name", "progress", "enrolled", "activity"] as const;

/**
 * Owner-only student roster: name, enrolment date, progress and completion
 * date per enrolled learner. Emails are deliberately NOT returned — an
 * instructor needs to see how learners are doing, not their contact details.
 * `q` filters by name (substring, case-insensitive); `sort` is name (default),
 * progress (highest first) or enrolled (newest first). Learners with no
 * enrolment date sort last under "enrolled".
 * ponytail: loads every enrolled user and pages in memory; move to an aggregation if courses reach thousands of students.
 */
export async function getRoster(req: Request, res: Response) {
  const course = await findOwnedCourse(req, res);
  if (!course) return;
  const page = positiveInt(req.query.page) ?? 1;
  const limit = Math.min(positiveInt(req.query.limit) ?? 20, 50);
  if (Number.isNaN(page) || Number.isNaN(limit))
    return res.status(400).json({ success: false, message: "Invalid page or limit" });
  const sort = req.query.sort === undefined ? "name" : String(req.query.sort);
  if (!(ROSTER_SORTS as readonly string[]).includes(sort))
    return res.status(400).json({ success: false, message: "Invalid sort" });
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  // "Stalled" filter: unfinished learners with no activity for N days (1-365).
  const inactive = req.query.inactive === undefined ? undefined : Number(req.query.inactive);
  if (inactive !== undefined && !(Number.isInteger(inactive) && inactive >= 1 && inactive <= 365))
    return res.status(400).json({ success: false, message: "Invalid inactive days" });

  const lessonIds = new Set(course.lessons.map((l) => String(l._id)));
  const total = lessonIds.size;
  const users = await User.find({ _id: { $in: course.students } })
    .select("name completedLessons enrollments completions activity");
  const rows = users.map((u) => {
    const done = u.completedLessons.filter((id) => lessonIds.has(String(id))).length;
    const at = (list: { course: Types.ObjectId; at: Date }[]) =>
      list.find((e) => String(e.course) === String(course._id))?.at ?? null;
    return {
      name: u.name,
      enrolledAt: at(u.enrollments),
      completed: done,
      total,
      percent: total ? Math.round((done / total) * 100) : 0,
      // Only meaningful while the learner is actually at 100%.
      completedAt: total && done === total ? at(u.completions) : null,
      lastActiveAt: at(u.activity ?? []),
    };
  });
  const cutoff = inactive ? Date.now() - inactive * 86_400_000 : 0;
  // Legacy progress has no activity stamp, so fall back to the enrolment date; with neither, the
  // learner is unknown rather than stalled and never matches. Finished learners are never stalled.
  const stalled = (r: (typeof rows)[number]) => {
    const ref = r.lastActiveAt ?? r.enrolledAt;
    return r.percent < 100 && !!ref && ref.getTime() <= cutoff;
  };
  const filtered = rows.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!inactive || stalled(r)));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const time = (d: Date | null) => (d ? d.getTime() : -Infinity);
  filtered.sort(
    sort === "progress" ? (a, b) => b.percent - a.percent || byName(a, b)
    : sort === "enrolled" ? (a, b) => time(b.enrolledAt) - time(a.enrolledAt) || byName(a, b)
    // Quietest first; learners with no activity date at all come first, they are the ones to check on.
    : sort === "activity" ? (a, b) => time(a.lastActiveAt) - time(b.lastActiveAt) || byName(a, b)
    : byName
  );
  const start = (page - 1) * limit;
  res.json({
    success: true,
    roster: filtered.slice(start, start + limit),
    page, limit, total: filtered.length, enrolled: rows.length,
    hasMore: start + limit < filtered.length,
  });
}
