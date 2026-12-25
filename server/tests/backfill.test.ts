import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { User } from "../src/models/User";
import { Course } from "../src/models/Course";
import { backfillDates } from "../src/utils/backfill";
import { makeCategory, makeCourse } from "./helpers";

async function legacySetup() {
  const cat = await makeCategory();
  const owner = await User.create({ name: "Owner", email: "o@x.test", password: "x", role: "instructor" });
  const course = await makeCourse({
    instructorId: String(owner._id),
    categoryId: String(cat._id),
    status: "published",
    lessons: [{ title: "A", durationMin: 1 }, { title: "B", durationMin: 1 }],
  });
  // Insert raw so no enrollments/completions entries exist, like pre-feature rows.
  const learner = await User.create({
    name: "L", email: "l@x.test", password: "x",
    enrolledCourses: [course._id],
    completedLessons: course.lessons.map((l) => l._id),
  });
  return { course, learner };
}

describe("backfillDates", () => {
  it("dates legacy enrolments and completions, and is idempotent", async () => {
    const { course, learner } = await legacySetup();
    const r = await backfillDates();
    expect(r).toMatchObject({ usersChanged: 1, enrollmentsAdded: 1, completionsAdded: 1 });
    const u = (await User.findById(learner._id))!;
    expect(String(u.enrollments[0].course)).toBe(String(course._id));
    expect(+u.enrollments[0].at).toBeGreaterThanOrEqual(+course.createdAt);
    expect(+u.completions[0].at).toBeGreaterThanOrEqual(+u.enrollments[0].at);
    expect(await backfillDates()).toMatchObject({ usersChanged: 0, enrollmentsAdded: 0, completionsAdded: 0 });
  });

  it("dry run counts but writes nothing", async () => {
    const { learner } = await legacySetup();
    expect(await backfillDates({ dryRun: true })).toMatchObject({ enrollmentsAdded: 1, completionsAdded: 1 });
    expect((await User.findById(learner._id))!.enrollments).toHaveLength(0);
  });

  it("keeps existing dates, skips partial progress and dangling courses", async () => {
    const { course, learner } = await legacySetup();
    const when = new Date("2025-01-01");
    await User.updateOne(
      { _id: learner._id },
      { enrollments: [{ course: course._id, at: when }], completedLessons: [course.lessons[0]._id], $push: { enrolledCourses: new Types.ObjectId() } }
    );
    const r = await backfillDates();
    expect(r).toMatchObject({ usersChanged: 0 });
    expect(+(await User.findById(learner._id))!.enrollments[0].at).toBe(+when);
    await Course.deleteMany({});
  });
});
