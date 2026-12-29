import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Note } from "../src/models/Note";
import { Course } from "../src/models/Course";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id), status,
    lessons: [{ title: "A", durationMin: 5 }, { title: "B", durationMin: 5 }, { title: "C", durationMin: 5 }],
  });
  return { owner, course, ids: course.lessons.map((l) => String(l._id)) };
}
const noteUrl = (c: unknown, l: string) => `/api/v2/courses/${c}/lessons/${l}/note`;
async function enrolled(courseId: unknown) {
  const s = await makeUser(app);
  await request(app).post(`/api/v2/courses/${courseId}/enroll`).set(auth(s.token));
  return s;
}

describe("lesson notes", () => {
  it("saves, reads, replaces and deletes a note (delete is idempotent)", async () => {
    const { course, ids } = await seed();
    const s = await enrolled(course._id);
    let res = await request(app).get(noteUrl(course._id, ids[0])).set(auth(s.token));
    expect(res.body).toMatchObject({ success: true, note: null });

    res = await request(app).put(noteUrl(course._id, ids[0])).set(auth(s.token)).send({ text: "  first  " });
    expect(res.status).toBe(200);
    expect(res.body.note).toMatchObject({ lessonId: ids[0], text: "first" });

    await request(app).put(noteUrl(course._id, ids[0])).set(auth(s.token)).send({ text: "second" });
    res = await request(app).get(noteUrl(course._id, ids[0])).set(auth(s.token));
    expect(res.body.note.text).toBe("second");
    expect(await Note.countDocuments({ user: s.user.id })).toBe(1);

    expect((await request(app).delete(noteUrl(course._id, ids[0])).set(auth(s.token))).status).toBe(200);
    expect((await request(app).delete(noteUrl(course._id, ids[0])).set(auth(s.token))).status).toBe(200);
    res = await request(app).get(noteUrl(course._id, ids[0])).set(auth(s.token));
    expect(res.body.note).toBeNull();
  });

  it("rejects empty, non-string and over-long text with 400", async () => {
    const { course, ids } = await seed();
    const s = await enrolled(course._id);
    const put = (body: unknown) => request(app).put(noteUrl(course._id, ids[0])).set(auth(s.token)).send(body as object);
    expect((await put({})).status).toBe(400);
    expect((await put({ text: "   " })).status).toBe(400);
    expect((await put({ text: 5 })).status).toBe(400);
    expect((await put({ text: "x".repeat(5001) })).status).toBe(400);
    expect((await put({ text: "x".repeat(5000) })).status).toBe(200);
  });

  it("is private: another learner sees none of it", async () => {
    const { course, ids } = await seed();
    const a = await enrolled(course._id);
    const b = await enrolled(course._id);
    await request(app).put(noteUrl(course._id, ids[0])).set(auth(a.token)).send({ text: "mine" });
    const res = await request(app).get(noteUrl(course._id, ids[0])).set(auth(b.token));
    expect(res.body.note).toBeNull();
    expect((await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(b.token))).body.notes).toEqual([]);
  });

  it("enforces access: 401 anonymous, 403 not enrolled or owner, 404 draft/bad ids", async () => {
    const { owner, course, ids } = await seed();
    const draft = await seed("draft");
    const outsider = await makeUser(app);
    expect((await request(app).get(noteUrl(course._id, ids[0]))).status).toBe(401);
    expect((await request(app).put(noteUrl(course._id, ids[0])).set(auth(outsider.token)).send({ text: "x" })).status).toBe(403);
    expect((await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(owner.token))).status).toBe(403);
    expect((await request(app).get(noteUrl(draft.course._id, draft.ids[0])).set(auth(outsider.token))).status).toBe(404);
    const s = await enrolled(course._id);
    expect((await request(app).get(noteUrl(course._id, "nope")).set(auth(s.token))).status).toBe(404);
    expect((await request(app).get(noteUrl(course._id, "64b000000000000000000000")).set(auth(s.token))).status).toBe(404);
    expect((await request(app).get("/api/v2/courses/nope/notes").set(auth(s.token))).status).toBe(404);
  });

  it("lists notes in lesson order with titles; deleting a lesson drops its note", async () => {
    const { owner, course, ids } = await seed();
    const s = await enrolled(course._id);
    await request(app).put(noteUrl(course._id, ids[2])).set(auth(s.token)).send({ text: "on C" });
    await request(app).put(noteUrl(course._id, ids[0])).set(auth(s.token)).send({ text: "on A" });
    let res = await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(s.token));
    expect(res.body.notes.map((n: { lessonTitle: string; text: string }) => [n.lessonTitle, n.text]))
      .toEqual([["A", "on A"], ["C", "on C"]]);

    await request(app).delete(`/api/v2/courses/${course._id}/lessons/${ids[2]}`).set(auth(owner.token));
    res = await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(s.token));
    expect(res.body.notes).toHaveLength(1);
    expect(await Note.countDocuments({ lesson: ids[2] })).toBe(0);
  });

  it("deleting the account removes the user's notes", async () => {
    const { course, ids } = await seed();
    const s = await enrolled(course._id);
    await request(app).put(noteUrl(course._id, ids[0])).set(auth(s.token)).send({ text: "bye" });
    const res = await request(app).delete("/api/v2/auth/me").set(auth(s.token)).send({ password: "secret123" });
    expect(res.status).toBe(200);
    expect(await Note.countDocuments({})).toBe(0);
  });
});

describe("notes search", () => {
  const put = (token: string, c: unknown, l: string, text: string) =>
    request(app).put(noteUrl(c, l)).set(auth(token)).send({ text });
  const search = (token: string, q?: string) =>
    request(app).get("/api/v2/notes").query(q === undefined ? {} : { q }).set(auth(token));

  it("requires auth", async () => {
    expect((await request(app).get("/api/v2/notes")).status).toBe(401);
  });

  it("finds notes across courses, case-insensitively, newest first, with titles", async () => {
    const a = await seed(), b = await seed();
    const s = await enrolled(a.course._id);
    await request(app).post(`/api/v2/courses/${b.course._id}/enroll`).set(auth(s.token));
    await put(s.token, a.course._id, a.ids[0], "Closures capture scope");
    await put(s.token, b.course._id, b.ids[1], "React CLOSURES in hooks");
    await put(s.token, a.course._id, a.ids[1], "unrelated");
    const res = await search(s.token, "closures");
    expect(res.status).toBe(200);
    expect(res.body.notes.map((n: { text: string }) => n.text)).toEqual(["React CLOSURES in hooks", "Closures capture scope"]);
    expect(res.body.notes[0]).toMatchObject({ courseId: String(b.course._id), lessonId: b.ids[1], lessonTitle: "B" });
    expect(res.body.notes[0].courseTitle).toBe("A Test Course");
    expect(res.body).toMatchObject({ total: 2, hasMore: false });
    expect((await search(s.token)).body.notes).toHaveLength(3); // no q → everything
  });

  it("treats regex metacharacters literally", async () => {
    const a = await seed();
    const s = await enrolled(a.course._id);
    await put(s.token, a.course._id, a.ids[0], "cost is $5 (approx.)");
    await put(s.token, a.course._id, a.ids[1], "plain text");
    expect((await search(s.token, "(approx.)")).body.notes).toHaveLength(1);
    expect((await search(s.token, ".*")).body.notes).toHaveLength(0);
  });

  it("is private and drops unenrolled or unpublished courses", async () => {
    const a = await seed();
    const s = await enrolled(a.course._id);
    const other = await enrolled(a.course._id);
    await put(s.token, a.course._id, a.ids[0], "secret thought");
    expect((await search(other.token, "secret")).body.notes).toHaveLength(0);
    await request(app).delete(`/api/v2/courses/${a.course._id}/enroll`).set(auth(s.token));
    expect((await search(s.token, "secret")).body.notes).toHaveLength(0);
    await request(app).post(`/api/v2/courses/${a.course._id}/enroll`).set(auth(s.token));
    expect((await search(s.token, "secret")).body.notes).toHaveLength(1);
    await Course.updateOne({ _id: a.course._id }, { status: "draft" });
    expect((await search(s.token, "secret")).body.notes).toHaveLength(0);
  });

  it("rejects an over-long or non-string q", async () => {
    const s = await makeUser(app);
    expect((await search(s.token, "x".repeat(101))).status).toBe(400);
    expect((await request(app).get("/api/v2/notes?q[a]=1").set(auth(s.token))).status).toBe(400);
  });

  it("filters by course and sorts newest / oldest / by course", async () => {
    const a = await seed(), b = await seed();
    await Course.updateOne({ _id: a.course._id }, { title: "Alpha" });
    await Course.updateOne({ _id: b.course._id }, { title: "Beta" });
    const s = await enrolled(a.course._id);
    await request(app).post(`/api/v2/courses/${b.course._id}/enroll`).set(auth(s.token));
    await put(s.token, b.course._id, b.ids[1], "b2");
    await put(s.token, a.course._id, a.ids[2], "a3");
    await put(s.token, b.course._id, b.ids[0], "b1");
    await put(s.token, a.course._id, a.ids[0], "a1");
    const texts = (r: { body: { notes: { text: string }[] } }) => r.body.notes.map((n) => n.text);
    const get = (query: object) => request(app).get("/api/v2/notes").query(query).set(auth(s.token));
    expect(texts(await get({}))).toEqual(["a1", "b1", "a3", "b2"]);
    expect(texts(await get({ sort: "oldest" }))).toEqual(["b2", "a3", "b1", "a1"]);
    expect(texts(await get({ sort: "course" }))).toEqual(["a1", "a3", "b1", "b2"]);
    const only = await get({ course: String(b.course._id), sort: "course" });
    expect(texts(only)).toEqual(["b1", "b2"]);
    expect(only.body.courses).toEqual([
      { _id: String(a.course._id), title: "Alpha" }, { _id: String(b.course._id), title: "Beta" },
    ]);
    expect(texts(await get({ course: String(b.course._id), q: "1" }))).toEqual(["b1"]);
  });

  it("returns nothing for a course the caller isn't enrolled in, and rejects bad params", async () => {
    const a = await seed();
    const s = await enrolled(a.course._id);
    const other = await seed();
    await put(s.token, a.course._id, a.ids[0], "mine");
    const get = (query: object) => request(app).get("/api/v2/notes").query(query).set(auth(s.token));
    expect((await get({ course: String(other.course._id) })).body.notes).toEqual([]);
    expect((await get({ course: "nope" })).status).toBe(400);
    expect((await get({ sort: "random" })).status).toBe(400);
    expect((await get({ sort: ["a", "b"] })).status).toBe(400);
  });

  it("pages results with exact totals, no cap, and rejects bad page/limit", async () => {
    const a = await seed();
    const s = await enrolled(a.course._id);
    for (const [i, id] of a.ids.entries()) await put(s.token, a.course._id, id, `note ${i}`);
    const page = (p: object) => request(app).get("/api/v2/notes").query(p).set(auth(s.token));
    const first = await page({ limit: 2 });
    expect(first.body).toMatchObject({ page: 1, limit: 2, total: 3, hasMore: true });
    expect(first.body.notes.map((n: { text: string }) => n.text)).toEqual(["note 2", "note 1"]);
    const second = await page({ limit: 2, page: 2 });
    expect(second.body).toMatchObject({ page: 2, total: 3, hasMore: false });
    expect(second.body.notes.map((n: { text: string }) => n.text)).toEqual(["note 0"]);
    expect((await page({ page: 3, limit: 2 })).body.notes).toEqual([]);
    for (const bad of [{ page: 0 }, { limit: "x" }, { page: -1 }]) expect((await page(bad)).status).toBe(400);
  });
});
