import { Types } from "mongoose";
import { User } from "../models/User";
import { Course } from "../models/Course";

export interface BackfillResult {
  usersScanned: number;
  usersChanged: number;
  enrollmentsAdded: number;
  completionsAdded: number;
}

/**
 * Gives legacy enrolments and completions a date. These rows predate
 * `User.enrollments` / `User.completions`, so the real date is unknown; we store
 * the earliest date that is still plausible and never invent a later one:
 *  - enrolment: max(account created, course created)
 *  - completion: max(enrolment date, account last updated), only when every
 *    current lesson of the course is in `completedLessons`
 * Idempotent: rows that already have a date are never touched, so a re-run
 * (or a run after new signups) changes nothing. `dryRun` counts without writing.
 * ponytail: loads courses once and scans users one by one; batch with a cursor
 * pipeline if the user count reaches the hundreds of thousands.
 */
export async function backfillDates(opts: { dryRun?: boolean } = {}): Promise<BackfillResult> {
  const result: BackfillResult = { usersScanned: 0, usersChanged: 0, enrollmentsAdded: 0, completionsAdded: 0 };
  const courses = new Map((await Course.find().select("createdAt lessons._id").lean()).map((c) => [String(c._id), c]));

  for await (const user of User.find({ "enrolledCourses.0": { $exists: true } })) {
    result.usersScanned++;
    const dated = new Set(user.enrollments.map((e) => String(e.course)));
    const completed = new Set(user.completions.map((c) => String(c.course)));
    const done = new Set(user.completedLessons.map(String));
    const enrollments: { course: Types.ObjectId; at: Date }[] = [];
    const completions: { course: Types.ObjectId; at: Date }[] = [];

    for (const courseId of user.enrolledCourses) {
      const course = courses.get(String(courseId));
      if (!course) continue; // dangling reference: nothing sensible to date
      let enrolledAt = user.enrollments.find((e) => String(e.course) === String(courseId))?.at;
      if (!dated.has(String(courseId))) {
        enrolledAt = new Date(Math.max(+user.createdAt, +course.createdAt));
        enrollments.push({ course: courseId, at: enrolledAt });
      }
      const finished = course.lessons.length > 0 && course.lessons.every((l) => done.has(String(l._id)));
      if (finished && !completed.has(String(courseId))) {
        completions.push({ course: courseId, at: new Date(Math.max(+(enrolledAt as Date), +user.updatedAt)) });
      }
    }

    if (!enrollments.length && !completions.length) continue;
    result.usersChanged++;
    result.enrollmentsAdded += enrollments.length;
    result.completionsAdded += completions.length;
    if (!opts.dryRun) {
      await User.updateOne(
        { _id: user._id },
        { $push: { enrollments: { $each: enrollments }, completions: { $each: completions } } },
        { timestamps: false } // keep updatedAt: it is the input for completion dates
      );
    }
  }
  return result;
}
