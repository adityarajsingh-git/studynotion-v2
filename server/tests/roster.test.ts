import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { User } from "../src/models/User";
import { Course } from "../src/models/Course";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const get = (id: unknown, t?: string, qs = "") => {
  const r = request(app).get(`/api/v2/courses/${id}/roster${qs}`);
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

/** Enrols named learners; `done` = how many lessons each has completed. */
async function enrol(course: Awaited<ReturnType<typeof seed>>["course"], people: { name: string; done: number; at?: Date }[]) {
  const ids: string[] = [];
  for (const p of people) {
    const u = await makeUser(app, { name: p.name });
    const lessons = course.lessons.slice(0, p.done).map((l) => l._id);
    await User.findByIdAndUpdate(u.user.id, {
      completedLessons: lessons,
      ...(p.at ? { enrollments: [{ course: course._id, at: p.at }] } : {}),
      ...(p.done === course.lessons.length ? { completions: [{ course: course._id, at: new Date("2026-12-20") }] } : {}),
    });
    ids.push(u.user.id);
  }
  await Course.findByIdAndUpdate(course._id, { students: ids });
}

describe("course roster", () => {
  it("requires auth, the instructor role and ownership", async () => {
    const { owner, course } = await seed();
    expect((await get(course._id)).status).toBe(401);
    const s = await makeUser(app);
    expect((await get(course._id, s.token)).status).toBe(403);
    const other = await makeUser(app, { role: "instructor" });
    expect((await get(course._id, other.token)).status).toBe(403);
    expect((await get(course._id, owner.token)).status).toBe(200);
    const draft = await seed("draft");
    expect((await get(draft.course._id, other.token)).status).toBe(404);
    expect((await get("nope", owner.token)).status).toBe(404);
  });

  it("returns an empty roster for a course with no students", async () => {
    const { owner, course } = await seed();
    const body = (await get(course._id, owner.token)).body;
    expect(body).toMatchObject({ roster: [], total: 0, enrolled: 0, hasMore: false });
  });

  it("lists progress and dates without emails, sorted by name by default", async () => {
    const { owner, course } = await seed();
    await enrol(course, [
      { name: "Zed", done: 2, at: new Date("2026-12-01") },
      { name: "Amy", done: 1 },
    ]);
    const res = await get(course._id, owner.token);
    expect(res.body.roster.map((r: { name: string }) => r.name)).toEqual(["Amy", "Zed"]);
    expect(res.body.roster[0]).toMatchObject({ completed: 1, total: 2, percent: 50, enrolledAt: null, completedAt: null });
    expect(res.body.roster[1]).toMatchObject({ percent: 100 });
    expect(res.body.roster[1].enrolledAt).toBe("2026-12-01T00:00:00.000Z");
    expect(res.body.roster[1].completedAt).toBe("2026-12-20T00:00:00.000Z");
    expect(res.text).not.toContain("@example.com");
  });

  it("filters by name and sorts by progress or enrolment date", async () => {
    const { owner, course } = await seed();
    await enrol(course, [
      { name: "Amy", done: 0, at: new Date("2026-12-03") },
      { name: "Bob", done: 2, at: new Date("2026-12-01") },
      { name: "Cat", done: 1, at: new Date("2026-12-02") },
    ]);
    const names = async (qs: string) => (await get(course._id, owner.token, qs)).body.roster.map((r: { name: string }) => r.name);
    expect(await names("?sort=progress")).toEqual(["Bob", "Cat", "Amy"]);
    expect(await names("?sort=enrolled")).toEqual(["Amy", "Cat", "Bob"]);
    expect(await names("?q=b")).toEqual(["Bob"]);
    expect(await names("?q=%20CA%20")).toEqual(["Cat"]);
    expect(await names("?q=.*")).toEqual([]);
    expect((await get(course._id, owner.token, "?q=b")).body).toMatchObject({ total: 1, enrolled: 3 });
  });

  it("pages and rejects bad params", async () => {
    const { owner, course } = await seed();
    await enrol(course, [{ name: "A1", done: 0 }, { name: "A2", done: 0 }, { name: "A3", done: 0 }]);
    const p1 = (await get(course._id, owner.token, "?limit=2")).body;
    expect(p1.roster).toHaveLength(2);
    expect(p1.hasMore).toBe(true);
    const p2 = (await get(course._id, owner.token, "?limit=2&page=2")).body;
    expect(p2.roster.map((r: { name: string }) => r.name)).toEqual(["A3"]);
    expect(p2.hasMore).toBe(false);
    expect((await get(course._id, owner.token, "?page=0")).status).toBe(400);
    expect((await get(course._id, owner.token, "?sort=email")).status).toBe(400);
  });
});
