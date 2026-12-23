import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id,
    categoryId: String(cat._id),
    status,
    lessons: [
      { title: "A", durationMin: 5 },
      { title: "B", durationMin: 5 },
      { title: "C", durationMin: 5 },
      { title: "D", durationMin: 5 },
    ],
  });
  return { owner, course, ids: course.lessons.map((l) => String(l._id)) };
}

const url = (c: unknown, l?: string) => `/api/v2/courses/${c}` + (l ? `/lessons/${l}/complete` : "/progress");

describe("lesson progress", () => {
  it("marks, unmarks and reports percent; marking is idempotent", async () => {
    const { course, ids } = await seed();
    const s = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(s.token));

    let res = await request(app).get(url(course._id)).set(auth(s.token));
    expect(res.body).toMatchObject({ completed: 0, total: 4, percent: 0 });

    await request(app).put(url(course._id, ids[0])).set(auth(s.token));
    res = await request(app).put(url(course._id, ids[0])).set(auth(s.token));
    expect(res.body).toMatchObject({ completed: 1, percent: 25, completedLessonIds: [ids[0]] });

    res = await request(app).delete(url(course._id, ids[0])).set(auth(s.token));
    expect(res.body).toMatchObject({ completed: 0, percent: 0 });
  });

  it("rejects anonymous (401) and non-enrolled (403) callers", async () => {
    const { course, ids } = await seed();
    const s = await makeUser(app);
    expect((await request(app).get(url(course._id))).status).toBe(401);
    expect((await request(app).put(url(course._id, ids[0])).set(auth(s.token))).status).toBe(403);
    expect((await request(app).get(url(course._id)).set(auth(s.token))).status).toBe(403);
  });

  it("404s for drafts, bad ids and unknown lessons", async () => {
    const draft = await seed("draft");
    const { course } = await seed();
    const s = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(s.token));
    expect((await request(app).get(url(draft.course._id)).set(auth(s.token))).status).toBe(404);
    expect((await request(app).get("/api/v2/courses/nope/progress").set(auth(s.token))).status).toBe(404);
    expect((await request(app).put(url(course._id, "nope")).set(auth(s.token))).status).toBe(404);
    expect(
      (await request(app).put(url(course._id, "64b0c0ffee0000000000dead")).set(auth(s.token))).status
    ).toBe(404);
  });

  it("batch endpoint reports every enrolled published course and needs auth", async () => {
    const a = await seed();
    const b = await seed();
    const s = await makeUser(app);
    await request(app).post(`/api/v2/courses/${a.course._id}/enroll`).set(auth(s.token));
    await request(app).post(`/api/v2/courses/${b.course._id}/enroll`).set(auth(s.token));
    await request(app).put(url(a.course._id, a.ids[0])).set(auth(s.token));
    await request(app).put(url(a.course._id, a.ids[1])).set(auth(s.token));

    const res = await request(app).get("/api/v2/courses/progress/mine").set(auth(s.token));
    expect(res.status).toBe(200);
    expect(res.body.progress[String(a.course._id)]).toEqual({ completed: 2, total: 4, percent: 50 });
    expect(res.body.progress[String(b.course._id)]).toEqual({ completed: 0, total: 4, percent: 0 });

    const fresh = await makeUser(app);
    expect((await request(app).get("/api/v2/courses/progress/mine").set(auth(fresh.token))).body.progress).toEqual({});
    expect((await request(app).get("/api/v2/courses/progress/mine")).status).toBe(401);
  });

  it("stamps completedAt on first 100%, keeps it stable, and clears it when a lesson is unticked", async () => {
    const { course, ids } = await seed();
    const s = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(s.token));
    let res = await request(app).get(url(course._id)).set(auth(s.token));
    expect(res.body.completedAt).toBeNull();

    for (const id of ids.slice(0, 3)) await request(app).put(url(course._id, id)).set(auth(s.token));
    res = await request(app).put(url(course._id, ids[3])).set(auth(s.token));
    expect(res.body.percent).toBe(100);
    const first = res.body.completedAt;
    expect(first).toBeTruthy();

    await new Promise((r) => setTimeout(r, 5));
    res = await request(app).get(url(course._id)).set(auth(s.token));
    expect(res.body.completedAt).toBe(first);

    res = await request(app).delete(url(course._id, ids[3])).set(auth(s.token));
    expect(res.body.completedAt).toBeNull();
    res = await request(app).put(url(course._id, ids[3])).set(auth(s.token));
    expect(res.body.completedAt).toBeTruthy();
  });
});
