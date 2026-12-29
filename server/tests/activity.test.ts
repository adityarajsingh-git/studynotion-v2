import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { User } from "../src/models/User";
import { Course } from "../src/models/Course";
import { Announcement } from "../src/models/Announcement";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const day = 86_400_000;
const ago = (n: number) => new Date(Date.now() - n * day);

async function seed() {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id), status: "published",
    lessons: [{ title: "One", durationMin: 5 }, { title: "Two", durationMin: 5 }],
  });
  return { owner, course, roster: (qs = "", t = owner.token) => request(app).get(`/api/v2/courses/${course._id}/roster${qs}`).set(auth(t)) };
}
async function learner(course: any, name: string, o: { done?: number; enrolled?: Date; active?: Date } = {}) {
  const u = await makeUser(app, { name });
  await User.findByIdAndUpdate(u.user.id, {
    completedLessons: course.lessons.slice(0, o.done ?? 0).map((l: any) => l._id),
    enrollments: o.enrolled ? [{ course: course._id, at: o.enrolled }] : [],
    activity: o.active ? [{ course: course._id, at: o.active }] : [],
    completions: o.done === course.lessons.length ? [{ course: course._id, at: new Date() }] : [],
  });
  await Course.findByIdAndUpdate(course._id, { $push: { students: u.user.id } });
  return u;
}

describe("lesson activity stamp", () => {
  it("ticking and unticking a lesson stamps lastActiveAt in the roster", async () => {
    const { course, roster } = await seed();
    const u = await learner(course, "Amy", { enrolled: ago(10) });
    expect((await roster()).body.roster[0].lastActiveAt).toBeNull();
    const url = `/api/v2/courses/${course._id}/lessons/${course.lessons[0]._id}/complete`;
    await request(app).put(url).set(auth(u.token));
    const first = (await roster()).body.roster[0].lastActiveAt;
    expect(Date.now() - new Date(first).getTime()).toBeLessThan(10_000);
    await request(app).delete(url).set(auth(u.token));
    expect((await User.findById(u.user.id))!.activity).toHaveLength(1); // updated in place, not duplicated
  });
});

describe("roster stalled filter and activity sort", () => {
  it("inactive=N keeps only unfinished learners quiet for N days, falling back to enrolment date", async () => {
    const { course, roster } = await seed();
    await learner(course, "Quiet", { done: 1, enrolled: ago(40), active: ago(20) });
    await learner(course, "Busy", { done: 1, enrolled: ago(40), active: ago(1) });
    await learner(course, "NeverStarted", { enrolled: ago(30) });
    await learner(course, "Finished", { done: 2, enrolled: ago(60), active: ago(50) });
    await learner(course, "Undated");
    const names = (await roster("?inactive=14")).body.roster.map((r: any) => r.name).sort();
    expect(names).toEqual(["NeverStarted", "Quiet"]);
    expect((await roster("?inactive=14")).body.total).toBe(2);
    expect((await roster("?inactive=14&q=never")).body.roster.map((r: any) => r.name)).toEqual(["NeverStarted"]);
  });

  it("rejects a bad inactive value", async () => {
    const { roster } = await seed();
    for (const v of ["0", "366", "x", "1.5"]) expect((await roster(`?inactive=${v}`)).status).toBe(400);
  });

  it("sort=activity lists the quietest first, undated learners at the very top", async () => {
    const { course, roster } = await seed();
    await learner(course, "Recent", { active: ago(1) });
    await learner(course, "Old", { active: ago(30) });
    await learner(course, "Never");
    const res = await roster("?sort=activity");
    expect(res.body.roster.map((r: any) => r.name)).toEqual(["Never", "Old", "Recent"]);
  });
});

describe("unread announcements", () => {
  const unread = (t: string) => request(app).get("/api/v2/courses/announcements/unread").set(auth(t));

  it("counts posts newer than enrolment, and mark-seen clears them", async () => {
    const { course } = await seed();
    await Announcement.create({ course: course._id, title: "Before", body: "b", createdAt: ago(5) });
    const u = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(u.token));
    expect((await unread(u.token)).body.unread).toEqual({}); // no backlog for a new learner
    await Announcement.create({ course: course._id, title: "A", body: "b" });
    await Announcement.create({ course: course._id, title: "B", body: "b" });
    expect((await unread(u.token)).body.unread).toEqual({ [String(course._id)]: 2 });
    expect((await request(app).put(`/api/v2/courses/${course._id}/announcements/seen`).set(auth(u.token))).status).toBe(200);
    expect((await unread(u.token)).body.unread).toEqual({});
    await Announcement.create({ course: course._id, title: "C", body: "b", createdAt: new Date(Date.now() + 1000) });
    expect((await unread(u.token)).body.unread).toEqual({ [String(course._id)]: 1 });
  });

  it("requires auth; mark-seen is denied to strangers (403 published, 404 draft)", async () => {
    const { course } = await seed();
    expect((await request(app).get("/api/v2/courses/announcements/unread")).status).toBe(401);
    const stranger = await makeUser(app);
    const put = (id: unknown) => request(app).put(`/api/v2/courses/${id}/announcements/seen`).set(auth(stranger.token));
    expect((await put(course._id)).status).toBe(403);
    await Course.findByIdAndUpdate(course._id, { status: "draft" });
    expect((await put(course._id)).status).toBe(404);
  });
});

describe("announcement feed", () => {
  const feed = (t: string, qs = "") => request(app).get(`/api/v2/courses/announcements/feed${qs}`).set(auth(t));

  it("merges enrolled published courses newest first with unread flags, and does not clear the badge", async () => {
    const a = await seed();
    const b = await seed();
    const draft = await seed();
    await Course.findByIdAndUpdate(draft.course._id, { status: "draft" });
    const u = await makeUser(app);
    for (const c of [a, b, draft]) await request(app).post(`/api/v2/courses/${c.course._id}/enroll`).set(auth(u.token));
    await Announcement.create({ course: a.course._id, title: "Old", body: "b", createdAt: new Date(Date.now() - 60_000) });
    await Announcement.create({ course: b.course._id, title: "New", body: "b" });
    await Announcement.create({ course: draft.course._id, title: "Hidden", body: "b" });
    await request(app).put(`/api/v2/courses/${a.course._id}/announcements/seen`).set(auth(u.token));
    const res = await feed(u.token);
    expect(res.status).toBe(200);
    expect(res.body.announcements.map((x: any) => [x.title, x.course._id, x.unread])).toEqual([
      ["New", String(b.course._id), true],
      ["Old", String(a.course._id), false],
    ]);
    expect(res.body).toMatchObject({ total: 2, hasMore: false });
    const unread = await request(app).get("/api/v2/courses/announcements/unread").set(auth(u.token));
    expect(unread.body.unread).toEqual({ [String(b.course._id)]: 1 });
  });

  it("paginates, validates paging and needs auth; empty for a user with no courses", async () => {
    const { course } = await seed();
    const u = await makeUser(app);
    expect((await feed(u.token)).body).toMatchObject({ announcements: [], total: 0 });
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(u.token));
    for (let i = 0; i < 3; i++) await Announcement.create({ course: course._id, title: `t${i}`, body: "b" });
    expect((await feed(u.token, "?limit=2")).body).toMatchObject({ total: 3, hasMore: true });
    expect((await feed(u.token, "?page=0")).status).toBe(400);
    expect((await request(app).get("/api/v2/courses/announcements/feed")).status).toBe(401);
  });
});
