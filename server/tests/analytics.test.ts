import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { User } from "../src/models/User";
import { Course } from "../src/models/Course";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const get = (id: unknown, t?: string) => {
  const r = request(app).get(`/api/v2/courses/${id}/analytics`);
  return t ? r.set(auth(t)) : r;
};

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id), status,
    lessons: [{ title: "One", durationMin: 5 }, { title: "Two", durationMin: 5 }],
  });
  return { owner, course };
}

describe("course analytics", () => {
  it("requires auth and the instructor role", async () => {
    const { course } = await seed();
    expect((await get(course._id)).status).toBe(401);
    const s = await makeUser(app);
    expect((await get(course._id, s.token)).status).toBe(403);
  });

  it("returns zeros for a course with no students", async () => {
    const { owner, course } = await seed();
    const { analytics } = (await get(course._id, owner.token)).body;
    expect(analytics).toMatchObject({ enrolled: 0, completed: 0, completionRate: 0 });
    expect(analytics.lessons.map((l: { percent: number }) => l.percent)).toEqual([0, 0]);
    expect(analytics.reviews).toMatchObject({ average: 0, count: 0 });
    expect(analytics.reviews.histogram).toHaveLength(5);
  });

  it("counts per-lesson completion, finishers and the rating histogram", async () => {
    const { owner, course } = await seed();
    const a = await makeUser(app);
    const b = await makeUser(app);
    const [l1, l2] = course.lessons.map((l) => l._id);
    await Course.findByIdAndUpdate(course._id, { students: [a.user.id, b.user.id] });
    await User.findByIdAndUpdate(a.user.id, { completedLessons: [l1, l2] });
    await User.findByIdAndUpdate(b.user.id, { completedLessons: [l1] });
    await request(app).put(`/api/v2/courses/${course._id}/reviews`).set(auth(a.token)).send({ rating: 5, comment: "" });
    await request(app).put(`/api/v2/courses/${course._id}/reviews`).set(auth(b.token)).send({ rating: 4, comment: "" });

    const { analytics } = (await get(course._id, owner.token)).body;
    expect(analytics).toMatchObject({ enrolled: 2, completed: 1, completionRate: 50 });
    expect(analytics.lessons.map((l: { completed: number; percent: number }) => [l.completed, l.percent]))
      .toEqual([[2, 100], [1, 50]]);
    expect(analytics.reviews).toMatchObject({ average: 4.5, count: 2 });
    expect(analytics.reviews.histogram.map((h: { count: number }) => h.count)).toEqual([0, 0, 0, 1, 1]);
  });

  it("denies other instructors: 403 on published, 404 on draft, 404 on bad id", async () => {
    const pub = await seed();
    const draft = await seed("draft");
    const other = await makeUser(app, { role: "instructor" });
    expect((await get(pub.course._id, other.token)).status).toBe(403);
    expect((await get(draft.course._id, other.token)).status).toBe(404);
    expect((await get(draft.course._id, draft.owner.token)).status).toBe(200);
    expect((await get("nope", other.token)).status).toBe(404);
  });

  it("builds a zero-filled 30-day enrolment series and counts undated enrolments", async () => {
    const { owner, course } = await seed();
    const a = await makeUser(app);
    const b = await makeUser(app); // enrolled before timestamps existed
    const c = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(a.token));
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(c.token));
    await Course.findByIdAndUpdate(course._id, { $addToSet: { students: b.user.id } });
    const old = new Date(Date.now() - 45 * 86400000);
    await User.updateOne({ _id: c.user.id }, { $set: { "enrollments.0.at": old } });

    const { analytics } = (await get(course._id, owner.token)).body;
    expect(analytics.enrolments).toHaveLength(30);
    expect(analytics.enrolments[29].date).toBe(new Date().toISOString().slice(0, 10));
    expect(analytics.enrolments[29].count).toBe(1);
    expect(analytics.enrolments.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(1);
    // b has no timestamp; c's is outside the window but dated — only b is "undated".
    expect(analytics.undated).toBe(1);
  });

  it("supports 7 / 30 / 90 day ranges, a previous-period total, and rejects other values", async () => {
    const { owner, course } = await seed();
    const [a, c, d] = [await makeUser(app), await makeUser(app), await makeUser(app)];
    for (const u of [a, c, d]) await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(u.token));
    const day = (n: number) => new Date(Date.now() - n * 86400000);
    await User.updateOne({ _id: c.user.id }, { $set: { "enrollments.0.at": day(10) } });
    await User.updateOne({ _id: d.user.id }, { $set: { "enrollments.0.at": day(40) } });

    const q = (days: number) => request(app).get(`/api/v2/courses/${course._id}/analytics?days=${days}`).set(auth(owner.token));
    const r7 = (await q(7)).body.analytics;
    expect([r7.days, r7.enrolments.length, r7.previousTotal]).toEqual([7, 7, 1]); // c is 10d ago -> previous week
    const r30 = (await q(30)).body.analytics;
    expect([r30.enrolments.length, r30.previousTotal]).toEqual([30, 1]); // d at 40d is in the prior 30
    const r90 = (await q(90)).body.analytics;
    expect([r90.enrolments.length, r90.previousTotal]).toEqual([90, 0]);
    expect((await get(course._id, owner.token)).body.analytics.days).toBe(30);
    for (const bad of ["14", "abc", "-7"]) expect((await q(bad as unknown as number)).status).toBe(400);
  });
});
